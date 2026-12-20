import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, rm, mkdir, writeFile, readFile, readdir, stat as statFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import { LlmAdapter, createUserMessage } from '@deepseek-ai/dsh-llm'
import { mountAgentLoopTestDependencies, mountAgentLoopTestHarness } from '@deepseek-ai/dsh-agent-loop-testkit'
import * as JsonlPersistence from '@deepseek-ai/dsh-session-persistence-jsonl'
import { apply } from '../index.js'
import { kitPaths } from '../src/host/paths.js'
import { writerHandlesFor } from '../src/host/session-fence.js'
import { createTrashManager } from '../src/host/trash.js'

class ScriptedAdapter extends LlmAdapter {
  resolveModel(provider, model) { return Promise.resolve({ provider, id: model, name: model }) }
  async *stream() {
    yield { type: 'block-start', index: 0, blockType: 'text' }
    yield { type: 'text-delta', index: 0, text: 'answer' }
    yield { type: 'block-end', index: 0, block: { type: 'text', text: 'answer' } }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
}

/** A small faithful Workspace entity/registry stand-in for the public registry surface our Host uses. */
class FakeWorkspace {
  constructor(id, title, path, ids) { this.id = id; this.title = title; this.path = path; this._ids = [...ids] }
  get sessionIds() { return [...this._ids] }
  async detachSession(id) { this._ids = this._ids.filter((x) => x !== id) }
  async attachSession(id) { if (!this._ids.includes(id)) this._ids.unshift(id) }
  async insertSessionBefore(id, before) {
    const arr = this._ids.filter((x) => x !== id)
    let at = before === undefined ? arr.length : arr.indexOf(before)
    if (at < 0) at = arr.length
    arr.splice(at, 0, id)
    this._ids = arr
  }
}
class FakeRegistry {
  constructor(workspaces) { this.workspaces = workspaces; this.archived = []; this.pinned = [] }
  list() { return this.workspaces }
  get archivedSessionIds() { return [...this.archived] }
  get pinnedSessionIds() { return [...this.pinned] }
  async archiveSession(id) { if (!this.archived.includes(id)) this.archived.push(id); this.pinned = this.pinned.filter((x) => x !== id) }
  async unarchiveSession(id) { this.archived = this.archived.filter((x) => x !== id) }
  async pinSession(id) { if (!this.pinned.includes(id)) this.pinned = [id, ...this.pinned] }
  async unpinSession(id) { this.pinned = this.pinned.filter((x) => x !== id) }
}

async function makeFixture({ config } = {}) {
  const temp = await mkdtemp(join(tmpdir(), 'dsh-kit-trash-'))
  const home = join(temp, 'home')
  const paths = kitPaths(home)
  await mkdir(paths.trashRoot, { recursive: true })
  await mkdir(paths.projectionCacheDir, { recursive: true })
  process.env.DSH_HOME = home

  const ctx = new Context()
  await mountAgentLoopTestDependencies(ctx)
  ctx.llm.registerAdapter(['mock'], new ScriptedAdapter())
  await ctx.plugin(JsonlPersistence, { root: paths.sessionsRoot, compression: 'none' })
  await mountAgentLoopTestHarness(ctx)

  const routes = new Map()
  ctx.provide('connection', { fetch: { register(route) { routes.set(route.path, route) } } })
  const ws = new FakeWorkspace('ws-1', 'Test project', temp, ['session-trash-a', 'session-trash-b'])
  const registry = new FakeRegistry([ws])
  ctx.provide('workspaceRegistry', registry)
  ctx.provide('sessionQuery', {
    async readTitleSnapshot(id) {
      if (id.endsWith('-a')) return { session: { id }, title: { title: 'Trip planning' } }
      if (id.endsWith('-b')) return { session: { id }, title: { title: 'Second conversation' } }
      return { session: { id } }
    },
  })
  const removed = []
  ctx.on('api-session/removed', (id) => removed.push(id))
  apply(ctx, config ?? {})

  const handles = []
  for (const id of ['session-trash-a', 'session-trash-b']) {
    const handle = await ctx.agents.create({ sessionId: brandString(id), agentOptions: { provider: 'mock', model: 'mock' } })
    handle.agent.followup(createUserMessage({ content: [{ type: 'text', text: `hello ${id}` }], source: { kind: 'user' } }))
    await handle.agent.whenIdle()
    await ctx.sessions.flush(handle.agent.session)
    handles.push(handle)
  }
  // Simulate two projection-cache files; trash must remove the one for the moved session.
  await writeFile(join(paths.projectionCacheDir, 'session-trash-a.json'), '{"fake":true}')
  await writeFile(join(paths.projectionCacheDir, 'session-trash-b.json'), '{"fake":true}')
  // Deliberately keep both AgentHandles (and the Agents they published) live:
  // DSH 0.3.0-rc.4 does not destroy a resumed Agent when a Client releases it,
  // so these fixtures reproduce the real Host state that used to time out.

  const post = async (path, body) => {
    const route = routes.get(`/api/conversation-kit/${path}`)
    assert.ok(route, `route ${path} registered`)
    const response = await route.fetch(new Request(`http://localhost/api/conversation-kit/${path}`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}),
    }))
    return { status: response.status, body: await response.json() }
  }
  return {
    ctx, temp, home, paths, routes, ws, registry, removed, post, handles,
    async cleanup() {
      try { await ctx.fiber.dispose() } catch {}
      await rm(temp, { recursive: true, force: true })
      delete process.env.DSH_HOME
    },
  }
}

