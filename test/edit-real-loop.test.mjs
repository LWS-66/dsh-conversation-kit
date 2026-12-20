import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import { LlmAdapter, createUserMessage } from '@deepseek-ai/dsh-llm'
import { mountAgentLoopTestDependencies, mountAgentLoopTestHarness } from '@deepseek-ai/dsh-agent-loop-testkit'
import { validateSessionLog } from '@deepseek-ai/dsh-session-store'
import { apply } from '../index.js'

class ScriptedAdapter extends LlmAdapter {
  constructor(replies = []) { super(); this.replies = [...replies]; this.calls = [] }
  resolveModel(provider, model) { return Promise.resolve({ provider, id: model, name: model }) }
  async *stream(options) {
    this.calls.push(options)
    const reply = this.replies.shift() ?? `answer ${this.calls.length}`
    yield { type: 'block-start', index: 0, blockType: 'text' }
    yield { type: 'text-delta', index: 0, text: reply }
    yield { type: 'block-end', index: 0, block: { type: 'text', text: reply } }
    yield { type: 'usage', usage: { inputTokens: 1, outputTokens: reply.length } }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
}

class GatedAdapter extends LlmAdapter {
  constructor() {
    super()
    this.calls = 0
    this.holdAfter = 1
    this.release = Promise.withResolvers()
    this.startedHolding = Promise.withResolvers()
  }
  resolveModel(provider, model) { return Promise.resolve({ provider, id: model, name: model }) }
  async *stream(options) {
    this.calls += 1
    if (this.calls > this.holdAfter) {
      this.startedHolding.resolve()
      await this.release.promise
    }
    yield { type: 'block-start', index: 0, blockType: 'text' }
    yield { type: 'text-delta', index: 0, text: `answer ${this.calls}` }
    yield { type: 'block-end', index: 0, block: { type: 'text', text: `answer ${this.calls}` } }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
}

async function makeFixture({ replies, adapter } = {}) {
  const temp = await mkdtemp(join(tmpdir(), 'dsh-kit-edit-'))
  process.env.DSH_HOME = join(temp, 'home')
  const ctx = new Context()
  await mountAgentLoopTestDependencies(ctx)
  const model = adapter ?? new ScriptedAdapter(replies)
  ctx.llm.registerAdapter(['mock'], model)
  const harness = await mountAgentLoopTestHarness(ctx)
  const agent = await harness.create(brandString('session-edit-test'), { provider: 'mock', model: 'mock' })
  const routes = new Map()
  ctx.provide('connection', { fetch: { register(route) { routes.set(route.path, route) } } })
  ctx.provide('workspaceRegistry', { list() { return [] }, archivedSessionIds: [], pinnedSessionIds: [] })
  ctx.provide('sessionPersistence', { stat: async () => undefined, flush: async () => {} })
  apply(ctx, {})

  const post = async (path, body) => {
    const route = routes.get(`/api/conversation-kit/${path}`)
    assert.ok(route, `route ${path} registered`)
    const response = await route.fetch(new Request(`http://localhost/api/conversation-kit/${path}`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}),
    }))
    return { status: response.status, body: await response.json() }
  }
  const send = async (text) => {
    agent.followup(createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'user' } }))
    await agent.whenIdle()
  }
  return {
    ctx, agent, adapter: model, post, send,
    events: () => agent.session.snapshotEvents(),
    userMessages: (surfaceOnly = false) => {
      const events = surfaceOnly
        ? [...agent.session.surface.nodes].map((seq) => agent.session.eventAt(seq))
        : agent.session.snapshotEvents()
      return events.filter((event) => event.type === 'user/message')
    },
    async cleanup() {
      try { await ctx.fiber.dispose() } catch {}
      await rm(temp, { recursive: true, force: true })
      delete process.env.DSH_HOME
    },
  }
}

function textOfMessage(message) {
  return message.content.filter((block) => block.type === 'text').map((block) => block.text).join('')
}

