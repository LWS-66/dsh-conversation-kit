import assert from 'node:assert/strict'
import test, { beforeEach } from 'node:test'
import { JSDOM } from 'jsdom'

// A complete-enough Client context to run apply() and its real action closures
// against a mocked same-origin HTTP fetch. Covers the permanent-delete path,
// archive rollback, inline-edit state and the absence of background trash work.
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/' })
for (const key of ['window', 'document', 'HTMLElement', 'Element', 'Node', 'MutationObserver', 'KeyboardEvent', 'MouseEvent', 'Event', 'getComputedStyle']) {
  globalThis[key] = dom.window[key]
}
let definition
globalThis.window.__ModuleLoader__ = { load(value) { definition = value } }
await import(`../client.js?actions=${Date.now()}`)
const mod = definition.factory((name) => {
  if (name === 'react') return { createElement() {}, useCallback() {}, useEffect() {}, useId() {}, useLayoutEffect() {}, useMemo() {}, useRef() {}, useState() {}, useSyncExternalStore() {} }
  throw new Error(`unexpected require: ${name}`)
})
const kit = mod.__conversationKitTest
const { stores } = kit

function t(key, vars = {}) {
  return String(kit.dictionaries.ZH[key] ?? key).replace(/\{(\w+)\}/g, (_, n) => String(vars[n] ?? `{${n}}`))
}

let routes
let uiWorkspace
let ctx
let actions
let registrations
let fetchCalls
let refreshCount
let officialUserComponent
let nodeEntries

function resetStores() {
  stores.deleteStore.set(null)
  stores.editStore.set(null)
}

function applyClient() {
  registrations = new Map()
  fetchCalls = []
  refreshCount = 0
  officialUserComponent = function OfficialUserNode() { return null }
  nodeEntries = [{ options: { key: 'user' }, component: officialUserComponent }]
  uiWorkspace = {
    calls: [],
    async archiveSession(id) { this.calls.push(['archiveSession', id]) },
    async unarchiveSession(id) { this.calls.push(['unarchiveSession', id]) },
    async pinSession(id) { this.calls.push(['pinSession', id]) },
  }
  ctx = {
    effect(fn) { const dispose = fn(); return () => { if (typeof dispose === 'function') dispose() } },
    get(name) { return name === 'uiWorkspace' ? uiWorkspace : undefined },
    locale: { bind: () => t, register: () => () => {} },
    sessions: { async refresh() { refreshCount += 1 } },
    uiConversation: {
      events: { register: () => () => {} },
      views: { entries: () => [], subscribe: () => () => {} },
    },
    slots: {
      inject(_name, callback) { return callback() },
      register(options, component) { registrations.set(options.name, { options, component }); return () => {} },
      entries(key) { return key === 'conversation.chat.node' ? nodeEntries : [] },
      subscribe() { return () => {} },
      records: new Map(),
    },
  }
  mod.apply(ctx)
  actions = registrations.get('sidebar.workspaces.session.menu.item').options.inject().actions
}

