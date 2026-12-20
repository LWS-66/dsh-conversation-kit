/**
 * In-place edit-and-resend for an ordinary user message.
 *
 * DSH's session log is append-only. The edit is therefore applied inside the
 * next model step, after the host loop has opened `step/start` and before it
 * admits the edited user message: an empty `system/message` surface replace
 * shadows the target message and every later current-surface node, then the
 * loop admits the edited text as the newest user message. The session id,
 * title, workspace position and turn numbering stay owned by DSH.
 *
 * This module never opens a turn and never writes session files directly.
 */
import { randomUUID } from 'node:crypto'
import { KitError } from './errors.js'
import { EDIT_MARKER_PREFIX } from './paths.js'

const MAX_EDIT_CHARS = 200_000
const EDIT_START_TIMEOUT_MS = 20_000
const EDIT_REQUEST_TIMEOUT_MS = 60_000

/** Convert a turn-end reason from DSH to a short canonical explanation. */
function turnEndText(reason) {
  if (!reason || typeof reason !== 'object') return 'the turn ended before the message was admitted'
  if (reason.kind === 'error') return reason.error?.message ?? 'the model request failed'
  if (reason.kind === 'aborted') return 'the turn was stopped'
  if (reason.kind === 'blocked') return 'the step was blocked'
  if (reason.kind === 'max-tokens') return 'the model hit its output limit before admitting the message'
  return `turn ended with ${String(reason.kind)}`
}

/**
 * Inspect the current surface/log for a message suitable for in-place editing.
 * Pure read: throws KitError before any mutation is possible.
 */
export function inspectEditTarget(agent, messageId) {
  const session = agent.session
  const nodes = [...session.surface.nodes]
  let targetIndex = -1
  let targetEvent
  for (let index = 0; index < nodes.length; index += 1) {
    // eventAt is the only synchronous read of a committed seq on the live Session.
    const event = session.eventAt(nodes[index])
    if (event?.type === 'user/message' && event.data.id === messageId) {
      targetIndex = index
      targetEvent = event
      break
    }
  }
  if (targetEvent === undefined || targetIndex < 0) {
    throw new KitError('MESSAGE_NOT_FOUND', 'This message is no longer part of the active conversation. It may already have been replaced or compacted.', 404)
  }
  if (targetEvent.data.source?.kind !== 'user') {
    throw new KitError('MESSAGE_NOT_EDITABLE', 'Only a message you sent can be edited.', 400)
  }
  if (targetEvent.surfaceOp !== 'append') {
    throw new KitError('MESSAGE_NOT_EDITABLE', 'This message is a replacement record, not an ordinary user message.', 400)
  }
  const blocks = targetEvent.data.content
  if (!Array.isArray(blocks) || blocks.length === 0) {
    throw new KitError('UNSUPPORTED_CONTENT', 'This message has no editable text.', 400)
  }
  if (blocks.some((block) => block?.type !== 'text' || typeof block.text !== 'string')) {
    throw new KitError('UNSUPPORTED_CONTENT', 'This first version can only edit messages made of text. Images and files stay untouched.', 400)
  }
  const oldText = blocks.map((block) => block.text).join('')
  if (oldText.trim().length === 0) {
    throw new KitError('UNSUPPORTED_CONTENT', 'This message has no editable text.', 400)
  }

  const events = session.snapshotEvents()
  let currentTurn
  let targetTurn
  let targetTurnStartSeq = -1
  let openTurn
  const closedTurns = new Set()
  for (const event of events) {
    if (event.type === 'turn/start') {
      currentTurn = event.data.turn
      openTurn = event.data.turn
      if (event.seq < targetEvent.seq) targetTurnStartSeq = event.seq
    }
    if (event.seq === targetEvent.seq) targetTurn = currentTurn
    if (event.type === 'turn/end') {
      closedTurns.add(event.data.turn)
      if (openTurn === event.data.turn) openTurn = undefined
    }
  }
  if (targetTurn === undefined) {
    throw new KitError('MESSAGE_NOT_EDITABLE', 'This message is not owned by a completed turn.', 400)
  }
  if (!closedTurns.has(targetTurn) || targetTurnStartSeq < 0) {
    throw new KitError('SESSION_BUSY', 'This message belongs to a turn that has not finished yet.', 409)
  }
  // A steering message is also user-sourced, but it is admitted after earlier
  // model/tool output in the same turn. Replacing it would delete the work
  // before it inside an already-running turn, so only the opening prompt is
  // eligible for this first version.
  for (const event of events) {
    if (event.seq <= targetTurnStartSeq) continue
    if (event.seq >= targetEvent.seq) break
    if ((event.type === 'user/message' || event.type === 'assistant/message' || event.type === 'tool/result')
      && event.surfaceOp === 'append') {
      throw new KitError('MESSAGE_NOT_EDITABLE', 'Only the message that opened a completed turn can be edited; mid-turn steering messages are not supported.', 400)
    }
  }
  const shadowed = nodes.slice(targetIndex)
  return {
    session,
    targetEvent,
    targetSeq: targetEvent.seq,
    targetIndex,
    targetTurn,
    oldText,
    shadowed,
    endSeq: shadowed[shadowed.length - 1],
    openTurn,
  }
}