function texts(derived) {
  return derived.map((message) => [message.role, textOfMessage(message)])
}

test('edits the last sent message in place and regenerates without forking', async () => {
  const f = await makeFixture({ replies: ['first answer', 'edited answer'] })
  try {
    await f.send('hello original')
    const original = f.userMessages()[0]
    const response = await f.post('message.edit', { sessionId: f.agent.id, messageId: original.data.id, text: 'hello edited' })
    assert.equal(response.status, 200)
    assert.equal(response.body.ok, true)
    assert.equal(response.body.sessionId, f.agent.id)
    assert.equal(response.body.admitted, true)
    assert.equal(response.body.turn, 2)
    await f.agent.whenIdle()

    const events = f.events()
    const replace = events.find((event) => event.type === 'system/message' && event.surfaceOp?.op === 'replace')
    assert.ok(replace, 'a surface replace marker was appended')
    assert.equal(replace.data.turn, 2)
    assert.equal(replace.data.step, 1)
    assert.deepEqual(replace.sourceEventSeqs, [original.seq, original.seq + 3], 'covers target user message and old assistant answer')
    assert.equal(replace.surfaceOp.startSeq, original.seq)
    assert.equal(replace.surfaceOp.endSeq, original.seq + 3)
    assert.match(replace.data.message.id, /^conversation-kit-edit:/)
    assert.deepEqual(replace.data.message.content, [])
    assert.equal(replace.data.message.source.kind, 'system-prompt')
    assert.equal(f.agent.id, 'session-edit-test')
    assert.equal(f.agent.session.header.id, 'session-edit-test')
    assert.equal(f.events().filter((event) => event.type === 'turn/start').length, 2)

    const users = f.userMessages(true)
    assert.equal(users.length, 1, 'only the edited user message remains on the current surface')
    assert.equal(textOfMessage(users[0].data), 'hello edited')
    assert.notEqual(users[0].data.id, original.data.id)
    assert.deepEqual(texts(f.agent.session.deriveMessages()), [
      ['system', 'You are an AI agent powered by DeepSeek Harness.'], ['user', 'hello edited'], ['assistant', 'edited answer'],
    ])
    assert.equal(f.adapter.calls.length, 2)
    assert.deepEqual(texts(f.adapter.calls[1].messages), [
      ['system', 'You are an AI agent powered by DeepSeek Harness.'], ['user', 'hello edited'],
    ])
    // Raw append-only audit trail still contains the original text.
    assert.ok(JSON.stringify(events).includes('hello original'))
    // The edited request begins a new model-message series after the surface replacement.
    const secondHeader = events.filter((event) => event.type === 'request/header').at(-1)
    assert.equal(secondHeader.data.reason, 'series')
    validateSessionLog(f.agent.session.header, events, f.agent.session.inheritedEventCount)
    assert.equal(f.agent.status, 'idle')
  } finally {
    await f.cleanup()
  }
})