test('trash lifecycle: move, list, restore position/pins, archive state, purge and empty', async () => {
  const f = await makeFixture()
  try {
    const a = 'session-trash-a'
    const b = 'session-trash-b'
    f.registry.pinned = [a]

    const preview = await f.post('session.preview', { sessionId: a })
    assert.equal(preview.status, 200)
    assert.equal(preview.body.preview.title, 'Trip planning')
    assert.equal(preview.body.preview.workspace.id, 'ws-1')
    assert.equal(preview.body.preview.pinned, true)
    assert.equal(preview.body.preview.running, false)
    assert.equal(preview.body.preview.live, true, 'session was opened in this Host; its Agent is kept alive')
    assert.equal(preview.body.preview.blockCode, undefined)
    assert.ok(preview.body.preview.sizeBytes > 0)
    assert.equal(preview.body.preview.eventCount >= 0, true)
    const originalAgent = f.ctx.agents.get(a)
    assert.ok(originalAgent, 'Host Agent is live before deletion')
    assert.equal(f.ctx.sessions.get(a) !== undefined, true, 'Session is attached before deletion')
    assert.equal(writerHandlesFor(f.ctx.sessionPersistence, a).length > 0, true, 'a write handle is open')

    const trashed = await f.post('session.trash', { sessionId: a, prior: { archivedBefore: false, pinnedBefore: true } })
    assert.equal(trashed.status, 200)
    assert.equal(trashed.body.result.pending, undefined, 'rc.4 writer lifecycle deletes immediately, not pending')
    assert.equal(trashed.body.result.permanent, false)
    assert.equal(trashed.body.result.title, 'Trip planning')
    assert.equal(trashed.body.result.cacheCleared, true)
    const entryId = trashed.body.result.entryId
    assert.deepEqual(f.ws._ids, [b], 'workspace membership is removed')
    assert.deepEqual(f.registry.pinned, [], 'pin reference is removed')
    assert.ok(f.removed.includes(a), 'api-session/removed is emitted')
    assert.equal(await f.ctx.sessionPersistence.stat(a), undefined, 'DSH persistence no longer sees the session')
    assert.equal(f.ctx.sessions.get(a), undefined, 'surviving Session was detached from the in-memory store')
    assert.equal(f.ctx.agents.get(a), undefined, 'Agent registration was evicted so the id can be reopened later')
    assert.deepEqual(writerHandlesFor(f.ctx.sessionPersistence, a), [], 'no write handle remains for the moved session')
    assert.deepEqual(f.registry.archived, [], 'temporary archive reference is cleaned up after the move')
    await assert.rejects(statFile(join(f.paths.projectionCacheDir, `${a}.json`)))
    assert.equal(await statFile(join(f.paths.projectionCacheDir, `${b}.json`)).then(() => true), true, 'other cache is untouched')
    // Manifest records the original location, order and state.
    const manifest = JSON.parse(await readFile(join(f.paths.trashRoot, entryId, 'manifest.json'), 'utf8'))
    assert.equal(manifest.sessionId, a)
    assert.equal(manifest.wasPinned, true)
    assert.equal(manifest.wasArchived, false)
    assert.deepEqual(manifest.workspace.sessionIds, [a, b])
    assert.ok(manifest.sessionDirRel.endsWith(a))
    assert.ok(!manifest.sessionDirRel.startsWith('/'))

    const list = await f.post('trash.list', {})
    assert.equal(list.body.items.length, 1)
    assert.equal(list.body.items[0].title, 'Trip planning')
    assert.equal(list.body.items[0].workspace.title, 'Test project')
    assert.equal(list.body.items[0].sessionId, a)
    assert.equal(list.body.totalBytes, trashed.body.result.sizeBytes)

    // A second deletion while the session is absent must fail cleanly.
    const missing = await f.post('session.preview', { sessionId: a })
    assert.equal(missing.status, 404)
    assert.equal(missing.body.error.code, 'SESSION_NOT_FOUND')

    const restored = await f.post('trash.restore', { entryId })
    assert.equal(restored.status, 200)
    assert.equal(restored.body.result.restored, true)
    assert.equal(restored.body.result.workspaceRestored, true)
    assert.deepEqual(restored.body.result.warnings, [])
    assert.deepEqual(f.ws._ids, [a, b], 'original workspace position is restored')
    assert.deepEqual(f.registry.pinned, [a], 'pin state is restored')
    assert.ok(await f.ctx.sessionPersistence.stat(a), 'session is visible to persistence again')
    assert.equal((await f.post('trash.list', {})).body.items.length, 0)

    // The restored session can be reopened with the real Host path: the old
    // Agent is not silently reused with a closed writer or detached Session.
    const reopened = await f.ctx.agents.resume({ resumeSessionId: brandString(a), agentOptions: { provider: 'mock', model: 'mock' } })
    f.handles.push(reopened)
    assert.notEqual(reopened.agent, originalAgent)
    reopened.agent.followup(createUserMessage({ content: [{ type: 'text', text: 'after restore' }], source: { kind: 'user' } }))
    await reopened.agent.whenIdle()
    await f.ctx.sessions.flush(reopened.agent.session)
    assert.equal((await f.post('session.preview', { sessionId: a })).body.preview.live, true)

    // Restore conflict: creating a trash folder while the session is present must refuse without touching the live one.
    await f.post('session.trash', { sessionId: a })
    const conflictEntry = (await f.post('trash.list', {})).body.items[0].entryId
    // Restore A back, then try to restore the stale entry again.
    // First emulate a second copy being present by saving entry, restoring it, and restoring again.
    await f.post('trash.restore', { entryId: conflictEntry })
    // Manually copy the entry back to test the conflict guard.
    await mkdir(join(f.paths.trashRoot, conflictEntry, 'session'), { recursive: true })
    await writeFile(join(f.paths.trashRoot, conflictEntry, 'manifest.json'), JSON.stringify(manifest))
    const conflict = await f.post('trash.restore', { entryId: conflictEntry })
    assert.equal(conflict.status, 409)
    assert.equal(conflict.body.error.code, 'RESTORE_CONFLICT')
    const stale = await f.post('trash.purge', { entryId: conflictEntry })
    assert.equal(stale.status, 200)

    // Archive B; moving to trash clears the archive reference; restore puts it back.
    f.registry.archived = [b]
    const trashedB = await f.post('session.trash', { sessionId: b })
    assert.equal(trashedB.status, 200)
    assert.equal(trashedB.body.result.archived, true)
    assert.deepEqual(f.ws._ids, [a])
    assert.deepEqual(f.registry.archived, [])
    const listB = await f.post('trash.list', {})
    const restoredB = await f.post('trash.restore', { entryId: listB.body.items[0].entryId })
    assert.equal(restoredB.status, 200)
    assert.equal(restoredB.body.result.archived, true)
    assert.deepEqual(f.registry.archived, [b])
    assert.deepEqual(f.ws._ids, [a, b])

    // Permanent delete removes the stored log, references and cache without leaving trash.
    await f.post('session.trash', { sessionId: a })
    const purgeEntry = (await f.post('trash.list', {})).body.items[0].entryId
    const purged = await f.post('trash.purge', { entryId: purgeEntry })
    assert.equal(purged.status, 200)
    assert.equal(purged.body.result.removed, true)
    assert.equal(await f.ctx.sessionPersistence.stat(a), undefined)
    assert.deepEqual((await f.post('trash.list', {})).body.items.length, 0)
    assert.deepEqual((await readdir(f.paths.trashRoot)).filter((name) => !name.startsWith('.')), [])

    // Empty the trash: move B then empty.
    await f.post('session.trash', { sessionId: b })
    const emptied = await f.post('trash.empty', {})
    assert.equal(emptied.status, 200)
    assert.equal(emptied.body.result.removed, 1)
    assert.equal((await f.post('trash.list', {})).body.items.length, 0)
    assert.equal(await f.ctx.sessionPersistence.stat(b), undefined)
    assert.deepEqual(emptied.body.result.failed, [])

    // Invalid input is rejected before touching disk.
    assert.equal((await f.post('session.preview', { sessionId: '../escape' })).status, 400)
    assert.equal((await f.post('session.trash', { sessionId: '../escape' })).status, 400)
    assert.equal((await f.post('trash.restore', { entryId: '../escape' })).status, 400)
  } finally {
    await f.cleanup()
  }
})

