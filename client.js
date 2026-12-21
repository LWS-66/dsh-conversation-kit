/**
 * DSH Conversation Kit — Client half (v0.2, DeepSeek-web-style UI).
 *
 * A deliberately small interface: one plain confirmation for permanent
 * deletion, and an inline editor that replaces the user bubble in place.
 * There is no trash panel, metadata cards, modal editor, toast or animation.
 * The edit mechanics still reuse the durable hide-and-resend implementation.
 */
window.__ModuleLoader__.load({
  id: 'dsh-conversation-kit',
  factory(require) {
    const React = require('react')
    const { useCallback, useEffect, useId, useLayoutEffect, useRef, useSyncExternalStore } = React
    const h = React.createElement

    const NS = 'conversationKit'
    const API_BASE = 'api/conversation-kit/'
    const EDIT_MARKER_PREFIX = 'conversation-kit-edit:'
    const EDIT_MARKER_KIND = 'conversation-kit-edit'
    const MAX_DRAFT_CHARS = 200000

    // ---------------------------------------------------------------------
    // Locale
    // ---------------------------------------------------------------------

    const ZH = {
      'common.close': '关闭',
      'common.cancel': '取消',
      'menu.delete': '删除对话',
      'action.edit': '编辑',
      'action.editBusy': '对话生成中，暂时不能编辑',
      'action.editGoal': '请先暂停或清除 Goal，再编辑消息',
      'delete.title': '删除该对话？',
      'delete.desc': '删除后无法恢复。',
      'delete.action': '删除',
      'delete.deleting': '正在删除…',
      'delete.cannotTitle': '无法删除对话',
      'delete.runningNote': '这条对话仍在生成回复，请先停止生成。',
      'delete.queuedNote': '这条对话还有排队中的消息，请等待完成或清空队列。',
      'delete.unsafeNote': '无法安全找到这条对话的存储位置，未删除任何内容。',
      'delete.pendingNotice': '对话已移出列表，并会在下次启动 DSH 时完成删除。',
      'delete.cacheNotice': '对话已删除，但投影缓存可能还有残留；重启 DSH 后会清理。',
      'errors.busy': '这条对话仍在工作。请先停止生成或等待空闲，再试一次。',
      'errors.inUse': '无法安全关闭这条对话的写入连接，未删除任何内容。请稍后重试。',
      'errors.notFound': '这条对话已经不存在了。',
      'errors.goalActive': '这条对话有关联的活跃 Goal。请先暂停或清除 Goal，再编辑消息。',
      'errors.unsupportedContent': '目前只能编辑纯文本消息。',
      'errors.messageNotFound': '这条消息已不在当前对话中。请重新进入该对话后再试。',
      'errors.messageNotEditable': '只能编辑你自己发送的普通用户消息。',
      'errors.editInProgress': '这条对话已有一条消息正在编辑，请稍后再试。',
      'errors.sessionNotLive': '这条对话当前没有打开。请先打开它，再试一次。',
      'errors.invalid': '消息不能为空。',
      'errors.timeout': '编辑没有及时开始。对话未被改动；请稍后重试。',
      'errors.failed': '编辑未能完成，请稍后重试。',
      'errors.unknown': '操作没有完成，请稍后重试。',
      'errors.editedNotSent': '原消息已隐藏，但新消息未能发出。请关闭编辑后，在输入框里重新发送。',
      'errors.archiveFailed': '删除前无法暂时归档这条对话。请先停止正在运行的工作或清空排队消息，再重试。',
      'errors.deleteFailed': '对话未能删除，原对话未被改动。请稍后重试。',
      'errors.network': '无法连接 DSH Host，请检查连接后重试。',
      'errors.http': 'Host 返回了无法读取的响应，请稍后重试。',
      'errors.stale': '对话在编辑准备期间发生了变化；未改动任何内容，请重试。',
      'errors.sessionClosed': '对话在编辑完成前关闭了；如果已有改动，请重新打开对话检查。',
      'errors.unsafePath': '无法安全定位这条对话的存储位置，因此没有执行操作。请检查 DSH 日志与目录权限。',
      'errors.archiveRollbackFailed': '删除没有完成，而且撤销临时归档也失败了。请检查侧边栏，必要时手动取消归档。',
      'errors.invalidRequest': '请求参数无效，未执行操作。',
      'errors.notReady': '这条对话的日志尚未落盘，请稍后重试。',
      'edit.aria': '编辑消息',
      'edit.placeholder': '输入消息',
      'edit.send': '发送',
      'edit.sending': '发送中…',
    }

    const EN = {
      'common.close': 'Close',
      'common.cancel': 'Cancel',
      'menu.delete': 'Delete conversation',
      'action.edit': 'Edit',
      'action.editBusy': 'Wait until this conversation is idle to edit',
      'action.editGoal': 'Pause or clear the active Goal before editing',
      'delete.title': 'Delete this conversation?',
      'delete.desc': 'This cannot be undone.',
      'delete.action': 'Delete',
      'delete.deleting': 'Deleting…',
      'delete.cannotTitle': 'Cannot delete this conversation',
      'delete.runningNote': 'This conversation is still generating a reply. Stop it first.',
      'delete.queuedNote': 'This conversation has queued messages. Wait for them or clear the queue first.',
      'delete.unsafeNote': 'The stored location of this conversation could not be safely verified. Nothing was deleted.',
      'delete.pendingNotice': 'The conversation left the list; deletion will finish the next time DSH starts.',
      'delete.cacheNotice': 'The conversation was deleted, but a projection-cache record may remain. Restart DSH to clear it.',
      'errors.busy': 'This conversation is still working. Stop or wait for it to become idle, then try again.',
      'errors.inUse': 'The conversation’s writer could not be closed safely; nothing was deleted. Try again.',
      'errors.notFound': 'This conversation no longer exists.',
      'errors.goalActive': 'An active Goal is attached to this conversation. Pause or clear it before editing a message.',
      'errors.unsupportedContent': 'Only text-only messages can be edited in this version.',
      'errors.messageNotFound': 'This message is no longer in the active conversation. Reopen the conversation and try again.',
      'errors.messageNotEditable': 'Only an ordinary message you sent can be edited.',
      'errors.editInProgress': 'An edit is already being applied to this conversation. Wait for it to finish.',
      'errors.sessionNotLive': 'This conversation is not open right now. Open it and try again.',
      'errors.invalid': 'The message cannot be empty.',
      'errors.timeout': 'The edit did not start in time. The conversation was left unchanged; try again in a moment.',
      'errors.failed': 'The edit could not be completed. Try again.',
      'errors.unknown': 'The action did not finish. Try again.',
      'errors.editedNotSent': 'The old message was hidden, but the new message could not be sent. Close the editor and send it from the composer.',
      'errors.archiveFailed': 'The conversation could not be archived before deletion. Stop running work or clear queued messages, then try again.',
      'errors.deleteFailed': 'The conversation could not be deleted and was left as it was. Try again.',
      'errors.network': 'Could not reach the DSH Host. Check the connection and try again.',
      'errors.http': 'The Host returned an unreadable response. Try again in a moment.',
      'errors.stale': 'The conversation changed while the edit was being prepared. Nothing was changed; try again.',
      'errors.sessionClosed': 'The conversation closed before the edit finished. If it changed, reopen the conversation to check it.',
      'errors.unsafePath': 'The stored location could not be safely verified, so nothing was changed. Check DSH logs and directory permissions.',
      'errors.archiveRollbackFailed': 'The deletion did not finish and undoing the temporary archive also failed. Check the sidebar and unarchive it manually if needed.',
      'errors.invalidRequest': 'The request was not valid; nothing was changed.',
      'errors.notReady': 'This conversation’s log is not stored yet; try again in a moment.',
      'edit.aria': 'Edit message',
      'edit.placeholder': 'Type a message',
      'edit.send': 'Send',
      'edit.sending': 'Sending…',
    }

    // ---------------------------------------------------------------------
    // Styles — only native DSH theme tokens, plain text/inputs/buttons.
    // No blur, gradients, animations, counters, cards or decorative effects.
    // ---------------------------------------------------------------------

    const CSS = `
.ck-dialog-root{pointer-events:auto;position:fixed;inset:0;z-index:1000;display:flex;align-items:center;justify-content:center;padding:24px;box-sizing:border-box;background:var(--dsw-alias-bg-mask-1,rgba(0,0,0,.46));font-family:inherit;}
.ck-dialog{box-sizing:border-box;width:min(360px,100%);padding:20px;border:0.5px solid var(--dsw-alias-border-l1,rgba(127,127,127,.24));border-radius:var(--dsw-radius-panel,12px);background:var(--dsw-alias-bg-layer-2,#202124);color:var(--dsw-alias-label-primary,#eee);box-shadow:var(--dsw-elevation-prominent,0 10px 32px rgba(0,0,0,.28));outline:none;}
.ck-dialog-title{margin:0;font-size:16px;line-height:24px;font-weight:600;color:var(--dsw-alias-label-primary,#eee);}
.ck-dialog-desc{margin:10px 0 0;font-size:14px;line-height:22px;color:var(--dsw-alias-label-secondary,#b8b8b8);white-space:pre-wrap;overflow-wrap:anywhere;}
.ck-dialog-error{margin:10px 0 0;font-size:13px;line-height:20px;color:var(--dsw-alias-state-error-primary,#e0564f);overflow-wrap:anywhere;}
.ck-dialog-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:20px;}
.ck-btn{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;height:34px;padding:0 14px;border:0;border-radius:var(--dsw-radius-md,8px);font:inherit;font-size:14px;line-height:20px;cursor:pointer;white-space:nowrap;}
.ck-btn:disabled{opacity:.45;cursor:not-allowed;}
.ck-btn:focus-visible,.ck-menu-item:focus-visible,.ck-edit-action:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,#4d8dff);outline-offset:2px;}
.ck-btn-plain{background:transparent;color:var(--dsw-alias-label-primary,#eee);}
.ck-btn-plain:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.14));}
.ck-btn-danger{background:var(--dsw-alias-state-error-primary,#d64a43);color:var(--dsw-alias-label-primary-foreground,#fff);}
.ck-btn-danger:hover:not(:disabled){filter:brightness(.95);}
.ck-btn-primary{background:var(--dsw-alias-button-primary-fill,var(--dsw-alias-brand-primary,#3b78e7));color:var(--dsw-alias-label-primary-foreground,#fff);}
.ck-btn-primary:hover:not(:disabled){filter:brightness(.96);}
.ck-btn-small{height:30px;padding:0 12px;font-size:13px;}
.ck-menu-item{box-sizing:border-box;display:block;width:100%;min-height:34px;padding:6px 8px;border:0;border-radius:var(--dsw-radius-md,8px);background:transparent;color:var(--dsw-alias-label-primary,#eee);font:inherit;font-size:13px;line-height:20px;text-align:left;cursor:pointer;}
.ck-menu-item:hover,.ck-menu-item:focus-visible{background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.14));}
.ck-edit-action{display:inline-flex;align-items:center;justify-content:center;width:calc(28px + var(--dsh-content-font-delta,0px));height:calc(28px + var(--dsh-content-font-delta,0px));padding:6px;border:none;border-radius:var(--dsw-radius-sm,6px);background:transparent;color:var(--dsw-alias-label-tertiary);cursor:pointer;}
.ck-edit-action svg{width:calc(15px + var(--dsh-content-font-delta,0px));height:calc(15px + var(--dsh-content-font-delta,0px));}
.ck-edit-action:hover:not(:disabled):not([aria-disabled="true"]){background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.14));color:var(--dsw-alias-label-secondary);}
.ck-edit-action:disabled,.ck-edit-action[aria-disabled="true"]{opacity:.4;cursor:default;}
.ck-inline-row{display:flex;justify-content:flex-end;width:100%;min-width:0;}
.ck-inline-box{box-sizing:border-box;display:flex;flex-direction:column;gap:8px;width:min(100%,calc(var(--dsh-chat-content-width,748px) * 0.78));padding:10px 14px 8px;border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.42));border-radius:var(--dsw-radius-xl,16px);background:var(--dsw-specific-bubble,var(--dsw-alias-bg-layer-1,#2b2c2f));color:var(--dsw-alias-label-primary,#eee);font-size:var(--dsh-content-font-size,14px);line-height:calc(22px + var(--dsh-content-font-delta,0px));}
.ck-inline-input{box-sizing:border-box;display:block;width:100%;min-height:22px;margin:0;padding:0;border:0;border-radius:0;outline:none;resize:none;overflow-y:auto;background:transparent;color:inherit;font:inherit;line-height:inherit;}
.ck-inline-input::placeholder{color:var(--dsw-alias-label-tertiary);}
.ck-inline-input:disabled{opacity:.65;}
.ck-inline-error{margin:0;font-size:13px;line-height:20px;color:var(--dsw-alias-state-error-primary,#e0564f);overflow-wrap:anywhere;}
.ck-inline-actions{display:flex;justify-content:flex-end;align-items:center;gap:6px;}
`

    // ---------------------------------------------------------------------
    // Small state store + API
    // ---------------------------------------------------------------------

    function createStore(initial) {
      let state = initial
      const listeners = new Set()
      return {
        get: () => state,
        set(next) {
          state = typeof next === 'function' ? next(state) : next
          for (const listener of [...listeners]) listener()
        },
        subscribe(listener) {
          listeners.add(listener)
          return () => { listeners.delete(listener) }
        },
      }
    }

    class ApiError extends Error {
      constructor(code, message, extras = {}) {
        super(message)
        this.name = 'ApiError'
        this.code = code || 'UNKNOWN'
        this.committed = extras.committed === true
        this.status = extras.status
      }
    }

    async function api(path, body) {
      let response
      try {
        response = await fetch(`${API_BASE}${path}`, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body || {}),
        })
      } catch (error) {
        throw new ApiError('NETWORK_ERROR', error instanceof Error ? error.message : String(error))
      }
      let payload
      try {
        payload = await response.json()
      } catch {
        throw new ApiError('HTTP_ERROR', `The Host returned an unreadable response (HTTP ${String(response.status)}).`, { status: response.status })
      }
      if (!response.ok || payload?.ok === false) {
        const error = payload?.error ?? {}
        throw new ApiError(error.code ?? 'HTTP_ERROR', error.message ?? `Request failed (HTTP ${String(response.status)}).`, {
          committed: error.committed === true,
          status: response.status,
        })
      }
      return payload
    }

    const deleteStore = createStore(null)
    const editStore = createStore(null)
    let deleteRequestSeq = 0
    let editRequestSeq = 0

    /** Filled in by apply(); the renderer wrapper uses the same action closures. */
    let clientActions = null
    let translate = null

    // ---------------------------------------------------------------------
    // Localized errors
    // ---------------------------------------------------------------------

    function errorText(error, t, kind) {
      if (!error) return ''
      const code = typeof error === 'object' ? error.code : undefined
      if (code === 'NETWORK_ERROR') return t('errors.network')
      if (code === 'HTTP_ERROR') return t('errors.http')
      if (code === 'UNSAFE_SESSION_PATH' || code === 'SESSION_ID_MISMATCH') return t('errors.unsafePath')
      if (code === 'SESSION_NOT_MATERIALIZED') return t('errors.notReady')
      if (code === 'INVALID_SESSION_ID') return t('errors.invalidRequest')
      let key
      if (kind === 'edit') {
        if (code === 'INVALID_REQUEST') return t('errors.invalid')
        switch (code) {
          case 'SESSION_BUSY': key = 'errors.busy'; break
          case 'GOAL_ACTIVE': key = 'errors.goalActive'; break
          case 'MESSAGE_NOT_FOUND': key = 'errors.messageNotFound'; break
          case 'MESSAGE_NOT_EDITABLE':
          case 'MESSAGE_NOT_EDITED_UNSUPPORTED': key = 'errors.messageNotEditable'; break
          case 'UNSUPPORTED_CONTENT': key = 'errors.unsupportedContent'; break
          case 'EDIT_IN_PROGRESS': key = 'errors.editInProgress'; break
          case 'SESSION_NOT_LIVE': key = 'errors.sessionNotLive'; break
          case 'EDIT_TIMEOUT': key = 'errors.timeout'; break
          case 'EDITED_NOT_SENT': key = 'errors.editedNotSent'; break
          case 'EDIT_STALE': key = 'errors.stale'; break
          case 'EDIT_SESSION_CLOSED': key = 'errors.sessionClosed'; break
          case 'EDIT_FAILED':
          case 'EDIT_ABORTED':
          case 'EDIT_REQUEST_FAILED':
          case 'EDIT_CONFLICT': key = 'errors.failed'; break
          default: break
        }
      } else if (kind === 'delete') {
        if (code === 'INVALID_REQUEST') return t('errors.invalidRequest')
        switch (code) {
          case 'SESSION_BUSY': key = 'errors.busy'; break
          case 'SESSION_IN_USE':
          case 'SESSION_WRITER_UNAVAILABLE': key = 'errors.inUse'; break
          case 'SESSION_NOT_FOUND': key = 'errors.notFound'; break
          case 'TRASH_FAILED': key = 'errors.deleteFailed'; break
          case 'ARCHIVE_FAILED': key = 'errors.archiveFailed'; break
          case 'ARCHIVE_ROLLBACK_FAILED': key = 'errors.archiveRollbackFailed'; break
          default: break
        }
      }
      if (key !== undefined) return t(key)
      const message = typeof error === 'object' && typeof error.message === 'string' ? error.message : ''
      return message || t('errors.unknown')
    }

    // ---------------------------------------------------------------------
    // The one icon: the pencil on a sent user message.
    // ---------------------------------------------------------------------

    function Svg({ size = 16, children, ...rest }) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': 'true', focusable: 'false', ...rest,
      }, children)
    }
    const PencilIcon = ({ size = 15 }) => h(Svg, { size },
      h('path', { d: 'M4 20h4l10.6-10.6a2.1 2.1 0 0 0-3-3L5 17v3z' }),
      h('path', { d: 'M13.8 8.2l3 3' }))

    // ---------------------------------------------------------------------
    // Target lookup for user-message actions (O(1) via one index per snapshot)
    // ---------------------------------------------------------------------

    const TARGETS_BY_SNAPSHOT = new WeakMap()

    function targetFromNode(node) {
      if (node === undefined || node.kind !== 'user' || node.visibility === 'hidden') return undefined
      const data = node.data
      if (data === undefined || typeof data.messageId !== 'string') return undefined
      const blocks = data.content
      if (!Array.isArray(blocks) || blocks.length === 0) return undefined
      let supported = true
      const texts = []
      for (const block of blocks) {
        if (block?.type === 'text' && typeof block.text === 'string') texts.push(block.text)
        else { supported = false; break }
      }
      const text = texts.join('')
      if (text.trim().length === 0) supported = false
      return { messageId: data.messageId, seq: data.seq, text, supported }
    }

    function targetByMessageId(snapshot, messageId) {
      if (snapshot === null || typeof snapshot !== 'object' || snapshot.nodes === undefined) return undefined
      let index = TARGETS_BY_SNAPSHOT.get(snapshot)
      if (index === undefined) {
        index = new Map()
        for (const node of snapshot.nodes.values()) {
          const target = targetFromNode(node)
          if (target !== undefined) index.set(target.messageId, target)
        }
        TARGETS_BY_SNAPSHOT.set(snapshot, index)
      }
      return index.get(String(messageId))
    }

    // ---------------------------------------------------------------------
    // Visibility of replaced turns: hide marker-backed cuts before the Chat
    // builder sees them, using the Chat builder's own node `visibility` seam.
    // ---------------------------------------------------------------------

    function isReplaceOp(op) {
      return typeof op === 'object' && op !== null && op.op === 'replace'
        && Number.isSafeInteger(op.startSeq) && Number.isSafeInteger(op.endSeq)
    }

    function isEditMarkerEvent(event) {
      if (event === null || typeof event !== 'object' || event.type !== 'system/message') return false
      const id = event.data?.message?.id
      return typeof id === 'string' && id.startsWith(EDIT_MARKER_PREFIX) && isReplaceOp(event.surfaceOp)
    }

    /** A Conversation Definition that publishes one hidden node per edit cut. */
    function createEditMarkerDefinition() {
      return {
        kind: EDIT_MARKER_KIND,
        target: 'chat',
        match: {
          'system/message': (event) => {
            if (!isEditMarkerEvent(event)) return null
            return { id: String(event.seq), role: 'start' }
          },
        },
        start(_context, match) {
          const event = match.event
          if (!isEditMarkerEvent(event)) throw new Error('conversation-kit-edit marker start requires a marker event')
          return { target: event.surfaceOp.startSeq, marker: event.seq }
        },
        update: (context) => context.state,
        buildViewNode(context) {
          const state = context.state
          const event = context.start?.event
          if (state === undefined || event === undefined) return null
          const id = String(event.seq)
          return {
            key: `${EDIT_MARKER_KIND.length}:${EDIT_MARKER_KIND}${id}`,
            kind: 'context',
            id,
            target: 'chat',
            anchorSeq: state.marker,
            location: { kind: 'session' },
            data: {
              seq: state.marker,
              time: event.time,
              content: [],
              source: event.data?.message?.source ?? { kind: 'system-prompt' },
              producer: { role: 'inject', label: 'conversation-kit' },
              form: null,
              conversationKitEdit: state,
            },
            visibility: 'hidden',
          }
        },
      }
    }

    function hiddenCopy(node) {
      return node.visibility === 'hidden' ? node : { ...node, visibility: 'hidden' }
    }

    function nodeTurn(node) {
      const turn = node?.location?.turn?.turn
      return typeof turn === 'number' ? turn : undefined
    }

    function hasEditCut(node) {
      return typeof node?.data?.conversationKitEdit === 'object' && node.data.conversationKitEdit !== null
    }

    /**
     * Wraps one Chat builder instance. It keeps the original node objects and
     * only changes `visibility` for nodes whose anchorSeq lies inside an edit
     * marker's [target, marker] cut, plus turn-process summaries whose whole
     * turn is hidden.
     */
    class EditVisibilityBuilder {
      constructor(inner) {
        this.inner = inner
        this.originals = new Map()
        this.markers = new Map()
        this.byTurn = new Map()
        this.turnProcess = new Map()
        this.derived = new Map()
        this.cuts = []
        this.cutSignature = '[]'
        this.lastSignature = '[]'
      }

      get empty() { return this.inner.empty }

      setAll(nodes) {
        this.originals.clear()
        this.markers.clear()
        this.byTurn.clear()
        this.turnProcess.clear()
        this.derived.clear()
        for (const node of nodes) this.setOriginal(node)
        this.refreshCuts()
      }

      setOriginal(node) {
        const previous = this.originals.get(node.key)
        if (previous !== undefined) this.unindex(previous)
        this.originals.set(node.key, node)
        if (hasEditCut(node)) this.markers.set(node.key, node)
        const turn = nodeTurn(node)
        if (turn === undefined) return
        const members = this.byTurn.get(turn) ?? new Map()
        members.set(node.key, node)
        this.byTurn.set(turn, members)
        if (node.kind === 'turn-process') this.turnProcess.set(turn, node.key)
      }

      unindex(node) {
        if (hasEditCut(node)) this.markers.delete(node.key)
        const turn = nodeTurn(node)
        if (turn === undefined) return
        const members = this.byTurn.get(turn)
        if (members === undefined) return
        members.delete(node.key)
        if (members.size === 0) this.byTurn.delete(turn)
        if (node.kind === 'turn-process' && this.turnProcess.get(turn) === node.key) {
          this.turnProcess.delete(turn)
          for (const member of members.values()) {
            if (member.kind === 'turn-process') { this.turnProcess.set(turn, member.key); break }
          }
        }
      }

      refreshCuts() {
        const cuts = []
        for (const marker of this.markers.values()) {
          const cut = marker.data?.conversationKitEdit
          if (cut && Number.isSafeInteger(cut.target) && Number.isSafeInteger(cut.marker) && cut.target <= cut.marker) {
            cuts.push({ target: cut.target, marker: cut.marker })
          }
        }
        this.cuts = cuts
        const next = JSON.stringify(cuts.map((cut) => `${cut.target}:${cut.marker}`).sort())
        if (next !== this.cutSignature) {
          this.cutSignature = next
          return true
        }
        return false
      }

      inCut(node, cuts = this.cuts) {
        for (const cut of cuts) {
          if (cut.target <= node.anchorSeq && node.anchorSeq <= cut.marker) return true
        }
        return false
      }

      deriveOne(node, cuts = this.cuts) {
        const base = this.originals.get(node.key) ?? node
        if (hasEditCut(base)) return hiddenCopy(base)
        return this.inCut(base, cuts) ? hiddenCopy(base) : base
      }

      deriveTurnProcess(base, cuts, turn, current) {
        if (turn === undefined || current.visibility === 'hidden') return current
        const members = this.byTurn.get(turn)
        if (members === undefined) return current
        let count = 0
        let allHidden = true
        for (const member of members.values()) {
          if (member.key === base.key) continue
          count += 1
          if (this.deriveOne(member, cuts).visibility !== 'hidden') { allHidden = false; break }
        }
        if (count === 0) return current
        return allHidden ? hiddenCopy(base) : current
      }

      deriveAll() {
        const cuts = this.cuts
        const derived = new Map()
        for (const node of this.originals.values()) derived.set(node.key, this.deriveOne(node, cuts))
        for (const [turn, key] of this.turnProcess) {
          const base = this.originals.get(key)
          if (base === undefined) continue
          const current = derived.get(key) ?? this.deriveOne(base, cuts)
          derived.set(key, this.deriveTurnProcess(base, cuts, turn, current))
        }
        this.derived = derived
        return [...derived.values()]
      }

      replace(input) {
        this.setAll(input.nodes)
        this.lastSignature = this.cutSignature
        const out = { nodes: this.deriveAll(), timeline: input.timeline }
        if (input.changedTurns !== undefined) out.changedTurns = input.changedTurns
        return this.inner.replace(out)
      }

      apply(input) {
        const affected = new Set()
        let markersChanged = false
        for (const node of input.upserts) {
          const previous = this.originals.get(node.key)
          const previousTurn = previous === undefined ? undefined : nodeTurn(previous)
          const nextTurn = nodeTurn(node)
          if (previousTurn !== undefined) affected.add(previousTurn)
          if (nextTurn !== undefined) affected.add(nextTurn)
          if ((previous !== undefined && hasEditCut(previous)) || hasEditCut(node)) markersChanged = true
          this.setOriginal(node)
        }
        if (markersChanged) this.refreshCuts()
        if (this.cutSignature !== this.lastSignature) {
          this.lastSignature = this.cutSignature
          return this.replace({ nodes: [...this.originals.values()], timeline: input.timeline, ...(input.changedTurns === undefined ? {} : { changedTurns: input.changedTurns }) })
        }
        const upserts = new Map()
        for (const node of input.upserts) upserts.set(node.key, this.deriveOne(node))
        for (const turn of affected) {
          const key = this.turnProcess.get(turn)
          const base = key === undefined ? undefined : this.originals.get(key)
          if (base === undefined) continue
          const next = this.deriveTurnProcess(base, this.cuts, turn, this.deriveOne(base))
          if (this.derived.get(key) !== next) upserts.set(key, next)
        }
        const list = [...upserts.values()]
        for (const node of list) this.derived.set(node.key, node)
        const out = { upserts: list, timeline: input.timeline }
        if (input.changedTurns !== undefined) out.changedTurns = input.changedTurns
        return this.inner.apply(out)
      }

      groupInput() { return this.inner.groupInput?.() }
      publish() { this.inner.publish?.() }
    }

    function rebuildOpenSessions(ctx) {
      const ui = ctx.uiConversation
      const sessions = ctx.sessions
      let state
      try { state = sessions.list.getSnapshot() } catch { return }
      if (state === undefined) return
      const ids = new Set([...(state.ids ?? []), ...Object.keys(state.byId ?? {})])
      for (const id of ids) {
        const row = state.byId?.[id]
        const retained = row?.retainedBy
        const count = retained === undefined ? 0 : Object.values(retained).reduce((sum, n) => sum + (typeof n === 'number' ? n : 0), 0)
        if (count <= 0) continue
        try { ui.binding(id)?.rebuild?.() } catch {}
      }
    }

    /** Wrap the registered Chat builder so our edit cuts hide whole turns natively. */
    function installChatVisibility(ctx) {
      const ui = ctx.uiConversation
      const views = ui?.views
      if (views === undefined || typeof views.entries !== 'function') return () => {}
      const patches = new Map()
      let stopped = false
      let unsubscribe

      const ensure = () => {
        if (stopped) return
        try {
          const definition = views.entries().find((candidate) => candidate.target === 'chat')
          if (definition === undefined || typeof definition.create !== 'function') return
          const current = patches.get(definition)
          if (current !== undefined && definition.create === current.wrapper) return
          const original = definition.create
          const wrapper = function wrappedChatBuilder(...args) {
            const inner = original.apply(definition, args)
            return new EditVisibilityBuilder(inner)
          }
          definition.create = wrapper
          patches.set(definition, { original, wrapper })
          rebuildOpenSessions(ctx)
        } catch {
          // A failed private-seam probe must never prevent the plugin's public UI.
        }
      }

      try { unsubscribe = views.subscribe?.(ensure) } catch {}
      ensure()

      return () => {
        stopped = true
        try { unsubscribe?.() } catch {}
        for (const [definition, record] of patches) {
          if (definition.create === record.wrapper) definition.create = record.original
        }
        patches.clear()
        rebuildOpenSessions(ctx)
      }
    }

    // ---------------------------------------------------------------------
    // Inline editor — replaces the user bubble in its original flow position
    // ---------------------------------------------------------------------

    function InlineEditor({ edit, actions, t }) {
      const inputId = useId()
      const inputRef = useRef(null)
      const busy = edit.busy === true
      const committed = edit.error?.committed === true
      const canSave = !busy && !committed && edit.draft.trim().length > 0
      const error = edit.error ? errorText(edit.error, t, 'edit') : ''

      // Opening the editor takes focus immediately, with the cursor at the end
      // of the original message, so typing replaces/changes it without a click.
      useEffect(() => {
        const input = inputRef.current
        if (input === null) return
        input.focus({ preventScroll: true })
        const length = input.value.length
        try { input.setSelectionRange(length, length) } catch {}
      }, [])

      // Grow with the text, like an ordinary auto-sized input. There is no
      // character counter or visible hint; Enter sends and Shift+Enter breaks.
      useLayoutEffect(() => {
        const input = inputRef.current
        if (input === null) return
        input.style.height = 'auto'
        if (typeof input.scrollHeight === 'number' && input.scrollHeight > 0) {
          const viewport = typeof window !== 'undefined' && window.innerHeight > 0 ? window.innerHeight : 900
          const max = Math.max(120, Math.floor(viewport * 0.45))
          input.style.height = `${Math.min(Math.max(input.scrollHeight, 22), max)}px`
        }
      }, [edit.draft])

      const onKeyDown = (event) => {
        if (event.key === 'Escape') {
          event.stopPropagation()
          if (!busy) actions.closeEdit()
          return
        }
        if (event.key !== 'Enter') return
        const composing = event.nativeEvent?.isComposing === true || event.isComposing === true || event.keyCode === 229
        if (composing || event.shiftKey) return
        event.preventDefault()
        if (canSave) actions.submitEdit()
      }

      const buttons = committed
        ? [h('button', { type: 'button', key: 'close', className: 'ck-btn ck-btn-plain ck-btn-small', 'data-autofocus': true, onClick: actions.closeEdit }, t('common.close'))]
        : [
            h('button', { type: 'button', key: 'cancel', className: 'ck-btn ck-btn-plain ck-btn-small', disabled: busy, 'data-autofocus': true, onClick: actions.closeEdit }, t('common.cancel')),
            h('button', { type: 'button', key: 'send', className: 'ck-btn ck-btn-primary ck-btn-small', disabled: !canSave, onClick: actions.submitEdit }, busy ? t('edit.sending') : t('edit.send')),
          ]

      return h('div', { className: 'ck-inline-row', 'data-conversation-kit-editor': edit.messageId },
        h('div', { className: 'ck-inline-box' },
          h('label', { htmlFor: inputId, hidden: true }, t('edit.aria')),
          h('textarea', {
            id: inputId,
            ref: inputRef,
            className: 'ck-inline-input',
            'aria-label': t('edit.aria'),
            'data-autofocus': true,
            rows: 1,
            value: edit.draft,
            maxLength: MAX_DRAFT_CHARS,
            placeholder: t('edit.placeholder'),
            disabled: busy,
            readOnly: committed,
            spellCheck: false,
            onChange: (event) => actions.setEditDraft(event.target.value),
            onFocus: (event) => {
              if (busy || committed) return
              const length = event.currentTarget.value.length
              try { event.currentTarget.setSelectionRange(length, length) } catch {}
            },
            onKeyDown,
          }),
          error !== '' ? h('div', { className: 'ck-inline-error', role: 'alert' }, error) : null,
          h('div', { className: 'ck-inline-actions' }, buttons)))
    }

    // ---------------------------------------------------------------------
    // Plain permanent-delete confirmation
    // ---------------------------------------------------------------------

    function DeleteDialog({ actions, t }) {
      const dialog = useSyncExternalStore(deleteStore.subscribe, deleteStore.get)
      const titleId = useId()
      const descId = useId()
      const rootRef = useRef(null)
      const visible = dialog !== null && dialog.status !== 'loading'
      const busy = dialog?.busy === true
      const status = dialog?.status
      const latest = useRef({ actions, busy })
      latest.current = { actions, busy }

      useEffect(() => {
        if (!visible) return
        const root = rootRef.current
        if (root === null) return
        const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
        const target = root.querySelector('[data-autofocus]')
          ?? root.querySelector('button:not([disabled])')
        if (target instanceof HTMLElement) target.focus({ preventScroll: true })
        const onKeyDown = (event) => {
          const state = latest.current
          if (event.key === 'Escape') {
            event.stopPropagation()
            if (!state.busy) state.actions.closeDelete()
            return
          }
          if (event.key !== 'Tab') return
          const focusable = [...root.querySelectorAll('button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])')]
            .filter((element) => element instanceof HTMLElement && (element.offsetWidth > 0 || element.offsetHeight > 0 || element === document.activeElement))
          if (focusable.length === 0) return
          const first = focusable[0]
          const last = focusable[focusable.length - 1]
          if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus() }
          else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
        }
        root.addEventListener('keydown', onKeyDown)
        return () => {
          root.removeEventListener('keydown', onKeyDown)
          if (previous !== null && previous.isConnected) previous.focus({ preventScroll: true })
        }
      }, [visible, status])

      if (!visible) return null

      let title
      let body
      let error = ''
      let buttons

      if (status === 'done') {
        title = t('menu.delete')
        body = t(dialog.noticeKey)
        buttons = [h('button', { type: 'button', key: 'close', className: 'ck-btn ck-btn-plain', 'data-autofocus': true, onClick: actions.closeDelete }, t('common.close'))]
      } else if (status === 'error') {
        title = t('delete.cannotTitle')
        body = errorText(dialog.error, t, 'delete')
        buttons = [h('button', { type: 'button', key: 'close', className: 'ck-btn ck-btn-plain', 'data-autofocus': true, onClick: actions.closeDelete }, t('common.close'))]
      } else {
        const preview = dialog.preview
        const blocked = preview === null
          ? 'errors.unknown'
          : preview.running ? 'delete.runningNote'
            : preview.queued ? 'delete.queuedNote'
              : preview.blockCode === 'UNSAFE_SESSION_PATH' ? 'delete.unsafeNote'
                : preview.blockCode ? null : ''
        if (blocked !== '') {
          title = t('delete.cannotTitle')
          body = blocked === null ? errorText({ code: preview.blockCode }, t, 'delete') : t(blocked)
          buttons = [h('button', { type: 'button', key: 'close', className: 'ck-btn ck-btn-plain', 'data-autofocus': true, onClick: actions.closeDelete }, t('common.close'))]
        } else {
          title = t('delete.title')
          body = t('delete.desc')
          if (dialog.error) error = errorText(dialog.error, t, 'delete')
          buttons = [
            h('button', { type: 'button', key: 'cancel', className: 'ck-btn ck-btn-plain', disabled: busy, 'data-autofocus': true, onClick: actions.closeDelete }, t('common.cancel')),
            h('button', { type: 'button', key: 'delete', className: 'ck-btn ck-btn-danger', disabled: busy, onClick: actions.submitDelete }, busy ? t('delete.deleting') : t('delete.action')),
          ]
        }
      }

      return h('div', {
        ref: rootRef,
        className: 'ck-dialog-root',
        onMouseDown: (event) => { if (event.target === event.currentTarget && !latest.current.busy) latest.current.actions.closeDelete() },
      }, h('div', {
        className: 'ck-dialog', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId,
        'aria-describedby': descId, tabIndex: -1,
      },
        h('h2', { id: titleId, className: 'ck-dialog-title' }, title),
        h('p', { id: descId, className: 'ck-dialog-desc' }, body),
        error !== '' ? h('p', { className: 'ck-dialog-error', role: 'alert' }, error) : null,
        h('div', { className: 'ck-dialog-actions' }, buttons)))
    }

    function KitOverlay({ actions, t }) {
      return h(DeleteDialog, { actions, t })
    }

    // ---------------------------------------------------------------------
    // Slot entries
    // ---------------------------------------------------------------------

    function DeleteMenuItem({ sessionId, displayTitle, useMenuOpenState, actions, t }) {
      const [, setMenuOpen] = useMenuOpenState()
      return h('button', {
        type: 'button',
        role: 'menuitem',
        className: 'ck-menu-item',
        'data-conversation-kit-action': 'delete-session',
        onClick: () => {
          setMenuOpen(false)
          actions.openDelete(sessionId, displayTitle)
        },
      }, t('menu.delete'))
    }

    function EditUserAction({ messageId, sessionId, useChat, useSession, useProjection, actions, t }) {
      const reasonId = useId()
      const editText = useChat((snapshot) => {
        const target = targetByMessageId(snapshot, messageId)
        return target !== undefined && target.supported ? target.text : null
      })
      const running = useSession((snapshot) => snapshot?.running === true)
      const goal = typeof useProjection === 'function' ? useProjection('goal') : undefined
      const goalActive = goal !== null && goal !== undefined && typeof goal === 'object' && goal.phase === 'active'
      if (editText === null) return null
      const blocked = running || goalActive
      const label = running ? t('action.editBusy') : goalActive ? t('action.editGoal') : t('action.edit')
      return h('button', {
        type: 'button',
        className: 'ck-edit-action',
        'aria-label': label,
        'aria-disabled': blocked || undefined,
        'aria-describedby': blocked ? reasonId : undefined,
        title: label,
        'data-conversation-kit-action': 'edit-message',
        onClick: (event) => {
          event.stopPropagation()
          if (!blocked) actions.openEdit({ sessionId, messageId, originalText: editText })
        },
      }, h(PencilIcon, { size: 15 }), blocked ? h('span', { id: reasonId, hidden: true }, label) : null)
    }

    // ---------------------------------------------------------------------
    // Renderer wrapper: the official user node becomes the inline editor only
    // while that exact message is being edited; every other moment renders the
    // untouched official component with all its original props.
    // ---------------------------------------------------------------------

    function refreshConversationNodes(slots) {
      try {
        const record = slots.records?.get?.('conversation.chat.node')
        if (record !== undefined && typeof slots.markDirty === 'function') {
          // The slot core's own dirty notification (the same path public
          // register() uses). Without it, already-mounted rows are unchanged.
          slots.markDirty('conversation.chat.node', record)
        }
      } catch {}
    }

    function installUserNodeWrapper(ctx) {
      const slots = ctx.slots
      if (slots === undefined || typeof slots.entries !== 'function') return () => {}
      let record = null

      const restore = () => {
        if (record !== null && record.entry.component === record.wrapper) {
          record.entry.component = record.original
          refreshConversationNodes(slots)
        }
        record = null
      }

      const ensure = () => {
        let entries
        try { entries = slots.entries('conversation.chat.node') } catch { return }
        if (record !== null && entries.includes(record.entry) && record.entry.component === record.wrapper) return
        if (record !== null) record = null
        const entry = entries.find((candidate) => candidate?.options?.key === 'user' && candidate.component !== undefined && candidate.component !== null)
        if (entry === undefined) return
        const original = entry.component
        // A normal function component: hooks always run before the branch, so
        // swapping between Official and InlineEditor keeps hook order valid.
        const Wrapper = function ConversationKitUserNode(props) {
          const edit = useSyncExternalStore(editStore.subscribe, editStore.get)
          const messageId = props.node?.data?.messageId
          if (edit !== null && clientActions !== null && translate !== null
            && edit.sessionId === props.sessionId && edit.messageId === messageId) {
            return h(InlineEditor, { key: edit.requestId, edit, actions: clientActions, t: translate })
          }
          return h(original, props)
        }
        record = { entry, original, wrapper: Wrapper }
        entry.component = Wrapper
        refreshConversationNodes(slots)
      }

      let unsubscribe
      try { unsubscribe = slots.subscribe?.('conversation.chat.node', ensure) } catch {}
      ensure()
      return () => {
        try { unsubscribe?.() } catch {}
        restore()
      }
    }

    // ---------------------------------------------------------------------
    // Client plugin entry
    // ---------------------------------------------------------------------

    return {
      // Pure, DOM-free helpers exported for node:test; the module loader
      // ignores properties other than inject/apply.
      __conversationKitTest: {
        EditVisibilityBuilder,
        createEditMarkerDefinition,
        isEditMarkerEvent,
        targetFromNode,
        targetByMessageId,
        stores: { deleteStore, editStore },
        components: { KitOverlay, DeleteDialog, InlineEditor, DeleteMenuItem, EditUserAction },
        dictionaries: { ZH, EN },
        getActions: () => clientActions,
        installUserNodeWrapper,
      },
      inject: ['connection', 'locale', 'slots', 'sessions', 'uiConversation', 'uiWorkspace'],
      apply(ctx) {
        const t = ctx.locale.bind(NS)
        translate = t
        ctx.effect(() => ctx.locale.register(NS, { zh: ZH, en: EN }), 'conversation-kit: locale dictionaries')

        // One original stylesheet, owned by the plugin lifetime.
        ctx.effect(() => {
          const style = document.createElement('style')
          style.dataset.plugin = 'dsh-conversation-kit'
          style.textContent = CSS
          document.head.appendChild(style)
          return () => { style.remove() }
        }, 'conversation-kit: stylesheet')

        const actions = {
          openDelete(sessionId, displayTitle) {
            const requestId = ++deleteRequestSeq
            deleteStore.set({
              requestId, sessionId, displayTitle: displayTitle ?? '',
              status: 'loading', preview: null, error: null, busy: false, noticeKey: null,
            })
            void api('session.preview', { sessionId }).then(
              (res) => {
                const current = deleteStore.get()
                if (current === null || current.requestId !== requestId) return
                deleteStore.set({ ...current, status: 'ready', preview: res.preview })
              },
              (error) => {
                const current = deleteStore.get()
                if (current === null || current.requestId !== requestId) return
                deleteStore.set({ ...current, status: 'error', error: { code: error.code, message: error.message } })
              },
            )
          },
          closeDelete() {
            const current = deleteStore.get()
            if (current === null || current.busy) return
            deleteStore.set(null)
          },
          async submitDelete() {
            const current = deleteStore.get()
            if (current === null || current.busy || current.status !== 'ready' || current.preview === null) return
            const preview = current.preview
            if (preview.running || preview.queued || preview.blockCode) return
            deleteStore.set({ ...current, busy: true, error: null })
            let preArchived = false
            let ui = null
            try {
              const shouldArchive = preview.live === true && preview.archived !== true && !preview.running && !preview.queued
              if (shouldArchive) {
                ui = ctx.get('uiWorkspace')
                if (ui === undefined || typeof ui.archiveSession !== 'function') {
                  throw new ApiError('ARCHIVE_FAILED', 'The Workspace navigation service is unavailable.')
                }
                try {
                  await ui.archiveSession(current.sessionId)
                } catch (error) {
                  throw new ApiError('ARCHIVE_FAILED', error instanceof Error ? error.message : String(error))
                }
                preArchived = true
              }
              // Always permanent. There is deliberately no recoverable mode.
              const response = await api('session.delete', {
                sessionId: current.sessionId,
                prior: { archivedBefore: preview.archived === true, pinnedBefore: preview.pinned === true },
              })
              const result = response.result ?? {}
              const pendingDeletion = result.pending === true
              const cacheWarning = result.cacheCleared === false
              const latest = deleteStore.get()
              if (latest !== null && latest.requestId === current.requestId) {
                if (pendingDeletion) deleteStore.set({ ...latest, busy: false, status: 'done', noticeKey: 'delete.pendingNotice' })
                else if (cacheWarning) deleteStore.set({ ...latest, busy: false, status: 'done', noticeKey: 'delete.cacheNotice' })
                else deleteStore.set(null)
              }
              if (editStore.get()?.sessionId === current.sessionId) editStore.set(null)
              void ctx.sessions.refresh().catch(() => {})
            } catch (error) {
              let rollbackFailed = false
              if (preArchived && ui !== null) {
                try { await ui.unarchiveSession(current.sessionId) } catch { rollbackFailed = true }
                if (!rollbackFailed && preview.pinned === true) {
                  try { await ui.pinSession(current.sessionId) } catch { rollbackFailed = true }
                }
              }
              const latest = deleteStore.get()
              if (latest !== null && latest.requestId === current.requestId) {
                deleteStore.set({
                  ...latest,
                  busy: false,
                  error: {
                    code: rollbackFailed ? 'ARCHIVE_ROLLBACK_FAILED' : (error.code ?? 'UNKNOWN'),
                    message: error instanceof Error ? error.message : String(error),
                  },
                })
              }
            }
          },
          openEdit({ sessionId, messageId, originalText }) {
            editStore.set({
              requestId: ++editRequestSeq,
              sessionId, messageId, originalText, draft: originalText,
              busy: false, error: null,
            })
          },
          closeEdit() {
            const current = editStore.get()
            if (current === null || current.busy) return
            editStore.set(null)
          },
          setEditDraft(text) {
            const current = editStore.get()
            if (current === null || current.busy) return
            editStore.set({ ...current, draft: String(text), error: null })
          },
          async submitEdit() {
            const current = editStore.get()
            if (current === null || current.busy) return
            const text = current.draft
            if (text.trim().length === 0) {
              editStore.set({ ...current, error: { code: 'INVALID_REQUEST', message: '' } })
              return
            }
            editStore.set({ ...current, busy: true, error: null })
            try {
              await api('message.edit', { sessionId: current.sessionId, messageId: current.messageId, text })
              if (editStore.get()?.requestId === current.requestId) editStore.set(null)
            } catch (error) {
              const latest = editStore.get()
              if (latest !== null && latest.requestId === current.requestId) {
                editStore.set({
                  ...latest,
                  busy: false,
                  error: {
                    code: error.code ?? 'UNKNOWN',
                    message: error instanceof Error ? error.message : String(error),
                    committed: error.committed === true,
                  },
                })
              }
            }
          },
        }
        clientActions = actions

        // Visibility seam first: marker definitions exist before the first builder runs.
        ctx.effect(() => ctx.uiConversation.events.register(createEditMarkerDefinition()), 'conversation-kit: edit marker definition')
        const disposeVisibility = installChatVisibility(ctx)
        ctx.effect(() => disposeVisibility, 'conversation-kit: hide replaced turns')
        // Inline editor seam: the official user renderer is wrapped, never replaced visually.
        ctx.effect(() => installUserNodeWrapper(ctx), 'conversation-kit: inline user editor')

        // Public extension seats. No sidebar footer entry: deletion is permanent
        // and there is no trash panel to open.
        ctx.slots.inject('sidebar.workspaces.session.menu.item', () => ctx.slots.register({
          name: 'sidebar.workspaces.session.menu.item',
          id: 'conversation-kit.delete',
          order: 900,
          locale: NS,
          inject: () => ({ actions }),
        }, DeleteMenuItem))

        ctx.slots.inject('conversation.chat.user-actions', () => ctx.slots.register({
          name: 'conversation.chat.user-actions',
          id: 'conversation-kit.edit',
          order: 120,
          locale: NS,
          inject: () => ({ actions }),
        }, EditUserAction))

        ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay',
          id: 'conversation-kit.overlay',
          order: 500,
          locale: NS,
          inject: () => ({ actions }),
        }, KitOverlay))

        ctx.effect(() => () => {
          if (clientActions === actions) clientActions = null
        }, 'conversation-kit: client actions cleanup')
      },
    }
  },
})
