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
// Several tests seed external stores between renders to stage a UI state.
// Those deliberate, test-only out-of-act updates are not product warnings.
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

const initialTrash = () => ({ open: false, loading: false, loaded: true, error: null, busy: null, confirm: null, notice: null, items: [], pending: [], totalBytes: 0, corrupt: 0 })
let container
let root

function t(key, vars = {}) {
  const value = dictionaries.ZH[key] ?? dictionaries.EN[key] ?? key
  return String(value).replace(/\{(\w+)\}/g, (_, name) => String(vars[name] ?? `{${name}}`))
}

function makeActions() {
  const calls = []
  // Direct onClick handlers receive a React SyntheticEvent; production
  // actions ignore it, so the test spy drops it to keep call records small.
  const record = (name) => (...args) => {
    const plain = args.filter((arg) => !(arg !== null && typeof arg === 'object' && ('nativeEvent' in arg || 'currentTarget' in arg)))
    calls.push([name, ...plain])
  }
  return {
    calls,
    openDelete: record('openDelete'), closeDelete: record('closeDelete'), retryDeletePreview: record('retryDeletePreview'), setDeletePhase: record('setDeletePhase'), submitDelete: record('submitDelete'),
    openEdit: record('openEdit'), closeEdit: record('closeEdit'), setEditDraft: record('setEditDraft'), submitEdit: record('submitEdit'),
    openTrash: record('openTrash'), closeTrash: record('closeTrash'), retryTrash: record('retryTrash'), requestPurge: record('requestPurge'),
    requestEmptyTrash: record('requestEmptyTrash'), closeTrashConfirm: record('closeTrashConfirm'), restoreEntry: record('restoreEntry'), confirmTrashAction: record('confirmTrashAction'),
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

before(() => {
  container = document.getElementById('root')
  root = createRoot(container)
})

beforeEach(() => {
  stores.trashStore.set(initialTrash())
  stores.deleteStore.set(null)
  stores.editStore.set(null)
  stores.toastStore.set(null)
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

test('delete confirmation renders conversation details and routes primary/permanent actions', async () => {
  const actions = makeActions()
  stores.deleteStore.set({ requestId: 1, sessionId: 'session-a', displayTitle: 'Trip planning', status: 'ready', preview, phase: 'confirm', busy: false, error: null })
  await render(React.createElement(components.DeleteDialog, { actions, t }))
  const title = container.querySelector('.ck-modal-title')
  assert.equal(title.textContent, '移到回收站？')
  const text = container.textContent
  assert.match(text, /Trip planning/)
  assert.match(text, /Travel/)
  assert.match(text, /2 KiB/)
  assert.match(text, /空闲/)
  const move = byText('移到回收站')
  assert.equal(move.disabled, false)
  assert.equal(document.activeElement, move, 'recoverable primary action gets initial focus')
  await click(move)
  assert.deepEqual(actions.calls.at(-1), ['submitDelete'])
  await click(byText('永久删除…'))
  assert.deepEqual(actions.calls.at(-1), ['setDeletePhase', 'permanent'])

  stores.deleteStore.set({ ...stores.deleteStore.get(), phase: 'permanent' })
  await render(React.createElement(components.DeleteDialog, { actions, t }))
  assert.equal(container.querySelector('.ck-modal-title').textContent, '永久删除这条会话？')
  assert.match(container.textContent, /不可撤销/)
  assert.match(container.textContent, /不会等同于安全擦除|不等同于安全擦除/)
  assert.equal(document.activeElement, byText('返回'), 'irreversible confirm does not steal initial focus')
  const confirm = byText('永久删除')
  assert.ok(confirm)
  await click(confirm)
  assert.deepEqual(actions.calls.at(-1), ['submitDelete'])
})

test('delete dialog blocks running/queued sessions and localizes busy errors', async () => {
  const actions = makeActions()
  stores.deleteStore.set({ requestId: 2, sessionId: 'session-a', displayTitle: '', status: 'ready', preview: { ...preview, running: true, live: true }, phase: 'confirm', busy: false, error: null })
  await render(React.createElement(components.DeleteDialog, { actions, t }))
  assert.match(container.textContent, /仍在生成回复/)
  assert.equal(byText('移到回收站').disabled, true)
  assert.equal(byText('永久删除…').disabled, true)
  await click(byText('取消'))
  assert.deepEqual(actions.calls.at(-1), ['closeDelete'])

  stores.deleteStore.set({ requestId: 3, sessionId: 'session-a', displayTitle: '', status: 'error', preview: null, phase: 'confirm', busy: false, error: { code: 'SESSION_BUSY', message: 'still working' } })
  await render(React.createElement(components.DeleteDialog, { actions, t }))
  assert.match(container.textContent, /仍在工作/)
  await click(byText('重试'))
  assert.deepEqual(actions.calls.at(-1), ['retryDeletePreview'])
})

test('delete dialog does not claim a session with a live Host Agent is open in another view', async () => {
  const actions = makeActions()
  stores.deleteStore.set({
    requestId: 4, sessionId: 'session-a', displayTitle: 'Trip planning', status: 'ready',
    preview: { ...preview, live: true, running: false, queued: false }, phase: 'confirm', busy: false, error: null,
  })
  await render(React.createElement(components.DeleteDialog, { actions, t }))
  assert.doesNotMatch(container.textContent, /其他视图|另一个视图|当前查看|还在一个视图|关闭这个视图/)
  assert.doesNotMatch(container.textContent, /another view|currently viewing|still open|close (?:that|this) view/i)
  assert.equal(container.querySelector('.ck-note-warn'), null, 'an in-memory Agent is not a warning condition')
  assert.match(container.textContent, /之后可以在「会话回收站」里恢复/)
  assert.equal(byText('移到回收站').disabled, false)
  assert.equal(byText('永久删除…').disabled, false)
})

test('edit dialog opens straight into the prefilled editor with one concise scope note', async () => {
  const actions = makeActions()
  stores.editStore.set({ requestId: 1, sessionId: 'session-a', messageId: 'm1', originalText: 'hello original', draft: 'hello original', busy: false, error: null })
  await render(React.createElement(components.EditDialog, { actions, t }))
  assert.equal(container.querySelector('.ck-modal-title').textContent, '编辑并重新发送')
  const ta = container.querySelector('textarea')
  assert.equal(ta.value, 'hello original')
  assert.equal(document.activeElement, ta, 'editor is focused immediately')
  assert.equal(container.querySelectorAll('.ck-note').length, 0, 'no stacked warning blocks')
  assert.match(container.textContent, /仅修改对话；不回滚文件、命令、附件、Goal 或计划/)
  assert.doesNotMatch(container.textContent, /从当前会话和模型上下文|仅支持已完成轮次|文件、Git 历史/)
  assert.match(container.textContent, /Enter 保存并重发 · Shift\+Enter 换行/)
  await click(byText('保存并重新发送'))
  assert.deepEqual(actions.calls.at(-1), ['submitEdit'])

  // Enter saves; Shift+Enter must remain available for a newline.
  const beforeShift = actions.calls.length
  await act(async () => {
    ta.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true, cancelable: true }))
  })
  assert.equal(actions.calls.length, beforeShift, 'Shift+Enter does not submit')
  const before = actions.calls.length
  await act(async () => {
    ta.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
  })
  assert.ok(actions.calls.length > before && actions.calls.at(-1)[0] === 'submitEdit')

  // Ctrl+Enter (and Cmd+Enter) still invokes the save action too.
  const beforeCtrl = actions.calls.length
  await act(async () => {
    ta.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true }))
  })
  assert.ok(actions.calls.length > beforeCtrl && actions.calls.at(-1)[0] === 'submitEdit')

  // Editing the textarea calls setEditDraft with the new text.
  const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set
  await act(async () => {
    setter.call(ta, 'hello changed')
    ta.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
  assert.ok(actions.calls.some((call) => call[0] === 'setEditDraft' && call[1] === 'hello changed'))
})