test('a damaged trash entry is listed as corrupt and can only be removed', async () => {
  const f = await makeFixture()
  try {
    const broken = '20260101T000000000Z-broken-entry'
    await mkdir(join(f.paths.trashRoot, broken), { recursive: true })
    await writeFile(join(f.paths.trashRoot, broken, 'manifest.json'), '{"schema":99}')
    const listed = await f.post('trash.list', {})
    assert.equal(listed.status, 200)
    assert.equal(listed.body.items.length, 1)
    assert.equal(listed.body.items[0].corrupt, true)
    assert.equal(listed.body.corrupt, 1)
    const restore = await f.post('trash.restore', { entryId: broken })
    assert.equal(restore.status, 409)
    assert.equal(restore.body.error.code, 'INVALID_ENTRY')
    const purged = await f.post('trash.purge', { entryId: broken })
    assert.equal(purged.status, 200)
    assert.equal((await f.post('trash.list', {})).body.items.length, 0)
  } finally {
    await f.cleanup()
  }
})

test('a conversation opened by this Host is deleted while its real Agent is still live', async () => {
  const f = await makeFixture()
  try {
    const a = 'session-trash-a'
    const agent = f.ctx.agents.get(a)
    assert.ok(agent, 'the fixture kept the real Host Agent alive (no handle.dispose)')
    assert.equal(agent.status, 'idle')
    assert.equal(f.ctx.sessions.get(a) !== undefined, true)
    assert.equal(writerHandlesFor(f.ctx.sessionPersistence, a).length > 0, true)

    // Direct Host call: no Client pre-archive and no wait for Agent disposal.
    const result = await f.post('session.trash', { sessionId: a, prior: { archivedBefore: false, pinnedBefore: false } })
    assert.equal(result.status, 200, JSON.stringify(result.body))
    assert.equal(result.body.result.pending, undefined, 'rc.4 JSONL gets the immediate path, not pending')
    assert.equal(typeof result.body.result.entryId, 'string')
    assert.equal(await f.ctx.sessionPersistence.stat(a), undefined, 'log is gone from the sessions root')
    assert.ok(await statFile(join(f.paths.trashRoot, result.body.result.entryId, 'session', 'session.v4.jsonl')).then(() => true))
    assert.equal(f.ctx.sessions.get(a), undefined)
    assert.equal(f.ctx.agents.get(a), undefined)
    assert.equal(f.ctx.sessions.list().some((session) => session.id === a), false, 'no ghost live Session for the list')
    assert.deepEqual(writerHandlesFor(f.ctx.sessionPersistence, a), [], 'writer handle was closed')
    assert.deepEqual(f.registry.archived, [], 'temporary archive gate was removed after the move')
    assert.ok(f.removed.includes(a))

    // The surviving Agent object cannot write through the detached Session.
    await assert.rejects(f.ctx.sessions.flush(agent.session), /not live in this store/i)
    assert.equal(agent.status, 'idle')
  } finally {
    await f.cleanup()
  }
})

