/**
 * Safe in-process fencing for deleting a conversation that was opened during
 * this Host process.
 *
 * DSH 0.3.0-rc.4 keeps a resumed Agent alive for the lifetime of the Host:
 * releasing Client references or archiving the Session does not dispose it
 * (the API controller intentionally drops `AgentHandle`). Deletion therefore
 * cannot wait for `ctx.sessions.get(id)` / `ctx.agents.get(id)` to disappear.
 *
 * The shipped JSONL persistence exposes no public "close writer by id" method.
 * Its rc.4 runtime still offers the exact pieces used by DSH's own teardown:
 *   - `persistence.tracker.writers` / `.openHandles` (write handle bookkeeping)
 *   - `JsonlSessionHandle.close()` (drains live events, releases the lease)
 *   - `ctx.agents.store.get(id)` + `AgentRegistry.detachEntered(entry)`
 *   - `ctx.sessions.store.get(id)` + `SessionEntry.detach()` (emits session/disposed)
 *
 * These are private rc.4 seams, not long-term public API. Every shape is
 * feature-detected before anything is mutated; when any piece is unavailable
 * the caller must degrade to "archive now, delete on next Host start" instead
 * of pretending the conversation was deleted.
 */

const DEFAULT_TIMEOUT_MS = 5000

class FenceError extends Error {
  constructor(reason, cause) {
    super(reason)
    this.name = 'FenceError'
    this.reason = reason
    this.cause = cause
  }
}

async function withTimeout(operation, ms, label) {
  let timer
  try {
    return await Promise.race([
      Promise.resolve(operation),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new FenceError('timeout', new Error(`${label} timed out after ${String(ms)} ms`))), ms)
      }),
    ])
  } finally {
    clearTimeout(timer)
  }
}

/**
 * List every rc.4 write handle for one session, or `undefined` when the
 * persistence backend does not expose a shape we can prove is safe.
 * A `null` entry in `writers` means a handle is being constructed: unsafe.
 * @param {any} persistence
 * @param {string} sessionId
 * @returns {any[] | undefined}
 */
export function writerHandlesFor(persistence, sessionId) {
  const tracker = persistence?.tracker
  if (tracker === null || tracker === undefined) return undefined
  const writers = tracker.writers
  const openHandles = tracker.openHandles
  if (!(writers instanceof Map)) return undefined
  if (!(openHandles instanceof Set) || typeof openHandles[Symbol.iterator] !== 'function') return undefined
  const handles = new Set()
  if (writers.has(sessionId)) {
    const direct = writers.get(sessionId)
    if (direct === null || direct === undefined) return undefined
    if (direct.access !== 'write' || typeof direct.close !== 'function') return undefined
    handles.add(direct)
  }
  for (const handle of openHandles) {
    if (handle?.id !== sessionId || handle?.access !== 'write') continue
    if (typeof handle.close !== 'function') return undefined
    handles.add(handle)
  }
  return [...handles]
}

/** Whether the session store still contains this exact Session and a detach seam. */
function sessionEntryFor(sessions, liveSession) {
  const store = sessions?.store
  if (!(store instanceof Map)) return undefined
  const entry = store.get(liveSession.id)
  if (entry === undefined || entry.session !== liveSession || typeof entry.detach !== 'function') return undefined
  return entry
}

/** Whether the Agent registry still contains this exact Agent and a detach seam. */
function agentEntryFor(agents, agent) {
  const store = agents?.store
  if (!(store instanceof Map)) return undefined
  const entry = store.get(agent.id)
  if (entry === undefined || entry.agent !== agent) return undefined
  if (typeof agents.detachEntered !== 'function') return undefined
  return entry
}

/**
 * Flush, close the session's persistence writer(s), evict its live Agent
 * registration and detach its Session store entry. After this resolves with
 * `{ ok: true }`, the in-memory Agent is still owned by the loop until Host
 * shutdown but cannot be addressed by id, cannot append (the Session is no
 * longer attached to a store), and has no writer that could recreate or grow
 * the log. The DSH Archive gate must already be active so no new step is
 * admitted during the operation.
 *
 * @param {{sessions: any, agents: any, persistence: any, sessionId: string, timeoutMs?: number}} options
 * @returns {Promise<{ok: true} | {ok: false, reason: string, detail?: string}>}
 */