test('edit dialog disables save for whitespace and shows committed failure copy', async () => {
  const actions = makeActions()
  stores.editStore.set({ requestId: 2, sessionId: 'session-a', messageId: 'm1', originalText: 'x', draft: '   ', busy: false, error: null })
  await render(React.createElement(components.EditDialog, { actions, t }))
  assert.equal(byText('保存并重新发送').disabled, true)

  stores.editStore.set({ requestId: 3, sessionId: 'session-a', messageId: 'm1', originalText: 'x', draft: 'changed', busy: false, error: { code: 'EDITED_NOT_SENT', message: 'host reason', committed: true } })
  await render(React.createElement(components.EditDialog, { actions, t }))
  assert.match(container.textContent, /对话已改写，但消息未能发出/)
  assert.match(container.textContent, /新文本仍保留在会话里/)
  assert.equal(byText('保存并重新发送'), undefined, 'resending the old id is not offered after a committed failure')
  assert.equal(container.querySelector('textarea').readOnly, true)
  assert.match(container.textContent, /请在输入框里重新发送/)
  await click(byText('关闭'))
  assert.deepEqual(actions.calls.at(-1), ['closeEdit'])
})

test('trash panel lists entries, handles corrupt entries, confirms purge/empty, and refreshes count', async () => {
  const actions = makeActions()
  const items = [
    { entryId: 'entry-a', corrupt: false, sessionId: 'session-a', title: 'Trip planning', deletedAt: '2026-12-20T06:00:00.000Z', deletedAtMs: Date.now() - 3600_000, sizeBytes: 2048, workspace: { id: 'w1', title: 'Travel' } },
    { entryId: 'entry-broken', corrupt: true, error: 'bad manifest' },
  ]
  stores.trashStore.set({ ...initialTrash(), open: true, items, totalBytes: 2048, corrupt: 1 })
  await render(React.createElement(components.KitOverlay, { actions, t }))
  assert.equal(container.querySelector('.ck-modal-title').textContent, '会话回收站')
  const text = container.textContent
  assert.match(text, /Trip planning/)
  assert.match(text, /2 KiB/)
  assert.match(text, /损坏的回收站条目/)
  assert.equal(container.querySelectorAll('.ck-trash-row').length, 2)

  await click(byText('恢复'))
  assert.deepEqual(actions.calls.at(-1), ['restoreEntry', 'entry-a'])
  await click(byText('永久删除'))
  assert.deepEqual(actions.calls.at(-1), ['requestPurge', 'entry-a', 'Trip planning'])
  await click(byText('移除条目'))
  assert.equal(actions.calls.at(-1)[0], 'requestPurge')
  await click(byText('清空回收站'))
  assert.deepEqual(actions.calls.at(-1), ['requestEmptyTrash'])

  // A purge confirmation is a nested modal; its confirm button calls confirmTrashAction.
  stores.trashStore.set({ ...stores.trashStore.get(), confirm: { kind: 'purge', entryId: 'entry-a', title: 'Trip planning' } })
  await render(React.createElement(components.KitOverlay, { actions, t }))
  const titles = [...container.querySelectorAll('.ck-modal-title')].map((node) => node.textContent)
  assert.deepEqual(titles, ['会话回收站', '永久删除？'])
  assert.match(container.textContent, /「Trip planning」将从回收站永久移除/)
  const confirmModal = [...container.querySelectorAll('.ck-modal')].at(-1)
  const confirmCancel = [...confirmModal.querySelectorAll('button')].find((node) => node.textContent.trim() === '取消')
  assert.equal(document.activeElement, confirmCancel, 'irreversible trash confirmation starts on Cancel')
  const confirmDelete = [...confirmModal.querySelectorAll('button')].find((node) => node.textContent.trim() === '永久删除')
  await click(confirmDelete)
  assert.deepEqual(actions.calls.at(-1), ['confirmTrashAction'])

  stores.trashStore.set({ ...stores.trashStore.get(), confirm: { kind: 'empty' } })
  await render(React.createElement(components.KitOverlay, { actions, t }))
  assert.match(container.textContent, /将永久删除回收站中的 2 条会话/)
})

