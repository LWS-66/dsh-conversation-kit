import assert from 'node:assert/strict'
import test, { beforeEach, afterEach } from 'node:test'
import { JSDOM } from 'jsdom'

// A complete-enough Client context to run apply() and its real action closures
// against a mocked same-origin HTTP fetch. This covers the state transitions
// between dialogs, trash notices, toasts and the archive/release handshake.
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
let requests
let uiWorkspace
let ctx
let actions
let regs
let fetchCalls

function resetStores() {
  stores.deleteStore.set(null)
  stores.editStore.set(null)
  stores.toastStore.set(null)
  kit.dismissToast()
  stores.trashStore.set({ open: false, loading: false, loaded: true, error: null, busy: null, confirm: null, notice: null, items: [], totalBytes: 0, corrupt: 0 })
}

async function applyClient() {
  const slots = new Map()
  regs = slots
  fetchCalls = []
  uiWorkspace = {
    calls: [],
    async archiveSession(id) { this.calls.push(['archiveSession', id]) },
    async unarchiveSession(id) { this.calls.push(['unarchiveSession', id]) },
    async pinSession(id) { this.calls.push(['pinSession', id]) },
  }
  ctx = {
    effect(fn) { const dispose = fn(); return () => { if (typeof dispose === 'function') dispose() } },
    on() { return () => {} },
    get(name) { return name === 'uiWorkspace' ? uiWorkspace : undefined },
    locale: { bind: () => t, register: () => () => {} },
    sessions: {
      list: { getSnapshot: () => ({ ids: [], byId: {} }), subscribe: () => () => {} },
      async refresh() {},
    },
    uiConversation: {
      events: { register: () => () => {} },
      views: { entries: () => [], subscribe: () => () => {} },
    },
    slots: {
      inject(_name, callback) { return callback() },
      register(options) { slots.set(options.name, options); return () => {} },
    },
  }
  mod.apply(ctx)
  actions = slots.get('sidebar.footer.action').inject().actions
  await new Promise((resolve) => setTimeout(resolve, 0))
}