test('when the writer-close seam is unavailable, deletion archives and queues for the next Host start', async () => {
  const f = await makeFixture()
  try {
    const a = 'session-trash-a'
    f.registry.pinned = [a]
    const agent = f.ctx.agents.get(a)
    assert.ok(agent, 'real Host Agent is live')

    // Simulate a persistence backend/rc patch that hides the private tracker
    // used for writer close. Everything else is the real service.
    const realPersistence = f.ctx.sessionPersistence
    const facade = new Proxy(realPersistence, {
      get(target, prop) {
        if (prop === 'tracker') return undefined
        const value = Reflect.get(target, prop, target)
        return typeof value === 'function' ? value.bind(target) : value
      },
    })
    const manager = createTrashManager({
      ctx: {
        workspaceRegistry: f.registry,
        sessionPersistence: facade,
        sessions: f.ctx.sessions,
        agents: f.ctx.agents,
        get: (name) => f.ctx.get(name),
        emit: (...args) => f.ctx.emit(...args),
      },
      config: { trashRetentionDays: 0 },
      home: f.home,
      logger: { warn() {} },
    })

    const deferred = await manager.trash(a, { prior: { archivedBefore: false, pinnedBefore: true } })
    assert.equal(deferred.pending, true)
    assert.equal(deferred.entryId, null)
    assert.equal(deferred.pendingReason, 'writer-lifecycle-unavailable')
    assert.ok(await realPersistence.stat(a), 'log stays in place until the next start')
    assert.ok(f.ctx.agents.get(a), 'live Agent is not destroyed by the fallback')
    assert.ok(f.ctx.sessions.get(a), 'live Session remains until Host restart')
    assert.equal(writerHandlesFor(realPersistence, a).length > 0, true, 'writer was not closed unsafely')
    assert.deepEqual(f.registry.archived, [a], 'archive gate is active while pending')
    assert.deepEqual(f.registry.pinned, [], 'pin is held in the pending record, not the live registry')
    const listed = await manager.listEntries()
    assert.equal(listed.items.length, 0, 'nothing is falsely reported as a trash entry')
    assert.equal(listed.pending.length, 1)
    assert.equal(listed.pending[0].sessionId, a)
    assert.equal(listed.pending[0].mode, 'trash')
    // A repeated request reports the same pending state instead of stacking up.
    assert.equal((await manager.trash(a)).pending, true)
    assert.equal((await manager.listEntries()).pending.length, 1)

    // Simulate the next Host start: the old Agent is gone (shutdown releases
    // AgentHandles), and startup processing finishes the queued deletion.
    await f.handles[0].dispose()
    assert.equal(f.ctx.agents.get(a), undefined)
    assert.equal(f.ctx.sessions.get(a), undefined)
    assert.deepEqual(writerHandlesFor(realPersistence, a), [])
    const processed = await manager.processPendingDeletions()
    assert.deepEqual(processed, { processed: 1, remaining: 0 })
    assert.equal(await realPersistence.stat(a), undefined, 'pending deletion removed the session on restart')
    const after = await manager.listEntries()
    assert.equal(after.pending.length, 0)
    assert.equal(after.items.length, 1, 'the pending move became a real trash entry')
    assert.deepEqual(f.registry.archived, [])
    assert.deepEqual(f.registry.pinned, [])
    assert.ok(f.ws._ids.includes('session-trash-b'))
    assert.equal(f.ws._ids.includes(a), false)
    const restored = await manager.restore(after.items[0].entryId)
    assert.equal(restored.restored, true)
    assert.deepEqual(f.registry.pinned, [a], 'original pin is restored from the pending manifest')
    assert.ok(await realPersistence.stat(a))
  } finally {
    await f.cleanup()
  }
})