test('empty trash panel, loading state and load error are informative', async () => {
  const actions = makeActions()
  stores.trashStore.set({ ...initialTrash(), open: true, items: [], totalBytes: 0 })
  await render(React.createElement(components.KitOverlay, { actions, t }))
  assert.match(container.textContent, /回收站是空的/)
  assert.equal(byText('清空回收站').disabled, true)

  stores.trashStore.set({ ...initialTrash(), open: true, loaded: false, loading: true })
  await render(React.createElement(components.KitOverlay, { actions, t }))
  assert.match(container.textContent, /正在读取回收站/)

  stores.trashStore.set({ ...initialTrash(), open: true, error: { code: 'NETWORK_ERROR', message: 'offline' } })
  await render(React.createElement(components.KitOverlay, { actions, t }))
  assert.match(container.textContent, /无法连接 DSH Host/)
  await click(byText('重试'))
  assert.deepEqual(actions.calls.at(-1), ['retryTrash'])
})

test('partial-outcome notices stay visible and explain what did not finish', async () => {
  const actions = makeActions()
  stores.trashStore.set({
    ...initialTrash(), open: true, items: [], notice: { kind: 'restore-warnings', warnings: ['Original project no longer exists; the conversation was restored without a project.'] },
  })
  await render(React.createElement(components.KitOverlay, { actions, t }))
  assert.match(container.textContent, /会话已恢复，但有 1 项未能完全还原/)
  assert.match(container.textContent, /Original project no longer exists/)

  stores.trashStore.set({
    ...initialTrash(), open: true, items: [], notice: { kind: 'empty-partial', removed: 2, failed: [{ entryId: 'entry-x', message: 'locked' }] },
  })
  await render(React.createElement(components.KitOverlay, { actions, t }))
  assert.match(container.textContent, /已永久删除 2 条，但有 1 条未能删除/)
  assert.match(container.textContent, /entry-x: locked/)

  stores.trashStore.set({ ...initialTrash(), open: true, items: [], notice: { kind: 'move-cache-warning' } })
  await render(React.createElement(components.KitOverlay, { actions, t }))
  assert.match(container.textContent, /投影缓存可能仍有残留/)
})