/**
 * @param {{ctx: any, logger?: any}} deps
 */
export function createEditManager({ ctx, logger }) {
  /** @type {Map<any, any>} */
  const byAgent = new Map()
  /** @type {Map<string, any>} */
  const bySession = new Map()
  /** @type {Map<string, any>} */
  const byMessage = new Map()
  const disposed = new WeakSet()

  function warn(message, error) {
    logger?.warn?.(`conversation-kit: ${message}: ${error instanceof Error ? error.message : String(error)}`)
  }

  function clearTimer(op) {
    if (op.timer !== undefined) {
      clearTimeout(op.timer)
      op.timer = undefined
    }
  }

  function cleanup(op) {
    clearTimer(op)
    if (byAgent.get(op.agent) === op) byAgent.delete(op.agent)
    if (bySession.get(op.sessionId) === op) bySession.delete(op.sessionId)
    if (byMessage.get(op.messageId) === op) byMessage.delete(op.messageId)
  }

  function settle(op, result) {
    if (op.done) return
    op.done = true
    cleanup(op)
    op.resolve(result)
  }

  function succeed(op, extra = {}) {
    settle(op, {
      ok: true,
      sessionId: op.sessionId,
      targetSeq: op.targetSeq,
      markerSeq: op.markerSeq,
      turn: op.turn,
      newMessageId: op.messageId,
      editedText: op.text,
      ...extra,
    })
  }

  function fail(op, code, message, committed = op.stage === 'committed') {
    settle(op, { ok: false, error: { code, message, committed } })
  }

  function arm(op, ms, onTimeout) {
    clearTimer(op)
    op.timer = setTimeout(() => {
      op.timer = undefined
      if (!op.done) onTimeout()
    }, ms)
    op.timer.unref?.()
  }

  function onQueuedTimeout(op) {
    try { op.agent.inbox.remove(op.messageId) } catch (error) { warn('could not remove timed-out edit message', error) }
    fail(op, 'EDIT_TIMEOUT', 'The edit could not start in time. Nothing was changed; your message was not sent.', false)
  }

  function onAdmittedTimeout(op) {
    const committed = op.stage === 'committed'
    try {
      op.agent.cancel({ kind: 'hook', reason: 'conversation-kit/edit-timeout' }, { keepInbox: false })
    } catch (error) {
      warn('could not cancel timed-out edit turn', error)
    }
    if (committed) {
      fail(op, 'EDITED_NOT_SENT', 'The earlier conversation was hidden, but the edited message could not be sent in time. Your new text was kept in the conversation.', true)
      try {
        op.session.append('user/message', op.newMessage, { surfaceOp: 'append' })
      } catch (error) {
        warn('could not preserve edited message after a committed timeout', error)
      }
      return
    }
    fail(op, 'EDIT_TIMEOUT', 'The edit could not be prepared in time. The conversation was left unchanged.', false)
  }

  /** Pre-step: observe which claimed batch will become the model step. */
  ctx.on('agent/pre-step', async (payload, next) => {
    const op = byAgent.get(payload.agent)
    if (op === undefined || op.stage !== 'queued') return next()
    let decision
    try {
      decision = await next()
    } catch (error) {
      if (byAgent.get(payload.agent) === op && op.stage === 'queued') {
        try { op.agent.inbox.remove(op.messageId) } catch {}
        fail(op, 'EDIT_FAILED', `The step could not be prepared: ${error instanceof Error ? error.message : String(error)}. Nothing was changed.`, false)
      }
      throw error
    }
    if (byAgent.get(payload.agent) !== op || op.stage !== 'queued') return decision
    const claimedMine = payload.messages.find((message) => message.id === op.messageId)
    if (claimedMine === undefined) return decision
    const admittedMine = decision.kind === 'enter'
      ? decision.messages.find((message) => message.id === op.messageId)
      : undefined
    if (admittedMine === undefined) {
      fail(op, 'EDIT_FAILED', 'Another pre-step handler removed the edited message from the step. Nothing was changed.', false)
      return decision
    }
    const rival = decision.messages.find((message) => message !== admittedMine && message.source?.kind !== 'runtime-context')
    if (rival !== undefined) {
      fail(op, 'EDIT_CONFLICT', 'Another message entered this turn at the same time, so the edit was not applied. Please try again.', false)
      return { ...decision, messages: decision.messages.filter((message) => message !== admittedMine) }
    }
    op.stage = 'admitted'
    op.turn = payload.turn
    op.step = payload.step
    arm(op, EDIT_REQUEST_TIMEOUT_MS, () => onAdmittedTimeout(op))
    return decision
  })

  /** Request: the step is open; the new user message is not yet committed. */
  ctx.on('agent/request', async (payload, next) => {
    const op = byAgent.get(payload.agent)
    if (op === undefined || op.stage !== 'admitted' || op.turn !== payload.turn || op.step !== payload.step) return next()
    let config
    try {
      config = await next()
    } catch (error) {
      fail(op, 'EDIT_REQUEST_FAILED', `The request could not be prepared: ${error instanceof Error ? error.message : String(error)}. The conversation was left unchanged.`, false)
      throw error
    }
    if (byAgent.get(payload.agent) !== op || op.done || op.stage !== 'admitted') return config

    let target
    try {
      if (payload.agent.status !== 'running') throw new Error('agent is not running')
      target = inspectEditTarget(payload.agent, op.originalMessageId)
      if (target.targetSeq !== op.targetSeq || target.targetTurn !== op.targetTurn) {
        throw new KitError('EDIT_STALE', 'The conversation changed while the edit was being prepared.', 409)
      }
      const expected = op.shadowed
      if (target.shadowed.length !== expected.length || target.shadowed[0] !== expected[0]) {
        throw new KitError('EDIT_STALE', 'The conversation changed while the edit was being prepared.', 409)
      }
    } catch (error) {
      const code = error instanceof KitError ? error.code : 'EDIT_STALE'
      const message = error instanceof Error ? error.message : String(error)
      fail(op, code, `${message} Nothing was changed.`, false)
      payload.agent.cancel({ kind: 'hook', reason: 'conversation-kit/edit-aborted' }, { keepInbox: false })
      return config
    }

    let markerSeq
    try {
      const shadowed = target.shadowed
      markerSeq = op.session.append('system/message', {
        turn: payload.turn,
        step: payload.step,
        message: {
          id: `${EDIT_MARKER_PREFIX}${randomUUID()}`,
          role: 'system',
          source: { kind: 'system-prompt' },
          content: [],
        },
      }, {
        surfaceOp: { op: 'replace', startSeq: shadowed[0], endSeq: shadowed[shadowed.length - 1] },
        sourceEventSeqs: shadowed,
      }).seq
    } catch (error) {
      fail(op, 'EDIT_FAILED', `The conversation surface could not be rewritten: ${error instanceof Error ? error.message : String(error)}. Nothing was changed.`, false)
      payload.agent.cancel({ kind: 'hook', reason: 'conversation-kit/edit-aborted' }, { keepInbox: false })
      throw error
    }
    op.stage = 'committed'
    op.markerSeq = markerSeq
    // The marker is committed now. Re-arm with a much shorter post-commit
    // guard that reports the partial outcome truthfully instead of claiming
    // "nothing was changed"; turn/end or the user/message event settles first
    // in normal operation.
    arm(op, 15_000, () => onAdmittedTimeout(op))
    return config
  })

  /** Observe admission of the edited user message and the end of our turn. */
  ctx.on('session/event', (session, event) => {
    const op = bySession.get(session.id)
    if (op === undefined) return
    if (event.type === 'user/message' && event.data?.id === op.messageId) {
      if (op.stage === 'committed' && event.data.source?.kind === 'user') {
        succeed(op, { admitted: true })
      }
      return
    }
    if (event.type !== 'turn/end' || event.data?.turn !== op.turn) return
    if (op.stage === 'admitted') {
      fail(op, 'EDIT_ABORTED', `The edit turn ended before the message could be admitted (${turnEndText(event.data.reason)}). The conversation was left unchanged.`, false)
      return
    }
    if (op.stage !== 'committed' || op.done) return
    // The replacement is committed but the loop ended before it admitted the edited message.
    // Preserve the user's new text after the closed turn and report the partial outcome honestly.
    const reason = turnEndText(event.data.reason)
    const newMessage = op.newMessage
    fail(op, 'EDITED_NOT_SENT', `The earlier conversation was hidden, but the edited message could not be sent (${reason}). Your new text was kept in the conversation.`, true)
    queueMicrotask(() => {
      try {
        session.append('user/message', newMessage, { surfaceOp: 'append' })
      } catch (error) {
        warn('could not preserve edited message after a failed request', error)
      }
    })
  })

  ctx.on('agent/disposed', ({ agent }) => {
    disposed.add(agent)
    const op = byAgent.get(agent)
    if (op === undefined || op.done) return
    fail(op, 'EDIT_SESSION_CLOSED', 'The conversation closed before the edit finished.', op.stage === 'committed')
  })

  /** Validate and start one edit; resolves with the operation result. */
  async function edit(sessionId, messageId, text) {
    if (typeof sessionId !== 'string' || typeof messageId !== 'string' || typeof text !== 'string') {
      throw new KitError('INVALID_REQUEST', 'sessionId, messageId and text are required strings.', 400)
    }
    if (text.trim().length === 0) throw new KitError('INVALID_REQUEST', 'The edited message cannot be empty.', 400)
    if (text.length > MAX_EDIT_CHARS) throw new KitError('INVALID_REQUEST', `The edited message is longer than ${String(MAX_EDIT_CHARS)} characters.`, 400)
    const agent = ctx.agents.get(sessionId)
    if (agent === undefined) {
      throw new KitError('SESSION_NOT_LIVE', 'Open this conversation in the app before editing a message.', 409)
    }
    if (disposed.has(agent)) throw new KitError('SESSION_NOT_LIVE', 'This conversation is closing. Try again once it has reopened.', 409)
    if (byAgent.has(agent) || bySession.has(sessionId)) {
      throw new KitError('EDIT_IN_PROGRESS', 'An edit is already being applied to this conversation. Wait for it to finish.', 409)
    }
    if (agent.status !== 'idle') {
      throw new KitError('SESSION_BUSY', 'Wait until this conversation finishes generating, then try again.', 409)
    }
    if (agent.inbox.nextTurn.length > 0 || agent.inbox.nextStep.length > 0) {
      throw new KitError('SESSION_BUSY', 'This conversation still has queued messages. Wait for them to finish or clear the queue first.', 409)
    }
    const goal = ctx.get('goals')?.get?.(agent)
    if (goal !== undefined && goal !== null && goal.phase === 'active') {
      throw new KitError('GOAL_ACTIVE', 'An active Goal is attached to this conversation. Pause or clear it before editing.', 409)
    }
    const target = inspectEditTarget(agent, messageId)
    if (target.openTurn !== undefined) {
      throw new KitError('SESSION_BUSY', 'This conversation is still working. Wait until it is idle, then try again.', 409)
    }
    if (target.oldText === text) {
      // Re-sending identical text is a legitimate retry, so it stays allowed.
    }

    const newMessage = {
      id: randomUUID(),
      role: 'user',
      content: [{ type: 'text', text }],
      source: { kind: 'user' },
    }
    let resolveOperation
    const promise = new Promise((resolve) => { resolveOperation = resolve })
    const op = {
      agent,
      sessionId,
      session: agent.session,
      originalMessageId: messageId,
      messageId: newMessage.id,
      newMessage,
      text,
      targetSeq: target.targetSeq,
      targetTurn: target.targetTurn,
      shadowed: [...target.shadowed],
      stage: 'queued',
      turn: undefined,
      step: undefined,
      markerSeq: undefined,
      timer: undefined,
      done: false,
      resolve: resolveOperation,
      promise,
    }
    byAgent.set(agent, op)
    bySession.set(sessionId, op)
    byMessage.set(newMessage.id, op)
    arm(op, EDIT_START_TIMEOUT_MS, () => onQueuedTimeout(op))
    try {
      agent.followup(newMessage)
    } catch (error) {
      clearTimer(op)
      cleanup(op)
      op.done = true
      throw new KitError('EDIT_FAILED', `The edited message could not be queued: ${error instanceof Error ? error.message : String(error)}. Nothing was changed.`, 409)
    }
    return promise
  }

  /** Count of operations currently owned (for diagnostics/tests). */
  function activeCount() {
    return byAgent.size
  }

  return { edit, activeCount, inspectEditTarget }
}