test('an unused blank conversation can be moved to trash and restored', async () => {
  const f = await makeFixture()
  try {
    const id = 'session-trash-blank'
    f.ws._ids.push(id)
    const handle = await f.ctx.agents.create({ sessionId: brandString(id), agentOptions: { provider: 'mock', model: 'mock' } })
    // Preview runs while the blank conversation is still live (as the Client does);
    // its read-only preparation materializes the empty log so it can go to trash.
    const preview = await f.post('session.preview', { sessionId: id })
    assert.equal(preview.status, 200)
    assert.equal(preview.body.preview.title, '')
    assert.equal(preview.body.preview.running, false)
    assert.equal(preview.body.preview.blockCode, undefined)
    assert.ok(f.ctx.agents.get(id), 'blank session still has its live Host Agent')
    const moved = await f.post('session.trash', { sessionId: id })
    assert.equal(moved.status, 200, JSON.stringify(moved.body))
    assert.equal(moved.body.result.pending, undefined, 'blank live session is fenced and moved immediately')
    assert.equal(moved.body.result.sessionId, id)
    assert.equal(moved.body.result.title, '')
    assert.equal(await f.ctx.sessionPersistence.stat(id), undefined)
    assert.equal(f.ctx.agents.get(id), undefined)
    assert.equal(f.ctx.sessions.get(id), undefined)
    assert.deepEqual(writerHandlesFor(f.ctx.sessionPersistence, id), [])
    assert.deepEqual(f.ws._ids.filter((value) => value !== 'session-trash-a' && value !== 'session-trash-b'), [])
    const listed = await f.post('trash.list', {})
    const entry = listed.body.items.find((item) => item.sessionId === id)
    assert.ok(entry, 'blank entry is listed')
    const restored = await f.post('trash.restore', { entryId: entry.entryId })
    assert.equal(restored.status, 200, JSON.stringify(restored.body))
    assert.ok(await f.ctx.sessionPersistence.stat(id), 'blank conversation is visible again')
    assert.ok(f.ws._ids.includes(id), 'workspace membership is restored')
  } finally {
    await f.cleanup()
  }
})

