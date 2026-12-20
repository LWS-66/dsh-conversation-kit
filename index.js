/**
 * DSH Conversation Kit — Host half.
 *
 * Registers an authenticated same-origin JSON API on the DSH Connection for:
 *  - recoverable session deletion (a real trash, restore, permanent delete);
 *  - in-place editing of an ordinary sent message and resending it in the
 *    same session.
 *
 * Exact Fetch routes only accept the Host owner principal (`Peer.principal.kind
 * === 'owner'`), which is the signed-in Desktop owner. There is deliberately no
 * agent tool and no remote-policy exception: only a human in the authenticated
 * DSH UI can move sessions to the trash or rewrite conversation history.
 */
import { KitError, statusForCode } from './src/host/errors.js'
import { Config as configSchema, resolveConfig } from './src/host/config.js'
import { dshHomeFromEnv, isValidSessionId } from './src/host/paths.js'
import { createTrashManager } from './src/host/trash.js'
import { createEditManager } from './src/host/edit.js'

export const name = 'conversation-kit'
export const inject = ['connection', 'agents', 'sessions', 'workspaceRegistry', 'sessionPersistence']
export const Config = configSchema

const API_PREFIX = '/api/conversation-kit'
const MAX_BODY_BYTES = 512 * 1024

/** @param {string} message */
function errorBody(message) {
  return JSON.stringify({ ok: false, error: { code: 'INTERNAL_ERROR', message, committed: false } })
}

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  })
}

async function readJsonBody(request) {
  const declared = request.headers.get('content-length')
  if (declared !== null) {
    const length = Number(declared)
    if (Number.isFinite(length) && length > MAX_BODY_BYTES) {
      throw new KitError('INVALID_REQUEST', 'The request body is too large.', 413)
    }
  }
  const raw = await request.text()
  if (raw.length > MAX_BODY_BYTES) throw new KitError('INVALID_REQUEST', 'The request body is too large.', 413)
  if (raw.trim().length === 0) return {}
  let value
  try {
    value = JSON.parse(raw)
  } catch {
    throw new KitError('INVALID_REQUEST', 'The request body must be JSON.', 400)
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new KitError('INVALID_REQUEST', 'The request body must be a JSON object.', 400)
  }
  return value
}

function requireSessionId(body) {
  if (!isValidSessionId(body.sessionId)) throw new KitError('INVALID_SESSION_ID', 'A valid sessionId is required.', 400)
  return body.sessionId
}

function requireEntryId(body) {
  if (typeof body.entryId !== 'string' || body.entryId.length === 0) throw new KitError('INVALID_ENTRY', 'A trash entryId is required.', 400)
  return body.entryId
}

/** Run one API handler with stable JSON error mapping. */
async function handle(handler) {
  try {
    const value = await handler()
    if (value && value.ok === false && value.error) {
      return jsonResponse(value, statusForCode(value.error.code))
    }
    return jsonResponse({ ok: true, ...value })
  } catch (error) {
    if (error instanceof KitError) {
      return jsonResponse({
        ok: false,
        error: { code: error.code, message: error.message, committed: false, ...(error.details ?? {}) },
      }, error.status)
    }
    const message = error instanceof Error ? error.message : String(error)
    return jsonResponse({
      ok: false,
      error: { code: 'INTERNAL_ERROR', message: message || 'Unexpected Host error', committed: false },
    }, 500)
  }
}

/**
 * @param {any} ctx Host Cordis context
 * @param {unknown} [config]
 */