test('edits an earlier turn: the removed tail never reaches the model again, and the session continues as turn 4', async () => {
  const f = await makeFixture({ replies: ['A1', 'A2', 'A3', 'A4', 'A5'] })
  try {
    await f.send('first prompt')
    await f.send('second prompt')
    await f.send('third prompt')
    const surfaceBefore = [...f.agent.session.surface.nodes]
    const originalUsers = f.userMessages()
    assert.equal(originalUsers.length, 3)
    const response = await f.post('message.edit', { sessionId: f.agent.id, messageId: originalUsers[0].data.id, text: 'first prompt EDITED' })
    assert.equal(response.status, 200)
    assert.equal(response.body.turn, 4)
    await f.agent.whenIdle()

    const events = f.events()
    const replace = events.find((event) => event.type === 'system/message' && event.surfaceOp?.op === 'replace')
    assert.equal(replace.surfaceOp.startSeq, originalUsers[0].seq)
    assert.deepEqual(replace.sourceEventSeqs, surfaceBefore.slice(surfaceBefore.indexOf(originalUsers[0].seq)), 'covers every shadowed surface node')
    assert.equal(replace.surfaceOp.endSeq, surfaceBefore.at(-1))
    assert.deepEqual(texts(f.agent.session.deriveMessages()), [
      ['system', 'You are an AI agent powered by DeepSeek Harness.'], ['user', 'first prompt EDITED'], ['assistant', 'A4'],
    ])
    assert.equal(f.adapter.calls.length, 4)
    assert.deepEqual(texts(f.adapter.calls[3].messages), [
      ['system', 'You are an AI agent powered by DeepSeek Harness.'], ['user', 'first prompt EDITED'],
    ])
    assert.ok(!JSON.stringify(f.adapter.calls[3].messages).includes('second prompt'))
    assert.ok(!JSON.stringify(f.adapter.calls[3].messages).includes('third prompt'))
    assert.equal(f.agent.id, 'session-edit-test')
    validateSessionLog(f.agent.session.header, events, f.agent.session.inheritedEventCount)

    // Continue normally: old tail stays hidden and a later turn still works.
    await f.send('fourth prompt after edit')
    assert.deepEqual(texts(f.agent.session.deriveMessages()), [
      ['system', 'You are an AI agent powered by DeepSeek Harness.'],
      ['user', 'first prompt EDITED'], ['assistant', 'A4'],
      ['user', 'fourth prompt after edit'], ['assistant', 'A5'],
    ])
    assert.equal(f.events().filter((event) => event.type === 'turn/start').at(-1).data.turn, 5)
    validateSessionLog(f.agent.session.header, f.events(), f.agent.session.inheritedEventCount)
  } finally {
    await f.cleanup()
  }
})

test('edits a middle turn and then edits again; cuts compose and keep the same id', async () => {
  const f = await makeFixture({ replies: ['A1', 'A2', 'A3', 'A4', 'A5'] })
  try {
    await f.send('turn one')
    await f.send('turn two')
    await f.send('turn three')
    const users = f.userMessages()
    const editMiddle = await f.post('message.edit', { sessionId: f.agent.id, messageId: users[1].data.id, text: 'turn two EDITED' })
    assert.equal(editMiddle.status, 200)
    await f.agent.whenIdle()
    assert.deepEqual(texts(f.agent.session.deriveMessages()), [
      ['system', 'You are an AI agent powered by DeepSeek Harness.'],
      ['user', 'turn one'], ['assistant', 'A1'],
      ['user', 'turn two EDITED'], ['assistant', 'A4'],
    ])
    const afterFirst = f.events()
    const firstMarker = afterFirst.find((event) => event.type === 'system/message' && event.surfaceOp?.op === 'replace')
    assert.equal(firstMarker.surfaceOp.startSeq, users[1].seq)
    // Edit the first message of the now-current conversation again.
    const currentUsers = f.userMessages(true)
    assert.equal(currentUsers.length, 2)
    const editAgain = await f.post('message.edit', { sessionId: f.agent.id, messageId: currentUsers[0].data.id, text: 'turn one EDITED' })
    assert.equal(editAgain.status, 200)
    await f.agent.whenIdle()
    assert.deepEqual(texts(f.agent.session.deriveMessages()), [
      ['system', 'You are an AI agent powered by DeepSeek Harness.'], ['user', 'turn one EDITED'], ['assistant', 'A5'],
    ])
    assert.equal(f.agent.id, 'session-edit-test')
    assert.equal(f.events().filter((event) => event.type === 'turn/start').at(-1).data.turn, 5)
    validateSessionLog(f.agent.session.header, f.events(), f.agent.session.inheritedEventCount)
  } finally {
    await f.cleanup()
  }
})

