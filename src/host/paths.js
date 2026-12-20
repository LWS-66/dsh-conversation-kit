/**
 * Path and manifest safety helpers. Everything persisted by this plugin is
 * checked against the DSH home before a filesystem mutation.
 */
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'

/** Session ids are opaque, but never path syntax: letters, digits, `_`, `-`, `.`. */
const SESSION_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/
const SESSION_FILE_RE = /^session\.v\d+\.jsonl(?:\.zstd)?$/
export const MANIFEST_SCHEMA = 1
export const EDIT_MARKER_PREFIX = 'conversation-kit-edit:'
export const EDIT_MARKER_SOURCE = 'conversation-kit-edit'

/** @param {unknown} value */
export function isValidSessionId(value) {
  return typeof value === 'string'
    && SESSION_ID_RE.test(value)
    && value !== '.'
    && value !== '..'
    && !value.includes('..')
}

/** @param {unknown} value */
export function isSessionFileName(value) {
  return typeof value === 'string' && SESSION_FILE_RE.test(value)
}

/** @param {NodeJS.ProcessEnv} [env] */
export function dshHomeFromEnv(env = process.env) {
  const raw = env?.DSH_HOME?.trim()
  return resolve(raw !== undefined && raw.length > 0 ? raw : join(homedir(), '.dsh'))
}

/** Resolve every path this plugin owns below DSH_HOME. */
export function kitPaths(home) {
  const root = resolve(home)
  return {
    home: root,
    sessionsRoot: join(root, 'sessions'),
    trashBase: join(root, 'trash', 'dsh-conversation-kit'),
    trashRoot: join(root, 'trash', 'dsh-conversation-kit', 'sessions'),
    projectionCacheDir: join(root, 'storages', 'session_projcache', 'sessions'),
  }
}

/**
 * Whether `candidate` is strictly inside `root` (not equal to it), using the
 * platform's path semantics. This is the lexical half; callers that touch the
 * filesystem also compare realpaths so symlinks/junctions cannot escape.
 * @param {string} root
 * @param {string} candidate
 */
export function isInside(root, candidate) {
  const rel = relative(resolve(root), resolve(candidate))
  return rel.length > 0 && rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel)
}

/** Normalize a stored slash-separated relative directory path, or return undefined. */
export function safeRelativeDir(value) {
  if (typeof value !== 'string' || value.length === 0 || value.length > 1024) return undefined
  if (value.startsWith('/') || value.startsWith('\\') || /^[A-Za-z]:/.test(value) || value.includes('\0')) return undefined
  const parts = value.split(/[\\/]+/).filter(Boolean)
  if (parts.length === 0) return undefined
  if (parts.some((part) => part === '.' || part === '..' || part.length > 255)) return undefined
  return parts
}

/**
 * Validate a persisted trash manifest. A manifest is the only authority for
 * restoring a session's original location and references.
 * @param {unknown} value
 */
export function validateManifest(value) {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  const m = /** @type {Record<string, unknown>} */ (value)
  if (m.schema !== MANIFEST_SCHEMA) return undefined
  if (!isValidSessionId(m.sessionId)) return undefined
  if (typeof m.deletedAt !== 'string' || !Number.isFinite(Date.parse(m.deletedAt))) return undefined
  if (typeof m.deletedAtMs !== 'number' || !Number.isSafeInteger(m.deletedAtMs) || m.deletedAtMs < 0) return undefined
  if (m.deletedAtMs > Date.now() + 24 * 60 * 60 * 1000) return undefined
  if (typeof m.title !== 'string' || m.title.length > 4096) return undefined
  if (typeof m.sizeBytes !== 'number' || !Number.isSafeInteger(m.sizeBytes) || m.sizeBytes < 0) return undefined
  if (typeof m.eventCount !== 'number' || !Number.isSafeInteger(m.eventCount) || m.eventCount < 0) return undefined
  if (m.wasArchived !== true && m.wasArchived !== false) return undefined
  if (m.wasPinned !== true && m.wasPinned !== false) return undefined
  const relParts = safeRelativeDir(m.sessionDirRel)
  if (relParts === undefined || relParts.at(-1) !== m.sessionId) return undefined
  if (!isSessionFileName(m.sessionFile)) return undefined
  if (m.workspace !== null && m.workspace !== undefined) {
    if (typeof m.workspace !== 'object' || Array.isArray(m.workspace)) return undefined
    const w = /** @type {Record<string, unknown>} */ (m.workspace)
    if (typeof w.id !== 'string' || w.id.length === 0 || w.id.length > 256) return undefined
    if (typeof w.title !== 'string' || w.title.length > 4096) return undefined
    if (typeof w.path !== 'string' || w.path.length > 4096) return undefined
    if (!Array.isArray(w.sessionIds) || w.sessionIds.length > 20000
      || !w.sessionIds.every((id) => isValidSessionId(id))) return undefined
  }
  return /** @type {any} */ (m)
}

/** Absolute original session directory for a manifest under a fresh sessions root. */
export function manifestSessionDir(sessionsRoot, manifest) {
  return resolve(sessionsRoot, ...safeRelativeDir(manifest.sessionDirRel))
}

/** Absolute original log path for a manifest under a fresh sessions root. */
export function manifestSessionFile(sessionsRoot, manifest) {
  return join(manifestSessionDir(sessionsRoot, manifest), basename(manifest.sessionFile))
}

/** Create a collision-resistant trash folder name for a session deletion. */
export function entryNameFor(sessionId, now = Date.now(), nonce = '') {
  const stamp = new Date(now).toISOString().replace(/[-:.]/g, '')
  const suffix = nonce.length > 0 ? `-${nonce}` : ''
  return `${stamp}-${sessionId}${suffix}`
}

/** Validate a trash entry folder identifier (a single path segment). */
export function isValidEntryName(value) {
  return typeof value === 'string'
    && value.length > 0
    && value.length <= 512
    && !value.startsWith('.')
    && !/[\\/\0]/.test(value)
    && value !== '.'
    && value !== '..'
}

export { basename, dirname, join, relative, resolve, sep }