export function apply(ctx, config) {
  const resolved = resolveConfig(config)
  const logger = ctx.logger
  const connection = ctx.get('connection')
  if (connection === undefined || typeof connection.fetch?.register !== 'function') {
    throw new Error('conversation-kit: the DSH authenticated Connection fetch registry is unavailable')
  }
  const home = dshHomeFromEnv()
  const trash = createTrashManager({ ctx, config: resolved, home, logger })
  const edit = createEditManager({ ctx, logger })

  /** @param {string} path @param {(body:any, request:Request)=>Promise<any>} handler */
  function route(path, handler) {
    connection.fetch.register({
      path: `${API_PREFIX}/${path}`,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: async (request) => handle(async () => {
        const body = await readJsonBody(request)
        return handler(body, request)
      }),
    })
  }

  route('session.preview', async (body) => {
    const sessionId = requireSessionId(body)
    return { preview: await trash.preview(sessionId) }
  })

  route('session.trash', async (body) => {
    const sessionId = requireSessionId(body)
    if (body.permanent !== undefined && typeof body.permanent !== 'boolean') {
      throw new KitError('INVALID_REQUEST', 'permanent must be a boolean.', 400)
    }
    if (body.prior !== undefined && body.prior !== null) {
      if (typeof body.prior !== 'object' || Array.isArray(body.prior)) throw new KitError('INVALID_REQUEST', 'prior must be an object.', 400)
      if (body.prior.archivedBefore !== undefined && typeof body.prior.archivedBefore !== 'boolean') throw new KitError('INVALID_REQUEST', 'prior.archivedBefore must be a boolean.', 400)
      if (body.prior.pinnedBefore !== undefined && typeof body.prior.pinnedBefore !== 'boolean') throw new KitError('INVALID_REQUEST', 'prior.pinnedBefore must be a boolean.', 400)
    }
    const result = await trash.trash(sessionId, { permanent: body.permanent === true, prior: body.prior })
    return { result }
  })

  route('trash.list', async (body) => {
    if (body.sweep !== undefined && typeof body.sweep !== 'boolean') {
      throw new KitError('INVALID_REQUEST', 'sweep must be a boolean.', 400)
    }
    // Only an explicit user opening/retry of the trash sweeps expired entries;
    // the background count fetch and reconnects must not permanently delete.
    if (body.sweep === true && resolved.trashRetentionDays > 0) {
      try { await trash.sweepExpired() } catch (error) { logger?.warn?.('conversation-kit: retention sweep failed: %s', error instanceof Error ? error.message : error) }
    }
    const result = await trash.listEntries()
    return { ...result }
  })

  route('trash.restore', async (body) => {
    const entryId = requireEntryId(body)
    return { result: await trash.restore(entryId) }
  })

  route('trash.purge', async (body) => {
    const entryId = requireEntryId(body)
    return { result: await trash.purge(entryId) }
  })

  route('trash.empty', async () => {
    return { result: await trash.empty() }
  })

  route('message.edit', async (body) => {
    const sessionId = requireSessionId(body)
    if (typeof body.messageId !== 'string' || body.messageId.length === 0 || body.messageId.length > 512) {
      throw new KitError('INVALID_REQUEST', 'A valid messageId is required.', 400)
    }
    if (typeof body.text !== 'string') throw new KitError('INVALID_REQUEST', 'text must be a string.', 400)
    const result = await edit.edit(sessionId, body.messageId, body.text)
    return result
  })

  // Finish deferred deletions first, then recover crash-interrupted staging
  // entries and apply opt-in retention once. A new Host has no old Agents or
  // writers, so deferred deletes are safe to complete here.
  ctx.effect(() => {
    let cancelled = false
    void (async () => {
      try {
        const pending = await trash.processPendingDeletions()
        if (pending.remaining > 0) logger?.warn?.('conversation-kit: %d deferred deletion(s) still pending', pending.remaining)
      } catch (error) {
        logger?.warn?.('conversation-kit: pending deletion processing failed: %s', error instanceof Error ? error.message : error)
      }
      try {
        const listed = await trash.listEntries()
        if (!cancelled && resolved.trashRetentionDays > 0) await trash.sweepExpired()
        if (!cancelled && listed.corrupt > 0) logger?.warn?.('conversation-kit: %d damaged trash entr%s found', listed.corrupt, listed.corrupt === 1 ? 'y' : 'ies')
      } catch (error) {
        logger?.warn?.('conversation-kit: trash startup recovery failed: %s', error instanceof Error ? error.message : error)
      }
    })()
    return () => { cancelled = true }
  }, 'conversation-kit: trash startup recovery')
}