test('rejects empty text, unknown messages, non-text messages and malformed requests without writing events', async () => {
  const f = await makeFixture({ replies: ['A1', 'A2'] })
  try {
    await f.send('plain text')
    const user = f.userMessages()[0]
    const before = f.events().length

    const empty = await f.post('message.edit', { sessionId: f.agent.id, messageId: user.data.id, text: '   \n  ' })
    assert.equal(empty.status, 400)
    assert.equal(empty.body.error.code, 'INVALID_REQUEST')
    const missing = await f.post('message.edit', { sessionId: f.agent.id, messageId: 'not-a-real-id', text: 'x' })
    assert.equal(missing.status, 404)
    assert.equal(missing.body.error.code, 'MESSAGE_NOT_FOUND')
    const badSession = await f.post('message.edit', { sessionId: '../escape', messageId: user.data.id, text: 'x' })
    assert.equal(badSession.status, 400)
    assert.equal(badSession.body.error.code, 'INVALID_SESSION_ID')
    const badBody = await f.post('message.edit', { sessionId: f.agent.id, messageId: user.data.id, text: 42 })
    assert.equal(badBody.status, 400)
    assert.equal(badBody.body.error.code, 'INVALID_REQUEST')
    assert.equal(f.events().length, before, 'no session events were appended by any rejected request')
    assert.equal(f.agent.status, 'idle')

    // A message containing an image block must be refused as unsupported, still with zero events.
    const withImage = createUserMessage({
      content: [
        { type: 'text', text: 'look at this' },
        { type: 'image', attachment: { attachmentId: 'att-test', mediaType: 'image/png', bytes: 1, width: 1, height: 1 } },
      ],
      source: { kind: 'user' },
    })
    f.agent.followup(withImage)
    await f.agent.whenIdle()
    const withImageEvent = f.userMessages().at(-1)
    const beforeImageEdit = f.events().length
    const unsupported = await f.post('message.edit', { sessionId: f.agent.id, messageId: withImageEvent.data.id, text: 'edited text only' })
    assert.equal(unsupported.status, 400)
    assert.equal(unsupported.body.error.code, 'UNSUPPORTED_CONTENT')
    assert.equal(f.events().length, beforeImageEdit, 'unsupported message is left untouched')
    assert.equal(f.agent.session.deriveMessages().length, 5)
  } finally {
    await f.cleanup()
  }
})

test('refuses to edit while the conversation is generating, and preserves the running turn', async () => {
  const adapter = new GatedAdapter()
  const f = await makeFixture({ adapter })
  try {
    await f.send('first prompt')
    const user = f.userMessages()[0]
    f.agent.followup(createUserMessage({ content: [{ type: 'text', text: 'second prompt' }], source: { kind: 'user' } }))
    await adapter.startedHolding.promise
    assert.equal(f.agent.status, 'running')
    const before = f.events().length
    const refused = await f.post('message.edit', { sessionId: f.agent.id, messageId: user.data.id, text: 'too early' })
    assert.equal(refused.status, 409)
    assert.equal(refused.body.error.code, 'SESSION_BUSY')
    assert.equal(f.agent.status, 'running')
    assert.equal(f.events().length, before, 'busy rejection wrote no events')
    adapter.release.resolve()
    await f.agent.whenIdle()
    assert.equal(f.agent.status, 'idle')
    assert.equal(f.events().filter((event) => event.type === 'turn/start').length, 2)
    assert.ok(f.agent.session.deriveMessages().some((message) => textOfMessage(message) === 'second prompt'))
  } finally {
    try { adapter.release.resolve() } catch {}
    await f.cleanup()
  }
})

test('refuses editing while a Goal is active', async () => {
  const f = await makeFixture({ replies: ['A1'] })
  try {
    await f.send('hello')
    const user = f.userMessages()[0]
    f.ctx.provide('goals', { get() { return { phase: 'active', activation: 'armed' } } })
    const before = f.events().length
    const refused = await f.post('message.edit', { sessionId: f.agent.id, messageId: user.data.id, text: 'edited' })
    assert.equal(refused.status, 409)
    assert.equal(refused.body.error.code, 'GOAL_ACTIVE')
    assert.equal(f.events().length, before)
    assert.equal(f.agent.status, 'idle')
  } finally {
    await f.cleanup()
  }
})