globalThis.fetch = async (url, init = {}) => {
  const path = String(url)
  const body = init.body ? JSON.parse(init.body) : {}
  fetchCalls.push({ path, body })
  const key = path.replace(/^api\/conversation-kit\//, '')
  const handler = routes[key]
  if (handler === undefined) throw new Error(`unexpected fetch ${path}`)
  let result = handler(body)
  if (result instanceof Error) {
    return new Response(JSON.stringify({ ok: false, error: { code: result.code ?? 'ERROR', message: result.message, committed: result.committed === true } }), { status: result.status ?? 500, headers: { 'content-type': 'application/json' } })
  }
  return new Response(JSON.stringify({ ok: true, ...result }), { status: 200, headers: { 'content-type': 'application/json' } })
}

beforeEach(async () => {
  resetStores()
  routes = {
    'trash.list': () => ({ items: [], totalBytes: 0, corrupt: 0 }),
    'trash.empty': () => ({ result: { removed: 0, failed: [] } }),
    'trash.purge': () => ({ result: { removed: true } }),
    'trash.restore': () => ({ result: { restored: true, warnings: [] } }),
    'session.trash': () => ({ result: { cacheCleared: true } }),
    'session.preview': () => ({ preview: { sessionId: 's', title: 'T', workspace: null, live: false, running: false, queued: false, archived: false, pinned: false, sizeBytes: 1 } }),
  }
  await applyClient()
})

afterEach(() => {
  kit.dismissToast()
})

test('page-load count fetch is quiet; opening the trash explicitly asks the Host to sweep expired entries', async () => {
  assert.equal(fetchCalls[0].path, 'api/conversation-kit/trash.list')
  assert.deepEqual(fetchCalls[0].body, {}, 'initial background fetch does not ask for retention sweep')
  await actions.openTrash()
  await new Promise((resolve) => setTimeout(resolve, 0))
  const listCalls = fetchCalls.filter((call) => call.path.endsWith('/trash.list'))
  assert.equal(listCalls.length >= 2, true)
  assert.deepEqual(listCalls.at(-1).body, { sweep: true }, 'explicit open asks for sweep')
  assert.equal(stores.trashStore.get().open, true)
  actions.closeTrash()
  assert.equal(stores.trashStore.get().open, false)
})

test('restore warnings and partial empty results become persistent notices and warning toasts, not success claims', async () => {
  routes['trash.restore'] = () => ({ result: { restored: true, warnings: ['Original project no longer exists; restored without a project.'] } })
  stores.trashStore.set({
    ...stores.trashStore.get(), open: true, items: [{ entryId: 'e1', corrupt: false, title: 'A' }], loaded: true,
  })
  await actions.restoreEntry('e1')
  assert.equal(stores.trashStore.get().notice.kind, 'restore-warnings')
  assert.deepEqual(stores.trashStore.get().notice.warnings, ['Original project no longer exists; restored without a project.'])
  assert.equal(stores.toastStore.get().key, 'toast.restoredPartial')
  assert.equal(stores.toastStore.get().tone, 'warning')
  assert.equal(stores.trashStore.get().busy, null)

  routes['trash.empty'] = () => ({ result: { removed: 2, failed: [{ entryId: 'entry-x', message: 'locked' }] } })
  stores.trashStore.set({ ...stores.trashStore.get(), confirm: { kind: 'empty' }, notice: null })
  await actions.confirmTrashAction()
  assert.equal(stores.trashStore.get().notice.kind, 'empty-partial')
  assert.equal(stores.trashStore.get().notice.removed, 2)
  assert.deepEqual(stores.trashStore.get().notice.failed, [{ entryId: 'entry-x', message: 'locked' }])
  assert.equal(stores.toastStore.get().key, 'toast.emptiedPartial')
  assert.equal(stores.toastStore.get().tone, 'warning')
  assert.equal(stores.trashStore.get().busy, null)
})

test('clean restore keeps its toast; clean empty and purge are silent and clear old notices', async () => {
  stores.trashStore.set({ ...stores.trashStore.get(), open: true, loaded: true, items: [{ entryId: 'e1', corrupt: false }], notice: { kind: 'move-cache-warning' } })
  await actions.restoreEntry('e1')
  assert.equal(stores.trashStore.get().notice, null)
  assert.equal(stores.toastStore.get().key, 'toast.restored')
  assert.equal(stores.toastStore.get().tone, 'success')

  kit.dismissToast()
  routes['trash.empty'] = () => ({ result: { removed: 3, failed: [] } })
  stores.trashStore.set({ ...stores.trashStore.get(), confirm: { kind: 'empty' } })
  await actions.confirmTrashAction()
  assert.equal(stores.trashStore.get().notice, null)
  assert.equal(stores.toastStore.get(), null, 'emptying successfully needs no success toast')

  stores.trashStore.set({ ...stores.trashStore.get(), confirm: { kind: 'purge', entryId: 'e1', title: 'A' } })
  await actions.confirmTrashAction()
  assert.equal(stores.toastStore.get(), null, 'purging successfully needs no success toast')
  assert.equal(stores.trashStore.get().busy, null)
})

test('moving a live current conversation archives and releases it first; a Host rejection rolls the temporary archive and pin back', async () => {
  const preview = { sessionId: 's1', title: 'T', workspace: null, live: true, running: false, queued: false, archived: false, pinned: true, sizeBytes: 10, blockCode: null }
  stores.deleteStore.set({ requestId: 1, sessionId: 's1', displayTitle: 'T', status: 'ready', preview, phase: 'confirm', busy: false, error: null })
  await actions.submitDelete()
  assert.deepEqual(uiWorkspace.calls, [['archiveSession', 's1']])
  const trashCall = fetchCalls.find((call) => call.path.endsWith('/session.trash'))
  assert.deepEqual(trashCall.body, { sessionId: 's1', permanent: false, prior: { archivedBefore: false, pinnedBefore: true } })
  assert.equal(stores.deleteStore.get(), null)
  assert.equal(stores.toastStore.get(), null, 'moving successfully needs no success toast')

  // Rejection path: rollback must unarchive and re-pin.
  kit.dismissToast()
  uiWorkspace.calls.length = 0
  stores.deleteStore.set({ requestId: 2, sessionId: 's1', displayTitle: 'T', status: 'ready', preview, phase: 'confirm', busy: false, error: null })
  routes['session.trash'] = () => Object.assign(new Error('still in use'), { code: 'SESSION_IN_USE', status: 409 })
  await actions.submitDelete()
  assert.deepEqual(uiWorkspace.calls, [['archiveSession', 's1'], ['unarchiveSession', 's1'], ['pinSession', 's1']])
  assert.equal(stores.deleteStore.get().busy, false)
  assert.equal(stores.deleteStore.get().error.code, 'SESSION_IN_USE')
  assert.equal(stores.toastStore.get(), null)
})

test('a cache-cleanup warning after a move is still surfaced as a warning toast', async () => {
  routes['session.trash'] = () => ({ result: { cacheCleared: false } })
  stores.deleteStore.set({
    requestId: 1, sessionId: 's1', displayTitle: 'T', status: 'ready', phase: 'confirm', busy: false, error: null,
    preview: { sessionId: 's1', title: 'T', workspace: null, live: false, running: false, queued: false, archived: false, pinned: false, sizeBytes: 10, blockCode: null },
  })
  await actions.submitDelete()
  assert.equal(stores.deleteStore.get(), null)
  assert.equal(stores.trashStore.get().notice.kind, 'move-cache-warning')
  assert.equal(stores.toastStore.get().key, 'toast.movedCacheWarning')
  assert.equal(stores.toastStore.get().tone, 'warning')
})

test('a successful permanent deletion closes the dialog without a success toast', async () => {
  stores.deleteStore.set({
    requestId: 1, sessionId: 's1', displayTitle: 'T', status: 'ready', phase: 'permanent', busy: false, error: null,
    preview: { sessionId: 's1', title: 'T', workspace: null, live: false, running: false, queued: false, archived: false, pinned: false, sizeBytes: 10, blockCode: null },
  })
  await actions.submitDelete()
  assert.equal(stores.deleteStore.get(), null)
  assert.equal(stores.toastStore.get(), null, 'permanent deletion needs no success toast')
  const trashCall = fetchCalls.find((call) => call.path.endsWith('/session.trash'))
  assert.equal(trashCall.body.permanent, true)
})

test('a deferred deletion reports pending, not success, and is shown in the trash list', async () => {
  routes['session.trash'] = () => ({ result: { pending: true, pendingReason: 'writer-lifecycle-unavailable' } })
  routes['trash.list'] = () => ({
    items: [], totalBytes: 0, corrupt: 0,
    pending: [{ sessionId: 's1', title: 'T', mode: 'trash', reason: 'writer-lifecycle-unavailable', queuedAt: new Date().toISOString(), queuedAtMs: Date.now(), sizeBytes: 0, workspace: null }],
  })
  stores.deleteStore.set({
    requestId: 1, sessionId: 's1', displayTitle: 'T', status: 'ready', phase: 'confirm', busy: false, error: null,
    preview: { sessionId: 's1', title: 'T', workspace: null, live: true, running: false, queued: false, archived: false, pinned: false, sizeBytes: 10, blockCode: null },
  })
  await actions.submitDelete()
  assert.equal(stores.deleteStore.get(), null)
  assert.equal(stores.toastStore.get().key, 'toast.deletionPending')
  assert.equal(stores.toastStore.get().tone, 'warning')
  await actions.openTrash()
  await new Promise((resolve) => setTimeout(resolve, 0))
  assert.equal(stores.trashStore.get().pending.length, 1)
  assert.equal(stores.trashStore.get().pending[0].title, 'T')
  assert.equal(stores.trashStore.get().items.length, 0)
})

test('a successful edit closes the editor without showing a success toast', async () => {
  routes['message.edit'] = () => ({ admitted: true })
  stores.editStore.set({
    requestId: 1, sessionId: 's1', messageId: 'm1', originalText: 'old',
    draft: 'changed', busy: false, error: null,
  })
  await actions.submitEdit()
  assert.equal(stores.editStore.get(), null, 'editor closes after the edit is accepted')
  assert.equal(stores.toastStore.get(), null, 'no “Message edited and resent” toast is shown')
  const editCall = fetchCalls.find((call) => call.path.endsWith('/message.edit'))
  assert.deepEqual(editCall.body, { sessionId: 's1', messageId: 'm1', text: 'changed' })
})