globalThis.fetch = async (url, init = {}) => {
  const path = String(url)
  const body = init.body ? JSON.parse(init.body) : {}
  fetchCalls.push({ path, body })
  const key = path.replace(/^api\/conversation-kit\//, '')
  const handler = routes[key]
  if (handler === undefined) throw new Error(`unexpected fetch ${path}`)
  const result = await handler(body)
  if (result instanceof Error) {
    return new Response(JSON.stringify({ ok: false, error: { code: result.code ?? 'ERROR', message: result.message, committed: result.committed === true } }), { status: result.status ?? 500, headers: { 'content-type': 'application/json' } })
  }
  return new Response(JSON.stringify({ ok: true, ...result }), { status: 200, headers: { 'content-type': 'application/json' } })
}

const preview = { sessionId: 's1', title: 'T', workspace: null, live: false, running: false, queued: false, archived: false, pinned: false, sizeBytes: 10, blockCode: null }

beforeEach(() => {
  resetStores()
  routes = {
    'session.preview': () => ({ preview }),
    'session.delete': () => ({ result: { cacheCleared: true, permanent: true } }),
    'message.edit': () => ({ admitted: true }),
  }
  applyClient()
})

test('new UI registers only delete menu, pencil and the small overlay; page load makes no background trash request', () => {
  assert.deepEqual([...registrations.keys()].sort(), ['conversation.chat.user-actions', 'shell.overlay', 'sidebar.workspaces.session.menu.item'])
  assert.deepEqual([...registrations.values()].map((registration) => registration.options.id).sort(), ['conversation-kit.delete', 'conversation-kit.edit', 'conversation-kit.overlay'])
  assert.equal(registrations.has('sidebar.footer.action'), false, 'no persistent trash button in the sidebar footer')
  assert.equal(fetchCalls.length, 0, 'no count/list polling or other work on load')
  assert.notEqual(nodeEntries[0].component, officialUserComponent, 'official user node renderer is wrapped for in-place editing')
})

test('opening delete loads a preview first and only then shows the confirmation state', async () => {
  let release
  const gate = new Promise((resolve) => { release = resolve })
  routes['session.preview'] = async () => { await gate; return { preview } }
  actions.openDelete('s1', 'T')
  assert.equal(fetchCalls.length, 1)
  assert.equal(fetchCalls[0].path, 'api/conversation-kit/session.preview')
  assert.deepEqual(fetchCalls[0].body, { sessionId: 's1' })
  assert.equal(stores.deleteStore.get().status, 'loading')
  assert.equal(stores.deleteStore.get().preview, null)
  release()
  await new Promise((resolve) => setTimeout(resolve, 0))
  assert.equal(stores.deleteStore.get().status, 'ready')
  assert.equal(stores.deleteStore.get().preview.sessionId, 's1')
  actions.closeDelete()
  assert.equal(stores.deleteStore.get(), null)
})

test('preview failure surfaces as an error state; a busy preview can never start submitDelete', async () => {
  routes['session.preview'] = () => Object.assign(new Error('gone'), { code: 'SESSION_NOT_FOUND', status: 404 })
  actions.openDelete('s1', 'T')
  await new Promise((resolve) => setTimeout(resolve, 0))
  assert.equal(stores.deleteStore.get().status, 'error')
  assert.equal(stores.deleteStore.get().error.code, 'SESSION_NOT_FOUND')

  stores.deleteStore.set({ requestId: 9, sessionId: 's1', displayTitle: 'T', status: 'ready', preview: { ...preview, running: true }, busy: false, error: null })
  const callsBefore = fetchCalls.length
  await actions.submitDelete()
  assert.equal(fetchCalls.length, callsBefore, 'blocked conversation never reaches the delete endpoint')
  assert.equal(uiWorkspace.calls.length, 0)
})

test('permanent delete archives a live current conversation first, then calls the permanent-only endpoint', async () => {
  const live = { ...preview, live: true, pinned: true, workspace: { id: 'w1', title: 'Work' } }
  stores.deleteStore.set({ requestId: 1, sessionId: 's1', displayTitle: 'T', status: 'ready', preview: live, busy: false, error: null })
  await actions.submitDelete()
  assert.deepEqual(uiWorkspace.calls, [['archiveSession', 's1']])
  const deleteCall = fetchCalls.find((call) => call.path.endsWith('/session.delete'))
  assert.ok(deleteCall)
  assert.deepEqual(deleteCall.body, { sessionId: 's1', prior: { archivedBefore: false, pinnedBefore: true } })
  assert.equal('permanent' in deleteCall.body, false, 'the client cannot ask for the recoverable mode')
  assert.equal(fetchCalls.some((call) => call.path.includes('trash.')), false)
  assert.equal(stores.deleteStore.get(), null, 'clean deletion closes the dialog without a toast state')
  await new Promise((resolve) => setTimeout(resolve, 0))
  assert.equal(refreshCount, 1)
})

test('a Host rejection rolls the temporary archive and pin back and leaves a retryable inline error', async () => {
  const live = { ...preview, live: true, pinned: true }
  stores.deleteStore.set({ requestId: 2, sessionId: 's1', displayTitle: 'T', status: 'ready', preview: live, busy: false, error: null })
  routes['session.delete'] = () => Object.assign(new Error('still in use'), { code: 'SESSION_IN_USE', status: 409 })
  await actions.submitDelete()
  assert.deepEqual(uiWorkspace.calls, [['archiveSession', 's1'], ['unarchiveSession', 's1'], ['pinSession', 's1']])
  assert.equal(stores.deleteStore.get().busy, false)
  assert.equal(stores.deleteStore.get().error.code, 'SESSION_IN_USE')
  assert.equal(stores.deleteStore.get().status, 'ready')
  assert.equal(refreshCount, 0, 'failed deletion does not refresh the list')
})

test('deferred deletion and projection-cache warnings stay visible in the plain dialog until closed', async () => {
  stores.deleteStore.set({ requestId: 1, sessionId: 's1', displayTitle: 'T', status: 'ready', preview: livePreview(), busy: false, error: null })
  routes['session.delete'] = () => ({ result: { pending: true, pendingReason: 'writer-lifecycle-unavailable' } })
  await actions.submitDelete()
  assert.equal(stores.deleteStore.get().status, 'done')
  assert.equal(stores.deleteStore.get().noticeKey, 'delete.pendingNotice')
  await new Promise((resolve) => setTimeout(resolve, 0))
  assert.equal(refreshCount, 1)
  actions.closeDelete()
  assert.equal(stores.deleteStore.get(), null)

  stores.deleteStore.set({ requestId: 2, sessionId: 's1', displayTitle: 'T', status: 'ready', preview: livePreview(), busy: false, error: null })
  routes['session.delete'] = () => ({ result: { cacheCleared: false } })
  await actions.submitDelete()
  assert.equal(stores.deleteStore.get().status, 'done')
  assert.equal(stores.deleteStore.get().noticeKey, 'delete.cacheNotice')
  actions.closeDelete()
  assert.equal(stores.deleteStore.get(), null)
})

function livePreview() {
  return { ...preview, live: true }
}

test('inline edit uses one message.edit request and closes with no success toast state', async () => {
  actions.openEdit({ sessionId: 's1', messageId: 'm1', originalText: 'old' })
  assert.equal(stores.editStore.get().draft, 'old')
  actions.setEditDraft('changed')
  assert.equal(stores.editStore.get().draft, 'changed')
  await actions.submitEdit()
  assert.equal(stores.editStore.get(), null, 'editor closes after the edit is accepted')
  const editCall = fetchCalls.find((call) => call.path.endsWith('/message.edit'))
  assert.deepEqual(editCall.body, { sessionId: 's1', messageId: 'm1', text: 'changed' })
})

test('blank edits stay local; failed edits remain open with their draft and committed flag', async () => {
  actions.openEdit({ sessionId: 's1', messageId: 'm1', originalText: 'old' })
  actions.setEditDraft('   ')
  const before = fetchCalls.length
  await actions.submitEdit()
  assert.equal(fetchCalls.length, before)
  assert.equal(stores.editStore.get().error.code, 'INVALID_REQUEST')
  assert.equal(stores.editStore.get().busy, false)
  actions.closeEdit()
  assert.equal(stores.editStore.get(), null)

  actions.openEdit({ sessionId: 's1', messageId: 'm1', originalText: 'old' })
  actions.setEditDraft('changed')
  routes['message.edit'] = () => Object.assign(new Error('not sent'), { code: 'EDITED_NOT_SENT', committed: true, status: 500 })
  await actions.submitEdit()
  const state = stores.editStore.get()
  assert.equal(state.busy, false)
  assert.equal(state.draft, 'changed')
  assert.equal(state.error.code, 'EDITED_NOT_SENT')
  assert.equal(state.error.committed, true)
  actions.closeEdit()
  assert.equal(stores.editStore.get(), null)
})