test('deferred deletions are listed as pending instead of pretending the trash is empty', async () => {
  const actions = makeActions()
  stores.trashStore.set({
    ...initialTrash(), open: true, items: [],
    pending: [{ sessionId: 'session-p', title: '检查两个插件的问题', mode: 'trash', reason: 'writer-lifecycle-unavailable', queuedAtMs: 1 }],
  })
  await render(React.createElement(components.KitOverlay, { actions, t }))
  assert.match(container.textContent, /有 1 条会话已归档，将在下次启动 DSH 时完成删除/)
  assert.match(container.textContent, /检查两个插件的问题 — 完成移入回收站/)
  assert.doesNotMatch(container.textContent, /回收站是空的/)
})

test('footer action shows count, adapts to the rail, and opens the trash', async () => {
  const actions = makeActions()
  stores.trashStore.set({ ...initialTrash(), items: [{ entryId: 'x' }, { entryId: 'y' }] })
  await render(React.createElement(components.TrashFooterAction, { wide: true, actions, t }))
  const wide = container.querySelector('.ck-footer-action')
  assert.equal(wide.getAttribute('data-wide'), 'true')
  assert.match(wide.textContent, /回收站/)
  assert.match(wide.textContent, /2/)
  assert.match(wide.getAttribute('aria-label'), /2 条会话/)
  await click(wide)
  assert.deepEqual(actions.calls.at(-1), ['openTrash'])

  await render(React.createElement(components.TrashFooterAction, { wide: false, actions, t }))
  const rail = container.querySelector('.ck-footer-action')
  assert.equal(rail.getAttribute('data-wide'), 'false')
  assert.equal(rail.querySelector('.ck-footer-dot') !== null, true)
  assert.equal(rail.textContent.includes('回收站'), false)
})

