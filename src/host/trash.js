/**
 * Recoverable session deletion.
 *
 * A trashed session is moved as a whole directory below
 * `$DSH_HOME/trash/dsh-conversation-kit/sessions/<entry>/session/`.
 * Its manifest records the original location and enough workspace state to
 * restore it. DSH's session registry is always changed through its public
 * Workspace service, never by editing `workspace.json` directly.
 */
import { randomUUID } from 'node:crypto'
import {
  lstat, mkdir, readFile, readdir, realpath, rename, rm, stat, writeFile,
} from 'node:fs/promises'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { KitError } from './errors.js'
import { fenceLiveSession } from './session-fence.js'
import {
  entryNameFor, isInside, isSessionFileName, isValidEntryName, isValidSessionId,
  kitPaths, manifestSessionDir, MANIFEST_SCHEMA, safeRelativeDir, validateManifest,
} from './paths.js'

const sleep = (ms) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms))

/** Whether the path exists (any entry type), following no symlink target. */
async function exists(path) {
  try {
    await lstat(path)
    return true
  } catch (error) {
    if (error?.code === 'ENOENT' || error?.code === 'ENOTDIR') return false
    throw error
  }
}

/** Read a small JSON document, treating a missing file as undefined. */
async function readJson(path) {
  try {
    return JSON.parse(await readFile(path, 'utf8'))
  } catch (error) {
    if (error?.code === 'ENOENT') return undefined
    throw error
  }
}

