import assert from 'node:assert/strict'
import test from 'node:test'

/** Load the browser module without a browser: we only exercise DOM-free helpers. */
async function loadClientModule() {
  let definition
  globalThis.window = { __ModuleLoader__: { load(value) { definition = value } } }
  await import(`../client.js?test=${Date.now()}`)
  assert.ok(definition, 'client module registered')
  assert.equal(definition.id, 'dsh-conversation-kit')
  const reactStub = {}
  return definition.factory((name) => {
    if (name === 'react') return reactStub
    throw new Error(`unexpected require: ${name}`)
  })
}

const mod = await loadClientModule()
const kit = mod.__conversationKitTest

class FakeBuilder {
  constructor() { this.replaces = 0; this.applies = 0 }
  replace(input) { this.replaces += 1; this.nodes = input.nodes; return { nodes: input.nodes } }
  apply(input) { this.applies += 1; this.lastUpserts = input.upserts; return input }
  groupInput() { return [] }
  publish() {}
}

function markerNode(seq, target, marker) {
  return {
    key: `marker:${seq}`, kind: 'context', id: String(seq), target: 'chat', anchorSeq: marker,
    location: { kind: 'session' },
    data: {
      seq: marker, time: 1, content: [], source: { kind: 'system-prompt' },
      producer: { role: 'inject', label: 'conversation-kit' }, form: null,
      conversationKitEdit: { target, marker },
    },
    visibility: 'hidden',
  }
}

function chatNode(seq, turn, kind = 'user') {
  return {
    key: `n:${seq}`, kind, anchorSeq: seq,
    location: turn === undefined ? { kind: 'session' } : { kind: 'step', turn: { turn }, step: { step: 1 } },
    data: {}, visibility: 'visible',
  }
}

test('edit visibility hides the cut and restores grouping through the inner builder', () => {
  const inner = new FakeBuilder()
  const builder = new kit.EditVisibilityBuilder(inner)
  const nodes = [
    chatNode(4, 1), chatNode(5, 2), chatNode(8, 2, 'assistant-step'), chatNode(12, 3), chatNode(21, 4),
    chatNode(15, 2, 'turn-process'), chatNode(22, 4, 'turn-process'),
    markerNode(20, 5, 20),
  ]
  builder.replace({ nodes, timeline: { turnOrder: [1, 2, 3, 4] } })
  assert.equal(inner.replaces, 1)
  const byKey = new Map(inner.nodes.map((node) => [node.key, node]))
  assert.equal(byKey.get('n:4').visibility, 'visible')
  assert.equal(byKey.get('n:5').visibility, 'hidden')
  assert.equal(byKey.get('n:8').visibility, 'hidden')
  assert.equal(byKey.get('n:12').visibility, 'hidden')
  assert.equal(byKey.get('n:15').visibility, 'hidden', 'turn-process for all-hidden turn is hidden')
  assert.equal(byKey.get('n:21').visibility, 'visible')
  assert.equal(byKey.get('n:22').visibility, 'visible')
  assert.equal(byKey.get('marker:20').visibility, 'hidden')
  assert.equal(byKey.get('n:5').kind, 'user', 'node kind is preserved')
})

test('edit visibility supports several cuts and incremental marker arrival', () => {
  const inner = new FakeBuilder()
  const builder = new kit.EditVisibilityBuilder(inner)
  builder.replace({ nodes: [chatNode(4, 1), chatNode(5, 2), chatNode(9, 2), chatNode(12, 3), chatNode(21, 4)], timeline: {} })
  assert.equal(inner.replaces, 1)
  builder.apply({ upserts: [markerNode(20, 5, 20)], timeline: {} })
  assert.equal(inner.replaces, 2, 'first marker changes the cut signature and triggers full replace')
  let byKey = new Map(inner.nodes.map((node) => [node.key, node]))
  assert.equal(byKey.get('n:5').visibility, 'hidden')
  assert.equal(byKey.get('n:12').visibility, 'hidden')
  assert.equal(byKey.get('n:21').visibility, 'visible')

  // A later edit whose target is 4 expands the hidden range.
  builder.apply({ upserts: [markerNode(30, 4, 30)], timeline: {} })
  assert.equal(inner.replaces, 3)
  byKey = new Map(inner.nodes.map((node) => [node.key, node]))
  assert.equal(byKey.get('n:4').visibility, 'hidden')
  assert.equal(byKey.get('n:21').visibility, 'hidden')

  // A non-marker update keeps the incremental path and preserves visibility.
  builder.apply({ upserts: [{ ...chatNode(21, 4), data: { updated: true } }], timeline: {} })
  assert.equal(inner.applies, 1)
  const updated = inner.lastUpserts?.find((node) => node.key === 'n:21')
  assert.equal(updated?.visibility, 'hidden')
})

test('marker definition matches only our edit markers and publishes a hidden cut node', () => {
  const def = kit.createEditMarkerDefinition()
  const event = {
    type: 'system/message', seq: 20, time: 123, surfaceOp: { op: 'replace', startSeq: 5, endSeq: 12 }, sourceEventSeqs: [5, 9, 12],
    data: { turn: 4, step: 1, message: { id: 'conversation-kit-edit:abc', role: 'system', source: { kind: 'system-prompt' }, content: [] } },
  }
  assert.deepEqual(def.match['system/message'](event), { id: '20', role: 'start' })
  assert.equal(def.match['system/message']({ ...event, data: { ...event.data, message: { ...event.data.message, id: 'other' } } }), null)
  assert.equal(def.match['system/message']({ ...event, surfaceOp: 'append' }), null)
  const state = def.start({}, { event })
  assert.deepEqual(state, { target: 5, marker: 20 })
  const node = def.buildViewNode({ state, start: { event } })
  assert.equal(node.visibility, 'hidden')
  assert.equal(node.anchorSeq, 20)
  assert.deepEqual(node.data.conversationKitEdit, { target: 5, marker: 20 })
  assert.equal(node.location.kind, 'session')
})

test('target lookup returns only text-only visible user messages', () => {
  const snapshot = {
    nodes: new Map([
      ['a', { kind: 'user', visibility: 'visible', data: { messageId: 'm1', seq: 5, content: [{ type: 'text', text: 'hello' }] } }],
      ['b', { kind: 'user', visibility: 'hidden', data: { messageId: 'm2', seq: 6, content: [{ type: 'text', text: 'hidden' }] } }],
      ['c', { kind: 'user', visibility: 'visible', data: { messageId: 'm3', seq: 7, content: [{ type: 'image', attachment: {} }] } }],
      ['d', { kind: 'user', visibility: 'visible', data: { messageId: 'm4', seq: 8, content: [{ type: 'text', text: 'a' }, { type: 'text', text: 'b' }] } }],
    ]),
  }
  assert.equal(kit.targetByMessageId(snapshot, 'm1').text, 'hello')
  assert.equal(kit.targetByMessageId(snapshot, 'm1').supported, true)
  assert.equal(kit.targetByMessageId(snapshot, 'm2'), undefined)
  assert.equal(kit.targetByMessageId(snapshot, 'm3').supported, false)
  assert.equal(kit.targetByMessageId(snapshot, 'm4').text, 'ab')
  assert.equal(kit.targetByMessageId(snapshot, 'missing'), undefined)
})
