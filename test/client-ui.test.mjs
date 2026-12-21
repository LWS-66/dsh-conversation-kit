import assert from 'node:assert/strict'
import test, { beforeEach, afterEach, before, after } from 'node:test'
import { JSDOM } from 'jsdom'
import React, { act } from 'react'

const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost/' })
for (const key of ['window', 'document', 'HTMLElement', 'Element', 'Node', 'MutationObserver', 'KeyboardEvent', 'MouseEvent', 'Event', 'getComputedStyle']) {
  globalThis[key] = dom.window[key]
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true
// react-dom decides input-event support when its module initializes, so it
// must be imported only after the jsdom globals exist.
const { createRoot } = await import('react-dom/client')
const originalConsoleError = console.error
console.error = (...args) => {
  if (typeof args[0] === 'string' && args[0].includes('was not wrapped in act')) return
  originalConsoleError(...args)
}

let definition
globalThis.window.__ModuleLoader__ = { load(value) { definition = value } }
await import(`../client.js?ui=${Date.now()}`)
const kit = definition.factory((name) => {
  if (name === 'react') return React
  throw new Error(`unexpected require: ${name}`)
}).__conversationKitTest
const { components, stores, dictionaries } = kit

let container
let root

function t(key, vars = {}) {
  const value = dictionaries.ZH[key] ?? dictionaries.EN[key] ?? key
  return String(value).replace(/\{(\w+)\}/g, (_, name) => String(vars[name] ?? `{${name}}`))
}

function makeActions() {
  const calls = []
  const record = (name) => (...args) => {
    // Drop React synthetic events from action-call records.
    const plain = args.filter((arg) => !(arg !== null && typeof arg === 'object' && ('nativeEvent' in arg || 'currentTarget' in arg)))
    calls.push([name, ...plain])
  }
  return {
    calls,
    openDelete: record('openDelete'), closeDelete: record('closeDelete'), submitDelete: record('submitDelete'),
    openEdit: record('openEdit'), closeEdit: record('closeEdit'), setEditDraft: record('setEditDraft'), submitEdit: record('submitEdit'),
  }
}

async function render(element) {
  await act(async () => { root.render(element) })
}

function byText(text, selector = 'button') {
  return [...container.querySelectorAll(selector)].find((node) => node.textContent.trim() === text)
}

async function click(node) {
  assert.ok(node, `element exists for click: ${node?.textContent}`)
  await act(async () => { node.click() })
}

async function typeInto(textarea, value) {
  const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLTextAreaElement.prototype, 'value').set
  await act(async () => {
    setter.call(textarea, value)
    textarea.dispatchEvent(new dom.window.Event('input', { bubbles: true }))
  })
}

async function pressKey(node, key, options = {}) {
  await act(async () => {
    node.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options }))
  })
}

before(() => {
  container = document.getElementById('root')
  root = createRoot(container)
})

beforeEach(() => {
  stores.deleteStore.set(null)
  stores.editStore.set(null)
})

afterEach(async () => {
  await act(async () => { root.render(null) })
})

after(() => {
  act(() => { root.unmount() })
  dom.window.close()
})

const preview = {
  sessionId: 'session-a', title: 'Trip planning', workspace: { id: 'w1', title: 'Travel', path: '/tmp/travel', sessionIds: ['session-a'] },
  archived: false, pinned: true, pinnedIndex: 0, live: false, running: false, queued: false,
  materialized: true, sizeBytes: 2048, fileCount: 1, eventCount: 4, createdAt: 1, cwd: '/tmp/travel', origin: null,
}

function readyDialog(overrides = {}) {
  return {
    requestId: 1, sessionId: 'session-a', displayTitle: 'Trip planning', status: 'ready', preview,
    busy: false, error: null, noticeKey: null, ...overrides,
  }
}

test('v0.2 dictionaries and components no longer describe or expose a trash panel or toast', () => {
  assert.doesNotMatch(JSON.stringify(dictionaries), /回收站|Trash|trash panel/i)
  assert.equal(components.TrashPanel, undefined)
  assert.equal(components.TrashFooterAction, undefined)
  assert.deepEqual(Object.keys(components).sort(), ['DeleteDialog', 'DeleteMenuItem', 'EditUserAction', 'InlineEditor', 'KitOverlay'])
})

test('delete confirmation is only a plain question, one short line and Cancel / Delete', async () => {
  const actions = makeActions()
  stores.deleteStore.set(readyDialog())
  await render(React.createElement(components.DeleteDialog, { actions, t }))
  assert.equal(container.querySelector('.ck-dialog-title').textContent, '删除该对话？')
  assert.equal(container.querySelector('.ck-dialog-desc').textContent, '删除后无法恢复。')
  assert.deepEqual([...container.querySelectorAll('button')].map((node) => node.textContent), ['取消', '删除'])
  assert.equal(container.querySelector('.ck-meta-grid'), null)
  assert.equal(container.querySelector('.ck-note'), null)
  const text = container.textContent
  assert.match(text, /无法恢复/)
  assert.doesNotMatch(text, /回收站|占用空间|Trip planning|Travel|2 KiB/)
  const cancel = byText('取消')
  assert.equal(document.activeElement, cancel, 'safe Cancel action gets initial focus')
  await click(byText('删除'))
  assert.deepEqual(actions.calls.at(-1), ['submitDelete'])
  await click(cancel)
  assert.deepEqual(actions.calls.at(-1), ['closeDelete'])
})