/** Write a manifest into a staging folder. The final folder appears atomically. */
async function writeManifest(path, manifest) {
  const temporary = `${path}.tmp-${randomUUID()}`
  await writeFile(temporary, `${JSON.stringify(manifest, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
  await rename(temporary, path)
}

/** Sum files under a directory without ever following a link. */
async function directorySize(dir) {
  let sizeBytes = 0
  let fileCount = 0
  const walk = async (current) => {
    for (const dirent of await readdir(current, { withFileTypes: true })) {
      const path = join(current, dirent.name)
      const info = await lstat(path)
      if (info.isSymbolicLink()) throw new KitError('UNSAFE_SESSION_PATH', 'The session directory contains a symbolic link; refusing to move it.', 409)
      if (info.isDirectory()) {
        await walk(path)
      } else if (info.isFile()) {
        sizeBytes += info.size
        fileCount += 1
      } else {
        throw new KitError('UNSAFE_SESSION_PATH', 'The session directory contains a non-regular file; refusing to move it.', 409)
      }
    }
  }
  await walk(dir)
  return { sizeBytes, fileCount }
}

/**
 * Create the trash manager bound to one Host Context.
 * @param {{ctx: any, config: {trashRetentionDays: number}, home: string, logger?: any}} deps
 */
export function createTrashManager({ ctx, config, home, logger }) {
  const paths = kitPaths(home)
  const registry = ctx.workspaceRegistry
  const persistence = ctx.sessionPersistence
  const sessions = ctx.sessions
  const agents = ctx.agents
  let chain = Promise.resolve()

  /** Serialize every mutating trash operation inside this plugin instance. */
  function serialize(task) {
    const next = chain.then(task, task)
    chain = next.then(() => undefined, () => undefined)
    return next
  }

  function warn(message, error) {
    logger?.warn?.(`conversation-kit: ${message}: ${error instanceof Error ? error.message : String(error)}`)
  }

  async function realSessionsRoot() {
    try {
      return await realpath(paths.sessionsRoot)
    } catch (error) {
      if (error?.code === 'ENOENT') return resolve(paths.sessionsRoot)
      throw error
    }
  }

  /** Read the log-backed display title; an empty string when unavailable. */
  async function readTitle(sessionId) {
    try {
      const snapshot = await ctx.get('sessionQuery')?.readTitleSnapshot?.(sessionId)
      const title = snapshot?.title
      if (typeof title === 'string') return title
      if (title && typeof title === 'object' && typeof title.title === 'string') return title.title
      return ''
    } catch (error) {
      warn(`could not read title for ${sessionId}`, error)
      return ''
    }
  }

  /**
   * Read the main directory of one Workspace. DSH 0.3 exposes it as
   * `workspace.path`; DSH 0.4 replaces that field with the Workspace's default
   * environment and reads its main directory from the environment store.
   */
  function workspaceDirectory(workspace) {
    if (typeof workspace.path === 'string') return workspace.path
    if (typeof workspace.defaultEnvironmentId !== 'string') return ''
    try {
      return String(registry.environments?.mainDirectory?.(workspace.defaultEnvironmentId) ?? '')
    } catch (error) {
      warn(`could not read the main directory of workspace ${workspace.id}`, error)
      return ''
    }
  }

  /** Snapshot the workspace membership and order that a restore must rebuild. */
  function snapshotWorkspace(sessionId) {
    for (const workspace of registry.list()) {
      if (!workspace.sessionIds.includes(sessionId)) continue
      return {
        id: String(workspace.id),
        title: String(workspace.title ?? ''),
        path: workspaceDirectory(workspace),
        sessionIds: [...workspace.sessionIds],
      }
    }
    return null
  }

  /** Snapshot the exact original session location and reject escaping paths. */
  async function locateStoredSession(sessionId, snapshot, { requireLocation = true } = {}) {
    if (!isValidSessionId(sessionId)) throw new KitError('INVALID_SESSION_ID', 'The session id is not valid.', 400)
    if (snapshot.header?.id !== sessionId) throw new KitError('SESSION_ID_MISMATCH', 'The stored session header does not match the requested id.', 409)
    if (!snapshot.location || snapshot.location.kind !== 'jsonl') {
      if (!requireLocation) return undefined
      throw new KitError('SESSION_NOT_MATERIALIZED', 'This session has no stored log yet; wait a moment and try again.', 409)
    }
    if (typeof snapshot.location.path !== 'string' || snapshot.location.path.length === 0) {
      throw new KitError('UNSAFE_SESSION_PATH', 'DSH reported an invalid session location.', 409)
    }
    const rootReal = await realSessionsRoot()
    const filePath = resolve(snapshot.location.path)
    if (!isInside(paths.sessionsRoot, filePath)) {
      throw new KitError('UNSAFE_SESSION_PATH', 'The session log is outside the DSH sessions directory.', 409)
    }
    const dir = dirname(filePath)
    let dirInfo
    let dirReal
    let fileInfo
    let fileReal
    try {
      dirInfo = await lstat(dir)
      if (!dirInfo.isDirectory() || dirInfo.isSymbolicLink()) throw new Error('not a plain directory')
      dirReal = await realpath(dir)
      if (!isInside(rootReal, dirReal) || basename(dirReal) !== sessionId) throw new Error('session directory escaped or has unexpected name')
      fileInfo = await lstat(filePath)
      if (!fileInfo.isFile() || fileInfo.isSymbolicLink()) throw new Error('not a regular log file')
      fileReal = await realpath(filePath)
      if (!isInside(dirReal, fileReal) || !isSessionFileName(basename(filePath))) throw new Error('unexpected log file')
    } catch (error) {
      throw new KitError('UNSAFE_SESSION_PATH', `Refusing to move the session: ${error instanceof Error ? error.message : String(error)}`, 409)
    }
    return {
      rootReal,
      dir: dirReal,
      file: fileReal,
      sessionDirRel: relative(rootReal, dirReal).split(sep).join('/'),
      sessionFile: basename(filePath),
      directorySize: await directorySize(dirReal),
    }
  }

  /** Read and validate one trash entry directory. */
  async function readEntry(entryId) {
    if (!isValidEntryName(entryId)) throw new KitError('INVALID_ENTRY', 'The trash entry id is not valid.', 400)
    if (!(await exists(paths.trashRoot))) throw new KitError('ENTRY_NOT_FOUND', 'This trash entry no longer exists.', 404)
    const rootReal = await realpath(paths.trashRoot)
    const dir = join(paths.trashRoot, entryId)
    if (!isInside(paths.trashRoot, dir)) throw new KitError('INVALID_ENTRY', 'The trash entry id is not valid.', 400)
    try {
      const info = await lstat(dir)
      if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('not a plain directory')
      const real = await realpath(dir)
      if (!isInside(rootReal, real)) throw new Error('entry escapes trash root')
      let hasSession = false
      try {
        const sessionInfo = await lstat(join(real, 'session'))
        hasSession = sessionInfo.isDirectory() && !sessionInfo.isSymbolicLink()
      } catch {}
      let manifest
      try {
        manifest = validateManifest(await readJson(join(real, 'manifest.json')))
      } catch {
        manifest = undefined
      }
      return { entryId, dir: real, manifest, corrupt: manifest === undefined || !hasSession }
    } catch (error) {
      if (error instanceof KitError) throw error
      throw new KitError('ENTRY_NOT_FOUND', 'This trash entry no longer exists or is incomplete.', 404, { cause: String(error) })
    }
  }

  /** Promote a crash-interrupted staging folder when its manifest and files are complete. */
  async function recoverStaging() {
    let dirents
    try {
      dirents = await readdir(paths.trashRoot, { withFileTypes: true })
    } catch (error) {
      if (error?.code === 'ENOENT') return
      throw error
    }
    for (const dirent of dirents) {
      if (!dirent.isDirectory() || !dirent.name.startsWith('.staging-')) continue
      const dir = join(paths.trashRoot, dirent.name)
      try {
        const manifest = validateManifest(await readJson(join(dir, 'manifest.json')))
        if (manifest === undefined) continue
        const sessionDir = join(dir, 'session')
        if (!(await exists(sessionDir))) continue
        const finalName = entryNameFor(manifest.sessionId, manifest.deletedAtMs)
        let target = join(paths.trashRoot, finalName)
        if (await exists(target)) target = join(paths.trashRoot, `${finalName}-${randomUUID().slice(0, 8)}`)
        await rename(dir, target)
      } catch (error) {
        warn(`could not recover staging entry ${dirent.name}`, error)
      }
    }
  }

  /** Remove all Workspace-owned references to a trashed session. */
  async function forgetReferences(sessionId) {
    for (const workspace of registry.list()) {
      try {
        await workspace.detachSession(sessionId)
      } catch (error) {
        warn(`could not detach ${sessionId} from workspace ${workspace.id}`, error)
      }
    }
    try { await registry.unpinSession(sessionId) } catch (error) { warn(`could not unpin ${sessionId}`, error) }
    try { await registry.unarchiveSession(sessionId) } catch (error) { warn(`could not unarchive ${sessionId}`, error) }
  }

  /**
   * Remove the projection-cache record from both memory and disk. The cache's
   * public surface has no delete; its `table` field is the opened domain table
   * in DSH 0.3.0-rc.4. A final on-disk unlink is kept as a fallback for
   * cache backends that need it.
   */
  async function clearProjectionCache(sessionId) {
    const cache = ctx.get('sessionProjectionCache')
    const table = cache?.table
    const file = join(paths.projectionCacheDir, `${sessionId}.json`)
    for (let attempt = 0; attempt < 15; attempt += 1) {
      try {
        if (typeof table?.delete === 'function') await table.delete(sessionId)
      } catch (error) {
        warn(`could not delete projection-cache record for ${sessionId}`, error)
      }
      try {
        await rm(file, { force: true })
      } catch (error) {
        warn(`could not remove projection-cache file for ${sessionId}`, error)
      }
      await sleep(40)
      let inMemory = false
      try { inMemory = typeof table?.get === 'function' && table.get(sessionId) !== undefined } catch {}
      let onDisk = false
      try { onDisk = (await lstat(file)).isFile() } catch {}
      if (!inMemory && !onDisk) return true
    }
    warn(`projection cache for ${sessionId} still has a record after cleanup attempts`, '')
    return false
  }

  /** Notify the Client list after restoring a session (best effort). */
  async function announceAdded(sessionId) {
    try {
      const controller = ctx.get('sessionController')
      if (typeof controller?.list !== 'function') return
      const result = await controller.list({}, new AbortController().signal)
      const summary = result?.items?.find((item) => item.sessionId === sessionId)
      if (summary !== undefined) ctx.emit('api-session/added', summary)
    } catch (error) {
      warn(`could not announce restored session ${sessionId}`, error)
    }
  }

  /** Defensive cleanup after purging a trash entry; never touches a session that exists again. */
  async function cleanupReferencesIfAbsent(manifest) {
    if (manifest === undefined) return
    const sessionId = manifest.sessionId
    try {
      if (ctx.sessions.get(sessionId) !== undefined || ctx.agents.get(sessionId) !== undefined) return
      if ((await persistence.stat(sessionId)) !== undefined) return
    } catch {
      // An unreadable store cannot prove absence; leave its references alone.
      return
    }
    await forgetReferences(sessionId)
    await clearProjectionCache(sessionId)
    try { ctx.emit('api-session/removed', sessionId) } catch {}
  }

  function contextHasLiveSession(sessionId) {
    return sessions.get(sessionId) !== undefined || agents.get(sessionId) !== undefined
  }

  // -----------------------------------------------------------------------
  // Durable "delete on next Host start" fallback
  // -----------------------------------------------------------------------
  //
  // On DSH 0.3.0-rc.4 JSONL the writer/Agent/Session seams used by
  // fenceLiveSession are available, so an opened conversation is deleted
  // immediately. If a future rc.4 patch or another backend hides one of those
  // seams, the conversation is archived now (which blocks new steps) and one
  // pending record is written below `trashBase`; the next Host start has no
  // live Agent and finishes the move. Pending records are never silently
  // reported as a completed trash entry.

  const pendingPath = join(paths.trashBase, 'pending.json')

  function isPendingEntry(value) {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
    if (!isValidSessionId(value.sessionId)) return false
    if (value.mode !== 'trash' && value.mode !== 'permanent') return false
    if (typeof value.title !== 'string' || value.title.length > 4096) return false
    if (typeof value.reason !== 'string' || value.reason.length === 0 || value.reason.length > 120) return false
    if (typeof value.queuedAt !== 'string' || typeof value.queuedAtMs !== 'number' || !Number.isFinite(value.queuedAtMs)) return false
    if (typeof value.wasArchived !== 'boolean' || typeof value.wasPinned !== 'boolean') return false
    if (value.pinnedIndex !== undefined && (!Number.isInteger(value.pinnedIndex) || value.pinnedIndex < -1)) return false
    if (value.sizeBytes !== undefined && (typeof value.sizeBytes !== 'number' || !Number.isFinite(value.sizeBytes) || value.sizeBytes < 0)) return false
    if (value.workspace !== null && (typeof value.workspace !== 'object' || Array.isArray(value.workspace))) return false
    if (value.cwd !== null && value.cwd !== undefined && typeof value.cwd !== 'string') return false
    if (value.origin !== null && value.origin !== undefined && typeof value.origin !== 'string') return false
    if (value.createdAt !== null && value.createdAt !== undefined && typeof value.createdAt !== 'string' && typeof value.createdAt !== 'number') return false
    return true
  }

  async function readPendingEntries() {
    let parsed
    try {
      parsed = await readJson(pendingPath)
    } catch (error) {
      warn('could not read pending deletion records', error)
      return []
    }
    if (parsed === undefined) return []
    if (parsed === null || typeof parsed !== 'object' || parsed.schema !== 1 || !Array.isArray(parsed.entries)) {
      warn('ignoring malformed pending deletion records', new Error('pending.json schema mismatch'))
      return []
    }
    const seen = new Set()
    const entries = []
    for (const value of parsed.entries) {
      if (!isPendingEntry(value) || seen.has(value.sessionId)) continue
      seen.add(value.sessionId)
      entries.push(value)
    }
    return entries
  }

  async function writePendingEntries(entries) {
    await mkdir(paths.trashBase, { recursive: true, mode: 0o700 })
    if (entries.length === 0) {
      try { await rm(pendingPath, { force: true }) } catch (error) { warn('could not remove pending deletion records', error) }
      return
    }
    const temporary = `${pendingPath}.tmp-${randomUUID()}`
    await writeFile(temporary, `${JSON.stringify({ schema: 1, entries }, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
    await rename(temporary, pendingPath)
  }

  async function findPending(sessionId) {
    return (await readPendingEntries()).find((entry) => entry.sessionId === sessionId)
  }

  async function queuePending(manifest, permanent, reason) {
    const entry = {
      sessionId: manifest.sessionId,
      title: manifest.title,
      mode: permanent ? 'permanent' : 'trash',
      reason,
      queuedAt: new Date().toISOString(),
      queuedAtMs: Date.now(),
      sizeBytes: manifest.sizeBytes,
      workspace: manifest.workspace,
      wasArchived: manifest.wasArchived,
      wasPinned: manifest.wasPinned,
      pinnedIndex: manifest.pinnedIndex,
      cwd: manifest.cwd,
      origin: manifest.origin,
      createdAt: manifest.createdAt,
    }
    const entries = await readPendingEntries()
    const index = entries.findIndex((item) => item.sessionId === manifest.sessionId)
    if (index >= 0) entries[index] = entry
    else entries.push(entry)
    await writePendingEntries(entries)
    return entry
  }

  function pendingResult(entry) {
    return {
      pending: true,
      entryId: null,
      sessionId: entry.sessionId,
      title: entry.title,
      deletedAt: entry.queuedAt,
      deletedAtMs: entry.queuedAtMs,
      sizeBytes: entry.sizeBytes ?? 0,
      workspace: entry.workspace ?? null,
      archived: entry.wasArchived,
      pinned: entry.wasPinned,
      permanent: entry.mode === 'permanent',
      pendingReason: entry.reason,
      cacheCleared: false,
    }
  }

  async function listPendingSummaries() {
    return (await readPendingEntries()).map((entry) => ({
      sessionId: entry.sessionId,
      title: entry.title,
      mode: entry.mode,
      reason: entry.reason,
      queuedAt: entry.queuedAt,
      queuedAtMs: entry.queuedAtMs,
      sizeBytes: entry.sizeBytes ?? 0,
      workspace: entry.workspace ?? null,
    }))
  }

  /** Build the manifest for a deferred entry from its current stored snapshot. */
  function pendingManifest(entry, snapshot, located) {
    return {
      schema: MANIFEST_SCHEMA,
      sessionId: entry.sessionId,
      title: entry.title,
      deletedAt: entry.queuedAt,
      deletedAtMs: entry.queuedAtMs,
      sizeBytes: located.directorySize.sizeBytes,
      fileCount: located.directorySize.fileCount,
      eventCount: snapshot.eventCount ?? 0,
      sessionDirRel: located.sessionDirRel,
      sessionFile: located.sessionFile,
      workspace: entry.workspace ?? null,
      wasArchived: entry.wasArchived,
      wasPinned: entry.wasPinned,
      pinnedIndex: entry.pinnedIndex ?? -1,
      cwd: snapshot.header.cwd ?? null,
      origin: snapshot.header.origin ?? null,
      createdAt: snapshot.header.createdAt ?? null,
    }
  }

  /**
   * Finish queued deletions. Called once from the Host startup effect, before
   * the first UI list is requested; a new process cannot hold the old Agent.
   */
  async function processPendingDeletions() {
    return serialize(async () => {
      await recoverStaging()
      const entries = await readPendingEntries()
      if (entries.length === 0) return { processed: 0, remaining: 0 }
      const remaining = []
      let processed = 0
      for (const entry of entries) {
        const sessionId = entry.sessionId
        try {
          // A session opened again by this new Host must not be deleted under it.
          if (sessions.get(sessionId) !== undefined || agents.get(sessionId) !== undefined) {
            remaining.push(entry)
            continue
          }
          // A crash after the directory move may have left a trash entry
          // already; finish that entry instead of moving a second time.
          const listed = await listEntries()
          const existing = listed.items.find((item) => item.corrupt !== true && item.sessionId === sessionId)
          if (existing !== undefined) {
            await forgetReferences(sessionId)
            await clearProjectionCache(sessionId)
            try { ctx.emit('api-session/removed', sessionId) } catch {}
            if (entry.mode === 'permanent') await rm(join(paths.trashRoot, existing.entryId), { recursive: true, force: true })
            processed += 1
            continue
          }
          const snapshot = await persistence.stat(sessionId)
          if (snapshot === undefined) {
            // Already gone (for example a manual cleanup while DSH was off).
            processed += 1
            continue
          }
          const located = await locateStoredSession(sessionId, snapshot)
          const manifest = pendingManifest(entry, snapshot, located)
          if (validateManifest(manifest) === undefined) throw new Error('the pending record cannot form a valid trash manifest')
          const prepared = await prepareStaging(manifest)
          await commitStagedMove(located, manifest, entry.mode === 'permanent', prepared)
          processed += 1
        } catch (error) {
          warn(`pending deletion failed for ${sessionId}`, error)
          remaining.push(entry)
        }
      }
      await writePendingEntries(remaining)
      return { processed, remaining: remaining.length }
    })
  }

  // -----------------------------------------------------------------------
  // Trash entry preparation / atomic move
  // -----------------------------------------------------------------------

  function buildManifest(sessionId, snapshot, located, { title, workspace, archivedBefore, pinnedBefore, pinnedIndex, deletedAtMs }) {
    return {
      schema: MANIFEST_SCHEMA,
      sessionId,
      title,
      deletedAt: new Date(deletedAtMs).toISOString(),
      deletedAtMs,
      sizeBytes: located.directorySize.sizeBytes,
      fileCount: located.directorySize.fileCount,
      eventCount: snapshot.eventCount ?? 0,
      sessionDirRel: located.sessionDirRel,
      sessionFile: located.sessionFile,
      workspace,
      wasArchived: archivedBefore,
      wasPinned: pinnedBefore,
      pinnedIndex,
      cwd: snapshot.header.cwd ?? null,
      origin: snapshot.header.origin ?? null,
      createdAt: snapshot.header.createdAt ?? null,
    }
  }

  /** Write the manifest into a private staging directory before fencing. */
  async function prepareStaging(manifest) {
    await mkdir(paths.trashRoot, { recursive: true, mode: 0o700 })
    const finalEntry = entryNameFor(manifest.sessionId, manifest.deletedAtMs, randomUUID().slice(0, 8))
    const entryDir = join(paths.trashRoot, finalEntry)
    const staging = join(paths.trashRoot, `.staging-${randomUUID()}`)
    await mkdir(staging, { recursive: true, mode: 0o700 })
    await writeManifest(join(staging, 'manifest.json'), manifest)
    return { staging, entryDir, finalEntry }
  }

  /**
   * Move the session directory into the prepared staging folder and publish
   * the entry atomically. On failure, try to put the data back before
   * removing staging; if that rollback fails, leave the staged data intact
   * for startup `recoverStaging` instead of deleting it.
   */
  async function commitStagedMove(located, manifest, permanent, prepared) {
    const { staging, entryDir } = prepared
    let moved = false
    try {
      await rename(located.dir, join(staging, 'session'))
      moved = true
      await rename(staging, entryDir)
    } catch (error) {
      let safeToRemoveStaging = true
      if (moved) {
        try {
          await rename(join(staging, 'session'), located.dir)
          moved = false
        } catch (rollbackError) {
          safeToRemoveStaging = false
          warn(`could not roll back a partial move of ${manifest.sessionId}; startup recovery will use the staging entry`, rollbackError)
        }
      }
      if (safeToRemoveStaging) {
        try { await rm(staging, { recursive: true, force: true }) } catch {}
      }
      if (error instanceof KitError) throw error
      const code = error?.code ?? 'UNKNOWN'
      throw new KitError('TRASH_FAILED', `Could not move the session to the trash (${code}).`, 409, { cause: String(error) })
    }

    await forgetReferences(manifest.sessionId)
    const cacheCleared = await clearProjectionCache(manifest.sessionId)
    try { ctx.emit('api-session/removed', manifest.sessionId) } catch (error) { warn('could not emit api-session/removed', error) }
    if (permanent) await rm(entryDir, { recursive: true, force: true })
    return cacheCleared
  }

  /** Public preview for the delete confirmation dialog. */
  async function preview(sessionId) {
    if (!isValidSessionId(sessionId)) throw new KitError('INVALID_SESSION_ID', 'The session id is not valid.', 400)
    let snapshot = await persistence.stat(sessionId)
    if (snapshot === undefined) throw new KitError('SESSION_NOT_FOUND', 'This conversation no longer exists.', 404)
    // A brand-new blank conversation may be live without a materialized log.
    // Flushing it here is harmless (DSH would persist it on release anyway) and
    // lets the delete flow keep the usual recoverable trash entry instead of
    // losing the conversation when its view is released.
    if (snapshot.location === undefined) {
      const liveSession = sessions.get(sessionId)
      if (liveSession !== undefined) {
        try {
          await sessions.flush(liveSession)
          snapshot = (await persistence.stat(sessionId)) ?? snapshot
        } catch (error) {
          warn(`could not materialize blank session ${sessionId} during preview`, error)
        }
      }
    }
    const agent = agents.get(sessionId)
    let located
    try {
      located = await locateStoredSession(sessionId, snapshot, { requireLocation: false })
    } catch (error) {
      // A malformed location must not expose a destructive action.
      located = undefined
      warn(`preview path check failed for ${sessionId}`, error)
    }
    const directories = located === undefined ? undefined : located.directorySize
    const pinnedIndex = registry.pinnedSessionIds.indexOf(sessionId)
    const archived = registry.archivedSessionIds.includes(sessionId)
    const workspace = snapshotWorkspace(sessionId)
    const running = agent?.status === 'running'
    const queued = agent !== undefined && (agent.inbox.nextTurn.length > 0 || agent.inbox.nextStep.length > 0)
    const live = contextHasLiveSession(sessionId)
    let blockCode
    if (running) blockCode = 'SESSION_BUSY'
    else if (queued) blockCode = 'SESSION_BUSY'
    else if (located === undefined && snapshot.location !== undefined) blockCode = 'UNSAFE_SESSION_PATH'
    return {
      sessionId,
      title: await readTitle(sessionId),
      workspace,
      archived,
      pinned: pinnedIndex >= 0,
      pinnedIndex,
      live,
      running,
      queued,
      blockCode,
      materialized: snapshot.location !== undefined,
      sizeBytes: directories?.sizeBytes ?? snapshot.sizeBytes ?? 0,
      fileCount: directories?.fileCount ?? 0,
      eventCount: snapshot.eventCount ?? 0,
      createdAt: snapshot.header.createdAt,
      cwd: snapshot.header.cwd ?? null,
      origin: snapshot.header.origin ?? null,
    }
  }

  /** Move one session to the trash, optionally purging it immediately. */
  async function trash(sessionId, options = {}) {
    return serialize(async () => {
      await recoverStaging()
      if (!isValidSessionId(sessionId)) throw new KitError('INVALID_SESSION_ID', 'The session id is not valid.', 400)
      const permanent = options.permanent === true
      if (options.prior !== undefined && options.prior !== null) {
        if (typeof options.prior !== 'object' || Array.isArray(options.prior)) throw new KitError('INVALID_REQUEST', 'prior must be an object.', 400)
        if (options.prior.archivedBefore !== undefined && typeof options.prior.archivedBefore !== 'boolean') throw new KitError('INVALID_REQUEST', 'prior.archivedBefore must be a boolean.', 400)
        if (options.prior.pinnedBefore !== undefined && typeof options.prior.pinnedBefore !== 'boolean') throw new KitError('INVALID_REQUEST', 'prior.pinnedBefore must be a boolean.', 400)
      }

      const agentBefore = agents.get(sessionId)
      const wasLive = agentBefore !== undefined || sessions.get(sessionId) !== undefined
      if (agentBefore !== undefined) {
        if (agentBefore.status !== 'idle') throw new KitError('SESSION_BUSY', 'This conversation is still generating a reply. Stop it first, then try again.', 409)
        if (agentBefore.inbox.nextTurn.length > 0 || agentBefore.inbox.nextStep.length > 0) {
          throw new KitError('SESSION_BUSY', 'This conversation still has queued messages. Wait for them to finish or clear the queue first.', 409)
        }
      }

      // Another request may already have produced a deferred deletion while
      // its archive gate is active; report the same explicable state again.
      const existingPending = await findPending(sessionId)
      if (existingPending !== undefined) return pendingResult(existingPending)

      const workspace = snapshotWorkspace(sessionId)
      const title = await readTitle(sessionId)
      const archivedBefore = options.prior?.archivedBefore ?? registry.archivedSessionIds.includes(sessionId)
      const pinnedBefore = options.prior?.pinnedBefore ?? registry.pinnedSessionIds.includes(sessionId)
      const pinnedIndex = registry.pinnedSessionIds.indexOf(sessionId)

      let hostArchived = false
      async function rollbackHostArchive() {
        if (!hostArchived) return
        hostArchived = false
        try { await registry.unarchiveSession(sessionId) } catch (error) { warn(`could not undo temporary archive for ${sessionId}`, error) }
        if (pinnedBefore) {
          try { await registry.pinSession(sessionId) } catch (error) { warn(`could not restore pin for ${sessionId}`, error) }
        }
      }

      // The Archive gate is what stops a surviving in-memory Agent from being
      // admitted for a new step while its writer is closed. The Client already
      // archives a live view; direct Host callers get the same protection here.
      if (wasLive && !registry.archivedSessionIds.includes(sessionId)) {
        try {
          await registry.archiveSession(sessionId)
          hostArchived = true
        } catch (error) {
          throw new KitError('ARCHIVE_FAILED', `Could not archive this conversation before closing its writer: ${error instanceof Error ? error.message : String(error)}`, 409)
        }
      }

      const agentAfterArchive = agents.get(sessionId)
      if (agentAfterArchive !== undefined) {
        if (agentAfterArchive.status !== 'idle') {
          await rollbackHostArchive()
          throw new KitError('SESSION_BUSY', 'This conversation started working again before it could be closed. Stop it first, then try again.', 409)
        }
        if (agentAfterArchive.inbox.nextTurn.length > 0 || agentAfterArchive.inbox.nextStep.length > 0) {
          await rollbackHostArchive()
          throw new KitError('SESSION_BUSY', 'This conversation still has queued messages. Wait for them to finish or clear the queue first.', 409)
        }
      }

      // Flush and, for a blank session, materialize the first artifact before
      // resolving the path. A surviving Agent does not block this: we fence it
      // below after the manifest and staging folder are ready.
      const liveBeforeFlush = sessions.get(sessionId)
      if (liveBeforeFlush !== undefined) {
        try {
          await sessions.flush(liveBeforeFlush)
        } catch (error) {
          await rollbackHostArchive()
          throw new KitError('TRASH_FAILED', `Could not flush buffered conversation events: ${error instanceof Error ? error.message : String(error)}`, 409)
        }
      }

      let snapshot = await persistence.stat(sessionId)
      if (snapshot === undefined) {
        if (wasLive) {
          // A blank conversation that still has no artifact after flushing:
          // fence its live entries, remove references, and do not leave a
          // ghost row behind in the Session list.
          const fence = await fenceLiveSession({ sessions, agents, persistence, sessionId })
          if (!fence.ok) {
            await rollbackHostArchive()
            throw new KitError('SESSION_WRITER_UNAVAILABLE', `Could not safely close the live conversation (${fence.reason}); nothing was deleted.`, 409)
          }
          await forgetReferences(sessionId)
          const cacheCleared = await clearProjectionCache(sessionId)
          try { ctx.emit('api-session/removed', sessionId) } catch {}
          return {
            entryId: null, sessionId, title, deletedAt: new Date().toISOString(), deletedAtMs: Date.now(),
            sizeBytes: 0, workspace, archived: archivedBefore, pinned: pinnedBefore, permanent: true, cacheCleared, ephemeral: true,
          }
        }
        throw new KitError('SESSION_NOT_FOUND', 'This conversation no longer exists.', 404)
      }
      if (snapshot.location === undefined) {
        // A blank, never-flushed session gets materialized so it can be moved as a complete directory.
        try { await persistence.flush() } catch (error) { warn('flush before trash failed', error) }
        snapshot = (await persistence.stat(sessionId)) ?? snapshot
      }
      let located
      try {
        located = await locateStoredSession(sessionId, snapshot)
      } catch (error) {
        await rollbackHostArchive()
        throw error
      }

      const deletedAtMs = Date.now()
      const manifest = buildManifest(sessionId, snapshot, located, {
        title, workspace, archivedBefore, pinnedBefore, pinnedIndex, deletedAtMs,
      })
      let prepared
      try {
        prepared = await prepareStaging(manifest)
      } catch (error) {
        await rollbackHostArchive()
        throw new KitError('TRASH_FAILED', `Could not prepare the trash entry: ${error instanceof Error ? error.message : String(error)}`, 500)
      }

      // Close the writer (and evict the live Agent/Session registrations) only
      // after every preflight succeeded. The Archive gate is already active.
      const preFenceLive = sessions.get(sessionId)
      const preFenceAgent = agents.get(sessionId)
      let fenced = false
      if (preFenceLive !== undefined || preFenceAgent !== undefined) {
        const fence = await fenceLiveSession({ sessions, agents, persistence, sessionId })
        if (!fence.ok) {
          try { await rm(prepared.staging, { recursive: true, force: true }) } catch {}
          warn(`live conversation ${sessionId} could not be fenced (${fence.reason}); deferring deletion to the next Host start`, fence.detail ?? '')
          const pending = await queuePending(manifest, permanent, fence.reason)
          return pendingResult(pending)
        }
        fenced = true
      }

      let cacheCleared
      try {
        cacheCleared = await commitStagedMove(located, manifest, permanent, prepared)
      } catch (error) {
        if (fenced) {
          // The writer is already closed and registrations are gone; keep the
          // data recoverable and let startup finish instead of losing track.
          warn(`move failed after fencing ${sessionId}; deferring deletion to the next Host start`, error)
          const pending = await queuePending(manifest, permanent, 'move-failed')
          return pendingResult(pending)
        }
        await rollbackHostArchive()
        if (error instanceof KitError) throw error
        throw new KitError('TRASH_FAILED', `Could not move the session to the trash: ${error instanceof Error ? error.message : String(error)}`, 409)
      }

      const summary = {
        entryId: prepared.finalEntry,
        sessionId,
        title,
        deletedAt: manifest.deletedAt,
        deletedAtMs,
        sizeBytes: manifest.sizeBytes,
        workspace,
        archived: archivedBefore,
        pinned: pinnedBefore,
      }
      if (!permanent) return { ...summary, permanent: false, cacheCleared }
      // Immediate permanent deletion runs only after the reversible move succeeded.
      // (commitStagedMove already removed it when `permanent` is true.)
      return { ...summary, permanent: true, cacheCleared }
    })
  }

  /** List recoverable entries, newest deleted first. */
  async function listEntries() {
    await recoverStaging()
    const pending = await listPendingSummaries()
    let dirents
    try {
      dirents = await readdir(paths.trashRoot, { withFileTypes: true })
    } catch (error) {
      if (error?.code === 'ENOENT') return { items: [], totalBytes: 0, corrupt: 0, pending }
      throw error
    }
    const items = []
    let corrupt = 0
    for (const dirent of dirents) {
      if (!dirent.isDirectory() || dirent.name.startsWith('.')) continue
      if (!isValidEntryName(dirent.name)) continue
      try {
        const entry = await readEntry(dirent.name)
        if (entry.corrupt) {
          corrupt += 1
          items.push({
            entryId: dirent.name, corrupt: true,
            error: 'The trash entry is incomplete or its manifest is invalid.',
          })
          continue
        }
        const m = entry.manifest
        items.push({
          entryId: dirent.name,
          corrupt: false,
          sessionId: m.sessionId,
          title: m.title,
          deletedAt: m.deletedAt,
          deletedAtMs: m.deletedAtMs,
          sizeBytes: m.sizeBytes,
          eventCount: m.eventCount,
          workspace: m.workspace,
          archived: m.wasArchived,
          pinned: m.wasPinned,
          cwd: m.cwd,
          origin: m.origin,
        })
      } catch (error) {
        corrupt += 1
        items.push({ entryId: dirent.name, corrupt: true, error: error instanceof Error ? error.message : String(error) })
      }
    }
    items.sort((a, b) => (b.deletedAtMs ?? 0) - (a.deletedAtMs ?? 0))
    const totalBytes = items.reduce((sum, item) => sum + (item.sizeBytes ?? 0), 0)
    return { items, totalBytes, corrupt, pending }
  }

  /** Restore one trashed session and its Workspace state. */
  async function restore(entryId) {
    return serialize(async () => {
      await recoverStaging()
      const entry = await readEntry(entryId)
      if (entry.corrupt) throw new KitError('INVALID_ENTRY', 'This trash entry is damaged and cannot be restored.', 409)
      const manifest = entry.manifest
      const sessionId = manifest.sessionId
      if (!(await exists(paths.sessionsRoot))) await mkdir(paths.sessionsRoot, { recursive: true })
      const rootReal = await realSessionsRoot()
      const existing = await persistence.stat(sessionId).catch(() => undefined)
      if (existing !== undefined) throw new KitError('RESTORE_CONFLICT', 'A conversation with this id already exists. It was not restored.', 409)
      const destDir = manifestSessionDir(paths.sessionsRoot, manifest)
      if (!isInside(paths.sessionsRoot, destDir) || basename(destDir) !== sessionId) {
        throw new KitError('INVALID_ENTRY', 'The trash manifest points outside the sessions directory.', 409)
      }
      if (await exists(destDir)) throw new KitError('RESTORE_CONFLICT', 'The original session location is occupied. It was not restored.', 409)

      await mkdir(dirname(destDir), { recursive: true })
      const parentReal = await realpath(dirname(destDir))
      if (parentReal !== rootReal && !isInside(rootReal, parentReal)) {
        throw new KitError('UNSAFE_SESSION_PATH', 'The original session directory is outside the DSH sessions directory.', 409)
      }
      const dest = join(parentReal, basename(destDir))
      const source = join(entry.dir, 'session')
      await rename(source, dest)
      let snapshot
      try {
        snapshot = await persistence.stat(sessionId)
        if (snapshot === undefined) throw new Error('session is not visible to DSH persistence after restore')
      } catch (error) {
        try { await rename(dest, source) } catch (rollbackError) { warn('restore rollback failed', rollbackError) }
        throw new KitError('RESTORE_FAILED', `The conversation could not be restored: ${error instanceof Error ? error.message : String(error)}`, 500)
      }

      const warnings = []
      let workspaceRestored = false
      try {
        if (manifest.workspace !== null) {
          const workspace = registry.list().find((item) => String(item.id) === manifest.workspace.id)
          if (workspace !== undefined) {
            if (!workspace.sessionIds.includes(sessionId)) await workspace.attachSession(sessionId)
            const order = manifest.workspace.sessionIds
            const oldIndex = order.indexOf(sessionId)
            const successors = oldIndex >= 0 ? order.slice(oldIndex + 1) : []
            const current = [...workspace.sessionIds]
            const anchor = successors.find((id) => id !== sessionId && current.includes(id))
            if (anchor !== undefined) await workspace.insertSessionBefore(sessionId, anchor)
            else if (current.at(-1) !== sessionId) await workspace.insertSessionBefore(sessionId, undefined)
            workspaceRestored = true
          } else {
            warnings.push('Original project no longer exists; the conversation was restored without a project.')
          }
        }
      } catch (error) {
        warnings.push(`Could not restore the original project position: ${error instanceof Error ? error.message : String(error)}`)
        warn('workspace restore failed', error)
      }

      try {
        if (manifest.wasArchived) await registry.archiveSession(sessionId)
        else if (manifest.wasPinned) await registry.pinSession(sessionId)
      } catch (error) {
        warnings.push(`Could not restore the original archive/pin state: ${error instanceof Error ? error.message : String(error)}`)
        warn('archive/pin restore failed', error)
      }

      try {
        await rm(entry.dir, { recursive: true, force: true })
      } catch (error) {
        warnings.push('The session was restored, but its trash entry could not be removed.')
        warn('trash entry cleanup after restore failed', error)
      }
      await announceAdded(sessionId)
      return {
        restored: true,
        entryId,
        sessionId,
        title: manifest.title,
        workspaceRestored,
        archived: manifest.wasArchived,
        pinned: manifest.wasPinned,
        warnings,
      }
    })
  }

  /** Permanently erase one trash entry. */
  async function purge(entryId) {
    return serialize(async () => {
      const entry = await readEntry(entryId)
      const manifest = entry.corrupt ? undefined : entry.manifest
      await rm(entry.dir, { recursive: true, force: true })
      // Defensive cleanup: a previous interrupted trash may have left references.
      await cleanupReferencesIfAbsent(manifest)
      return { removed: true, entryId, sessionId: manifest?.sessionId ?? null }
    })
  }

  /** Permanently erase every trash entry. */
  async function empty() {
    return serialize(async () => {
      let dirents
      try {
        dirents = await readdir(paths.trashRoot, { withFileTypes: true })
      } catch (error) {
        if (error?.code === 'ENOENT') return { removed: 0, failed: [] }
        throw error
      }
      let removed = 0
      const failed = []
      for (const dirent of dirents) {
        if (!dirent.isDirectory() || dirent.name.startsWith('.') || !isValidEntryName(dirent.name)) continue
        try {
          const entry = await readEntry(dirent.name)
          await rm(entry.dir, { recursive: true, force: true })
          if (!entry.corrupt) await cleanupReferencesIfAbsent(entry.manifest)
          removed += 1
        } catch (error) {
          failed.push({ entryId: dirent.name, message: error instanceof Error ? error.message : String(error) })
          warn(`could not empty trash entry ${dirent.name}`, error)
        }
      }
      return { removed, failed }
    })
  }

  /** Delete entries older than the configured retention, if enabled. */
  async function sweepExpired() {
    if (config.trashRetentionDays <= 0) return { removed: 0 }
    return serialize(async () => {
      const { items } = await listEntries()
      const cutoff = Date.now() - config.trashRetentionDays * 86_400_000
      let removed = 0
      for (const item of items) {
        if (item.corrupt || item.deletedAtMs === undefined || item.deletedAtMs > cutoff) continue
        try {
          const entry = await readEntry(item.entryId)
          await rm(entry.dir, { recursive: true, force: true })
          removed += 1
        } catch (error) {
          warn(`retention sweep failed for ${item.entryId}`, error)
        }
      }
      return { removed }
    })
  }

  return { preview, trash, listEntries, restore, purge, empty, sweepExpired, processPendingDeletions, readTitle }
}