export async function fenceLiveSession({ sessions, agents, persistence, sessionId, timeoutMs = DEFAULT_TIMEOUT_MS }) {
  const liveSession = sessions.get(sessionId)
  const agent = agents.get(sessionId)
  if (liveSession === undefined && agent === undefined) return { ok: true }

  // Preflight every private seam before closing or evicting anything.
  let handles = writerHandlesFor(persistence, sessionId)
  if (handles === undefined) return { ok: false, reason: 'writer-lifecycle-unavailable' }
  const agentEntry = agent === undefined ? undefined : agentEntryFor(agents, agent)
  if (agent !== undefined && agentEntry === undefined) return { ok: false, reason: 'agent-registry-unavailable' }
  let sessionEntry = liveSession === undefined ? undefined : sessionEntryFor(sessions, liveSession)
  if (liveSession !== undefined && sessionEntry === undefined) return { ok: false, reason: 'session-store-unavailable' }

  // Drain every buffered event before closing the writer. DSH's own
  // `session/flush` listener calls writer.drainLive() + writer.flush().
  if (liveSession !== undefined) {
    try {
      await withTimeout(sessions.flush(liveSession), timeoutMs, `flush of session ${sessionId}`)
    } catch (error) {
      return { ok: false, reason: 'flush-failed', detail: error instanceof Error ? error.message : String(error) }
    }
    handles = writerHandlesFor(persistence, sessionId)
    if (handles === undefined) return { ok: false, reason: 'writer-lifecycle-unavailable' }
    sessionEntry = sessionEntryFor(sessions, liveSession)
    if (sessionEntry === undefined) return { ok: false, reason: 'session-store-unavailable' }
  }

  // Close every write handle, awaiting both close() and any closeCompletion
  // that the backend still exposes. writer.close() is idempotent in rc.4.
  try {
    const closings = new Set()
    for (const writer of handles) {
      const closing = writer.close()
      closings.add(withTimeout(closing, timeoutMs, `writer close of session ${sessionId}`))
    }
    await Promise.all(closings)
    const completion = persistence?.tracker?.closeCompletion?.(sessionId)
    if (completion !== undefined && completion !== null) {
      await withTimeout(completion, timeoutMs, `writer retirement of session ${sessionId}`)
    }
  } catch (error) {
    const reason = error instanceof FenceError && error.reason === 'timeout' ? 'writer-close-timeout' : 'writer-close-failed'
    return { ok: false, reason, detail: error instanceof Error ? error.message : String(error) }
  }

  const remaining = writerHandlesFor(persistence, sessionId)
  if (remaining === undefined || remaining.length > 0) {
    return { ok: false, reason: 'writer-still-active', detail: `${String(remaining?.length ?? -1)} write handle(s) remain` }
  }

  // Remove the live registrations. Order matters: agent/disposed fires first
  // while the Session is still listed, then session/disposed is the final
  // removal edge the API controller forwards as `api-session/removed`.
  try {
    if (agent !== undefined) {
      if (agents.get(sessionId) !== agent) return { ok: false, reason: 'agent-changed' }
      const currentEntry = agentEntryFor(agents, agent)
      if (currentEntry === undefined || currentEntry !== agentEntry) return { ok: false, reason: 'agent-changed' }
      agents.detachEntered(agentEntry)
    }
    if (liveSession !== undefined) {
      if (sessions.get(sessionId) !== liveSession) return { ok: false, reason: 'session-changed' }
      const currentEntry = sessionEntryFor(sessions, liveSession)
      if (currentEntry === undefined || currentEntry !== sessionEntry) return { ok: false, reason: 'session-changed' }
      sessionEntry.detach()
    }
  } catch (error) {
    return { ok: false, reason: 'live-entry-evict-failed', detail: error instanceof Error ? error.message : String(error) }
  }

  const afterHandles = writerHandlesFor(persistence, sessionId)
  if (afterHandles === undefined || afterHandles.length > 0) return { ok: false, reason: 'writer-still-active' }
  if (liveSession !== undefined && sessions.get(sessionId) !== undefined) return { ok: false, reason: 'session-still-live' }
  if (agent !== undefined && agents.get(sessionId) !== undefined) return { ok: false, reason: 'agent-still-registered' }
  return { ok: true }
}
