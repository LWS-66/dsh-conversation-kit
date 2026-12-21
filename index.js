/**
 * DSH Conversation Kit — Host half.
 *
 * Registers an authenticated same-origin JSON API on the DSH Connection for:
 *  - permanent deletion of a conversation (optionally on a durable retry
 *    path when the DSH writer cannot be closed synchronously);
 *  - in-place editing of an ordinary sent message and resending it in the
 *    same session.
 *
 * Exact Fetch routes only accept the Host owner principal (`Peer.principal.kind
 * === 'owner'`), which is the signed-in Desktop owner. There is deliberately no
 * agent tool and no remote-policy exception: only a human in the authenticated
 * DSH UI can delete a conversation or rewrite its visible history.
 */
import { KitError, statusForCode } from './src/host/errors.js'
import { dshHomeFromEnv, isValidSessionId } from './src/host/paths.js'
import { createTrashManager } from './src/host/trash.js'
import { createEditManager } from './src/host/edit.js'

export const name = 'conversation-kit'
export const inject = ['connection', 'agents', 'sessions', 'workspaceRegistry', 'sessionPersistence']

const API_PREFIX = '/api/conversation-kit'
const MAX_BODY_BYTES = 512 * 1024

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
 */
export function apply(ctx) {
  const logger = ctx.logger
  const connection = ctx.get('connection')
  if (connection === undefined || typeof connection.fetch?.register !== 'function') {
    throw new Error('conversation-kit: the DSH authenticated Connection fetch registry is unavailable')
  }
  const home = dshHomeFromEnv()
  // The v0.1 recoverable-trash methods still live in trash.js, but v0.2 only
  // exposes permanent deletion. Retention and restore are never invoked.
  const trash = createTrashManager({ ctx, config: { trashRetentionDays: 0 }, home, logger })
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

  route('session.delete', async (body) => {
    const sessionId = requireSessionId(body)
    if (body.prior !== undefined && body.prior !== null) {
      if (typeof body.prior !== 'object' || Array.isArray(body.prior)) throw new KitError('INVALID_REQUEST', 'prior must be an object.', 400)
      if (body.prior.archivedBefore !== undefined && typeof body.prior.archivedBefore !== 'boolean') throw new KitError('INVALID_REQUEST', 'prior.archivedBefore must be a boolean.', 400)
      if (body.prior.pinnedBefore !== undefined && typeof body.prior.pinnedBefore !== 'boolean') throw new KitError('INVALID_REQUEST', 'prior.pinnedBefore must be a boolean.', 400)
    }
    // This endpoint is permanent-only by construction: there is no request
    // field that can select the recoverable path.
    const result = await trash.trash(sessionId, { permanent: true, prior: body.prior })
    return { result }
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

  // Finish deferred permanent deletions from an earlier Host. A new Host has
  // no old Agents or writers, so those deletes are safe to complete here.
  ctx.effect(() => {
    void (async () => {
      try {
        const pending = await trash.processPendingDeletions()
        if (pending.remaining > 0) logger?.warn?.('conversation-kit: %d deferred deletion(s) still pending', pending.remaining)
      } catch (error) {
        logger?.warn?.('conversation-kit: pending deletion processing failed: %s', error instanceof Error ? error.message : error)
      }
    })()
  }, 'conversation-kit: finish deferred permanent deletions')
}