test('user message action opens only for supported text messages and disables while running', async () => {
  const actions = makeActions()
  const snapshot = {
    nodes: new Map([
      ['u1', { kind: 'user', visibility: 'visible', data: { messageId: 'm1', seq: 1, content: [{ type: 'text', text: 'hello original' }] } }],
      ['u2', { kind: 'user', visibility: 'visible', data: { messageId: 'm2', seq: 2, content: [{ type: 'image', attachment: {} }] } }],
    ]),
  }
  const useChat = (selector) => selector(snapshot)
  const useSession = (selector) => selector({ running: false })
  await render(React.createElement(components.EditUserAction, { messageId: 'm1', sessionId: 'session-a', useChat, useSession, actions, t }))
  const button = container.querySelector('.ck-edit-action')
  assert.ok(button)
  assert.equal(button.getAttribute('aria-label'), '编辑并重新发送')
  await click(button)
  assert.deepEqual(actions.calls.at(-1), ['openEdit', { sessionId: 'session-a', messageId: 'm1', originalText: 'hello original' }])

  await render(React.createElement(components.EditUserAction, { messageId: 'm1', sessionId: 'session-a', useChat, useSession: (selector) => selector({ running: true }), actions, t }))
  const busy = container.querySelector('.ck-edit-action')
  assert.equal(busy.disabled, false, 'stays focusable so its explanation is reachable')
  assert.equal(busy.getAttribute('aria-disabled'), 'true')
  assert.ok(busy.getAttribute('aria-describedby'))
  assert.equal(busy.getAttribute('aria-label'), '对话生成中，空闲后再编辑')
  const opensBefore = actions.calls.filter((call) => call[0] === 'openEdit').length
  await click(busy)
  assert.equal(actions.calls.filter((call) => call[0] === 'openEdit').length, opensBefore, 'disabled pencil does not open the editor')

  await render(React.createElement(components.EditUserAction, { messageId: 'm1', sessionId: 'session-a', useChat, useSession, useProjection: () => ({ phase: 'active' }), actions, t }))
  const goalBlocked = container.querySelector('.ck-edit-action')
  assert.equal(goalBlocked.getAttribute('aria-disabled'), 'true')
  assert.equal(goalBlocked.getAttribute('aria-label'), '请先暂停或清除活跃 Goal，再编辑消息')

  await render(React.createElement(components.EditUserAction, { messageId: 'm2', sessionId: 'session-a', useChat, useSession, actions, t }))
  assert.equal(container.querySelector('.ck-edit-action'), null, 'non-text message gets no edit button')
})

test('delete menu item dismisses the menu and opens the delete dialog request', async () => {
  const actions = makeActions()
  let menuOpen = true
  const useMenuOpenState = () => [menuOpen, (value) => { menuOpen = value }]
  await render(React.createElement(components.DeleteMenuItem, { sessionId: 'session-a', displayTitle: 'Trip', useMenuOpenState, actions, t }))
  const item = container.querySelector('.ck-menu-item')
  assert.equal(item.getAttribute('role'), 'menuitem')
  assert.match(item.textContent, /删除会话/)
  await click(item)
  assert.equal(menuOpen, false)
  assert.deepEqual(actions.calls.at(-1), ['openDelete', 'session-a', 'Trip'])
})

test('toast host reads its store and fires its action', async () => {
  const actions = makeActions()
  let viewTrash = 0
  stores.toastStore.set({ id: 1, key: 'toast.deletionPending', tone: 'warning', action: { labelKey: 'toast.viewTrash', onClick: () => { viewTrash += 1 } } })
  await render(React.createElement(components.KitOverlay, { actions, t }))
  assert.match(container.textContent, /已归档；DSH 下次启动时会完成删除/)
  await click(byText('查看回收站'))
  assert.equal(viewTrash, 1)
})