test('immediate permanent deletion removes the log and references without creating a recoverable entry', async () => {
  const f = await makeFixture()
  try {
    const a = 'session-trash-a'
    const b = 'session-trash-b'
    assert.ok(f.ctx.agents.get(a), 'target is opened in this Host')
    const result = await f.post('session.trash', { sessionId: a, permanent: true })
    assert.equal(result.status, 200)
    assert.equal(result.body.result.pending, undefined, 'live Agent does not block immediate permanent deletion on rc.4')
    assert.equal(result.body.result.permanent, true)
    assert.equal(result.body.result.cacheCleared, true)
    assert.equal(await f.ctx.sessionPersistence.stat(a), undefined)
    assert.equal(f.ctx.sessions.get(a), undefined)
    assert.equal(f.ctx.agents.get(a), undefined)
    assert.deepEqual(writerHandlesFor(f.ctx.sessionPersistence, a), [])
    assert.deepEqual(f.ws._ids, [b])
    assert.equal((await f.post('trash.list', {})).body.items.length, 0)
    assert.deepEqual((await readdir(f.paths.trashRoot)).filter((name) => !name.startsWith('.')), [])
    // B is untouched and can still be moved normally.
    const after = await f.post('session.preview', { sessionId: b })
    assert.equal(after.status, 200)
    assert.equal(after.body.preview.title, 'Second conversation')
  } finally {
    await f.cleanup()
  }
})