test('delete dialog explains busy/queued/unsafe blocks with just one Close button', async () => {
  const actions = makeActions()
  stores.deleteStore.set(readyDialog({ preview: { ...preview, running: true } }))
  await render(React.createElement(components.DeleteDialog, { actions, t }))
  assert.equal(container.querySelector('.ck-dialog-title').textContent, '无法删除对话')
  assert.match(container.querySelector('.ck-dialog-desc').textContent, /仍在生成回复/)
  assert.deepEqual([...container.querySelectorAll('button')].map((node) => node.textContent), ['关闭'])
  await click(byText('关闭'))
  assert.deepEqual(actions.calls.at(-1), ['closeDelete'])

  stores.deleteStore.set(readyDialog({ preview: { ...preview, queued: true } }))
  await render(React.createElement(components.DeleteDialog, { actions, t }))
  assert.match(container.querySelector('.ck-dialog-desc').textContent, /排队/)
  stores.deleteStore.set(readyDialog({ preview: { ...preview, blockCode: 'UNSAFE_SESSION_PATH' } }))
  await render(React.createElement(components.DeleteDialog, { actions, t }))
  assert.match(container.querySelector('.ck-dialog-desc').textContent, /无法安全/)
})

test('loading keeps the overlay absent; deferred/cache notices stay in the same plain dialog', async () => {
  const actions = makeActions()
  stores.deleteStore.set({ requestId: 1, sessionId: 's', status: 'loading', preview: null, busy: false, error: null, noticeKey: null })
  await render(React.createElement(components.KitOverlay, { actions, t }))
  assert.equal(container.querySelector('.ck-dialog'), null)

  stores.deleteStore.set({ requestId: 1, sessionId: 's', status: 'done', preview, busy: false, error: null, noticeKey: 'delete.pendingNotice' })
  await render(React.createElement(components.KitOverlay, { actions, t }))
  assert.match(container.querySelector('.ck-dialog-desc').textContent, /下次启动 DSH 时完成删除/)
  assert.deepEqual([...container.querySelectorAll('button')].map((node) => node.textContent), ['关闭'])

  stores.deleteStore.set({ requestId: 1, sessionId: 's', status: 'done', preview, busy: false, error: null, noticeKey: 'delete.cacheNotice' })
  await render(React.createElement(components.KitOverlay, { actions, t }))
  assert.match(container.querySelector('.ck-dialog-desc').textContent, /投影缓存/)
})

test('a failed permanent delete keeps the confirmation open with a plain inline error', async () => {
  const actions = makeActions()
  stores.deleteStore.set(readyDialog({ error: { code: 'SESSION_IN_USE', message: 'writer' } }))
  await render(React.createElement(components.DeleteDialog, { actions, t }))
  assert.match(container.querySelector('.ck-dialog-error').textContent, /写入连接/)
  assert.equal(byText('删除').disabled, false, 'user can retry')
  assert.equal(byText('取消').disabled, false)
})

test('busy delete disables both buttons and labels the destructive action in progress', async () => {
  const actions = makeActions()
  stores.deleteStore.set(readyDialog({ busy: true }))
  await render(React.createElement(components.DeleteDialog, { actions, t }))
  assert.deepEqual([...container.querySelectorAll('button')].map((node) => node.textContent), ['取消', '正在删除…'])
  assert.equal([...container.querySelectorAll('button')].every((node) => node.disabled), true)
  await act(async () => { container.querySelector('.ck-dialog-root').dispatchEvent(new dom.window.MouseEvent('mousedown', { bubbles: true })) })
  assert.equal(actions.calls.length, 0, 'backdrop click is ignored while busy')
})

test('InlineEditor is an in-place textarea with only Cancel and Send — no modal, counter or hint copy', async () => {
  const actions = makeActions()
  const edit = { requestId: 3, sessionId: 'session-a', messageId: 'm1', originalText: 'old text', draft: 'old text', busy: false, error: null }
  await render(React.createElement(components.InlineEditor, { edit, actions, t }))
  const textarea = container.querySelector('textarea.ck-inline-input')
  assert.ok(textarea)
  assert.equal(textarea.value, 'old text')
  assert.equal(textarea.getAttribute('placeholder'), '输入消息')
  assert.equal(container.querySelector('[role="dialog"]'), null)
  assert.deepEqual([...container.querySelectorAll('button')].map((node) => node.textContent), ['取消', '发送'])
  assert.doesNotMatch(container.textContent, /200000|Enter|Shift|仅修改|字数|回滚/)
  assert.equal(byText('发送').disabled, false)
  assert.equal(document.activeElement, textarea, 'opening the inline editor takes focus without another click')

  await typeInto(textarea, 'new text')
  assert.deepEqual(actions.calls.at(-1), ['setEditDraft', 'new text'])
  await click(byText('取消'))
  assert.deepEqual(actions.calls.at(-1), ['closeEdit'])
})

test('InlineEditor keyboard: Enter sends, Shift+Enter does not, Escape cancels; blank is disabled', async () => {
  const actions = makeActions()
  const edit = { requestId: 3, sessionId: 's', messageId: 'm1', originalText: 'old', draft: 'new', busy: false, error: null }
  await render(React.createElement(components.InlineEditor, { edit, actions, t }))
  const textarea = container.querySelector('textarea')
  await pressKey(textarea, 'Enter')
  assert.deepEqual(actions.calls.at(-1), ['submitEdit'])
  const submitsAfterEnter = actions.calls.filter((call) => call[0] === 'submitEdit').length
  await pressKey(textarea, 'Enter', { shiftKey: true })
  assert.equal(actions.calls.filter((call) => call[0] === 'submitEdit').length, submitsAfterEnter, 'Shift+Enter adds no submit call')
  await pressKey(textarea, 'Escape')
  assert.deepEqual(actions.calls.at(-1), ['closeEdit'])

  const count = actions.calls.length
  await render(React.createElement(components.InlineEditor, { edit: { ...edit, draft: '   ' }, actions, t }))
  assert.equal(byText('发送').disabled, true)
  await pressKey(container.querySelector('textarea'), 'Enter')
  assert.equal(actions.calls.length, count, 'blank draft cannot submit from the keyboard')
})

test('InlineEditor busy, error and committed states stay plain and honest', async () => {
  const actions = makeActions()
  const edit = { requestId: 3, sessionId: 's', messageId: 'm1', originalText: 'old', draft: 'new', busy: false, error: null }
  await render(React.createElement(components.InlineEditor, { edit, actions, t }))
  await render(React.createElement(components.InlineEditor, { edit: { ...edit, busy: true }, actions, t }))
  assert.deepEqual([...container.querySelectorAll('button')].map((node) => node.textContent), ['取消', '发送中…'])
  assert.equal(container.querySelector('textarea').disabled, true)
  assert.equal([...container.querySelectorAll('button')].every((node) => node.disabled), true)

  await render(React.createElement(components.InlineEditor, { edit: { ...edit, error: { code: 'GOAL_ACTIVE', message: 'x' } }, actions, t }))
  assert.match(container.querySelector('.ck-inline-error').textContent, /活跃 Goal/)
  await render(React.createElement(components.InlineEditor, {
    edit: { ...edit, error: { code: 'EDITED_NOT_SENT', message: 'x', committed: true } }, actions, t,
  }))
  assert.match(container.querySelector('.ck-inline-error').textContent, /新消息未能发出/)
  assert.equal(container.querySelector('textarea').readOnly, true)
  assert.deepEqual([...container.querySelectorAll('button')].map((node) => node.textContent), ['关闭'])
})

test('sidebar menu item closes its menu and opens the plain delete dialog for that conversation', async () => {
  const actions = makeActions()
  let open = true
  let closedWith
  const useMenuOpenState = () => [open, (value) => { closedWith = value; open = value }]
  await render(React.createElement(components.DeleteMenuItem, { sessionId: 's9', displayTitle: 'Title', useMenuOpenState, actions, t }))
  const button = container.querySelector('[data-conversation-kit-action="delete-session"]')
  assert.equal(button.getAttribute('role'), 'menuitem')
  assert.equal(button.textContent, '删除对话')
  assert.equal(button.querySelector('svg'), null, 'menu item is plain text, no decorative icon')
  await click(button)
  assert.equal(closedWith, false)
  assert.deepEqual(actions.calls.at(-1), ['openDelete', 's9', 'Title'])
})

test('pencil action opens inline editing for the current text; blocked states never call openEdit', async () => {
  const actions = makeActions()
  const snapshot = {
    nodes: new Map([['n', { kind: 'user', visibility: 'visible', anchorSeq: 4, data: { messageId: 'm1', seq: 4, content: [{ type: 'text', text: 'hello' }] } }]]),
    timeline: {},
  }
  const props = {
    messageId: 'm1', sessionId: 's1', actions, t,
    useChat: (selector) => selector(snapshot),
    useSession: (selector) => selector({ running: false }),
    useProjection: () => null,
  }
  await render(React.createElement(components.EditUserAction, props))
  const button = container.querySelector('[data-conversation-kit-action="edit-message"]')
  assert.equal(button.getAttribute('aria-label'), '编辑')
  assert.ok(button.querySelector('svg'))
  await click(button)
  assert.deepEqual(actions.calls.at(-1), ['openEdit', { sessionId: 's1', messageId: 'm1', originalText: 'hello' }])

  await render(React.createElement(components.EditUserAction, { ...props, useSession: (selector) => selector({ running: true }) }))
  const busyButton = container.querySelector('[data-conversation-kit-action="edit-message"]')
  assert.equal(busyButton.getAttribute('aria-disabled'), 'true')
  const count = actions.calls.length
  await click(busyButton)
  assert.equal(actions.calls.length, count, 'blocked edit button does not open the editor')
})