test('opt-in trashRetentionDays permanently deletes entries older than the configured age when listing', async () => {
  const f = await makeFixture({ config: { trashRetentionDays: 30 } })
  try {
    const a = 'session-trash-a'
    const moved = await f.post('session.trash', { sessionId: a })
    assert.equal(moved.status, 200)
    const entryId = moved.body.result.entryId
    // Age the manifest to 31 days before the next trash listing.
    const manifestPath = join(f.paths.trashRoot, entryId, 'manifest.json')
    const manifest = JSON.parse(await readFile(manifestPath, 'utf8'))
    const old = Date.now() - 31 * 86_400_000
    manifest.deletedAtMs = old
    manifest.deletedAt = new Date(old).toISOString()
    await writeFile(manifestPath, JSON.stringify(manifest))
    // Background counts / reconnect fetches must not sweep.
    const quiet = await f.post('trash.list', {})
    assert.equal(quiet.status, 200)
    assert.equal(quiet.body.items.length, 1, 'listing without the explicit sweep flag leaves entries intact')
    // Opening or retrying the trash sends sweep:true.
    const listed = await f.post('trash.list', { sweep: true })
    assert.equal(listed.status, 200)
    assert.equal(listed.body.items.length, 0, 'expired entry was swept before listing')
    assert.equal(await f.ctx.sessionPersistence.stat(a), undefined)
    assert.deepEqual((await readdir(f.paths.trashRoot)).filter((name) => !name.startsWith('.')), [])
  } finally {
    await f.cleanup()
  }
})

test('a running conversation refuses trash and permanent delete before touching its files', async () => {
  const f = await makeFixture()
  try {
    const id = 'session-trash-running'
    const ws = new FakeWorkspace('ws-run', 'Run', f.temp, [id])
    f.registry.workspaces.push(ws)
    const gate = Promise.withResolvers()
    let started
    const startedPromise = new Promise((resolve) => { started = resolve })
    // Hold the model stream open so the conversation is genuinely running.
    class GatedAdapter extends LlmAdapter {
      resolveModel(provider, model) { return Promise.resolve({ provider, id: model, name: model }) }
      async *stream() {
        started()
        await gate.promise
        yield { type: 'block-start', index: 0, blockType: 'text' }
        yield { type: 'text-delta', index: 0, text: 'done' }
        yield { type: 'block-end', index: 0, block: { type: 'text', text: 'done' } }
        yield { type: 'finish', reason: { kind: 'stop' } }
      }
    }
    f.ctx.llm.registerAdapter(['gated'], new GatedAdapter())
    const busyHandle = await f.ctx.agents.create({ sessionId: brandString(id), agentOptions: { provider: 'gated', model: 'gated' } })
    busyHandle.agent.followup(createUserMessage({ content: [{ type: 'text', text: 'slow' }], source: { kind: 'user' } }))
    await startedPromise
    const preview = await f.post('session.preview', { sessionId: id })
    assert.equal(preview.status, 200)
    assert.equal(preview.body.preview.running, true)
    assert.equal(preview.body.preview.blockCode, 'SESSION_BUSY')
    const refused = await f.post('session.trash', { sessionId: id })
    assert.equal(refused.status, 409)
    assert.equal(refused.body.error.code, 'SESSION_BUSY')
    assert.ok(await f.ctx.sessionPersistence.stat(id), 'file still exists')
    assert.deepEqual(ws._ids, [id], 'workspace reference untouched')
    assert.ok(f.ctx.agents.get(id), 'running Agent is kept')
    assert.ok(f.ctx.sessions.get(id), 'running Session is kept')
    assert.equal(writerHandlesFor(f.ctx.sessionPersistence, id).length > 0, true, 'running writer is untouched')
    gate.resolve()
    await busyHandle.agent.whenIdle()
    await busyHandle.dispose()
  } finally {
    await f.cleanup()
  }
})
