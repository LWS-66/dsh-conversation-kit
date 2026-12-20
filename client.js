/**
 * DSH Conversation Kit — Client half.
 *
 * This module is loaded by the DSH browser module loader. It deliberately uses
 * only React and ReactDOM from the browser module table (no Harness client
 * package imports), registers original components into public UI slots, and
 * uses DSH theme tokens and locale dictionaries for all visible chrome.
 */
window.__ModuleLoader__.load({
  id: 'dsh-conversation-kit',
  factory(require) {
    const React = require('react')
    const {
      useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore,
    } = React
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
      'common.back': '返回',
      'common.untitled': '未命名会话',
      'common.retry': '重试',
      'common.unknownError': '发生了未预期的错误，请重试。',
      'menu.delete': '删除会话',
      'action.edit': '编辑并重新发送',
      'action.editBusy': '对话生成中，空闲后再编辑',
      'action.editGoal': '请先暂停或清除活跃 Goal，再编辑消息',
      'delete.confirmTitle': '移到回收站？',
      'delete.confirmDesc': '这条会话会从侧边栏消失，并移除它的工作区引用。之后可以在「会话回收站」里恢复。',
      'delete.permanentTitle': '永久删除这条会话？',
      'delete.permanentDesc': '这会删除会话日志、DSH 投影缓存和工作区引用。操作不可撤销，也不等同于安全擦除。',
      'delete.permanentExtra': '工作区文件、Git 历史、终端命令、附件、Goal 和计划不会被改动。',
      'delete.keepNote': '移入的会话会留在回收站，直到你恢复、永久删除，或启用的保留期限将其清理。',
      'delete.currentNote': '这是你当前查看的会话。移到回收站前会先关闭这个视图。',
      'delete.openNote': '这条会话还在其他视图中打开。移到回收站前会先关闭那个视图。',
      'delete.runningNote': '这条会话仍在生成回复。请先停止生成，再试一次。',
      'delete.queuedNote': '这条会话还有排队中的消息。请先等待它们完成或清空队列。',
      'delete.unsafeNote': '无法安全定位这条会话的存储位置，因此不能在这里删除；未改动任何内容。',
      'delete.fieldConversation': '会话',
      'delete.fieldWorkspace': '项目',
      'delete.fieldSize': '占用空间',
      'delete.fieldEvents': '事件数',
      'delete.fieldState': '状态',
      'delete.noWorkspace': '未分组',
      'delete.stateIdle': '空闲',
      'delete.stateRunning': '正在生成回复',
      'delete.stateQueued': '有排队消息',
      'delete.loading': '正在检查会话…',
      'delete.move': '移到回收站',
      'delete.moving': '正在移到回收站…',
      'delete.deleteForeverEllipsis': '永久删除…',
      'delete.deleteForever': '永久删除',
      'delete.deleting': '正在永久删除…',
      'errors.busy': '这条会话仍在工作。请先停止生成或等待空闲，再试一次。',
      'errors.inUse': '无法安全关闭这条会话的写入连接，未删除任何内容。请稍后重试。',
      'errors.notFound': '这条会话已经不存在了。',
      'errors.goalActive': '这条会话有关联的活跃 Goal。请先暂停或清除 Goal，再编辑消息。',
      'errors.unsupportedContent': '首版只能编辑纯文本消息；包含图片或附件的消息不会被修改。',
      'errors.messageNotFound': '这条消息已不在当前对话中，可能已经被替换或压缩。请重新进入该会话后再试。',
      'errors.messageNotEditable': '只能编辑你自己发送的普通用户消息。',
      'errors.editInProgress': '这条会话已有一条消息正在编辑，请稍后再试。',
      'errors.sessionNotLive': '这条会话当前没有打开。请先打开它，再试一次。',
      'errors.invalid': '修改后的消息不能为空，请检查后再试。',
      'errors.timeout': '编辑没有及时开始。对话未被改动；请稍后重试。',
      'errors.failed': '编辑未能完成，请稍后重试。',
      'errors.unknown': '操作没有完成，请稍后重试。',
      'errors.restoreConflict': '同 ID 的会话已经存在，或原会话目录被占用，所以这次没有恢复。',
      'errors.entryNotFound': '回收站条目已不存在。',
      'errors.editedNotSent': '旧对话已隐藏，但修改后的消息未能发出。新文本仍保留在会话里；请关闭弹窗，在输入框中重新发送。',
      'errors.archiveFailed': '删除前无法临时归档这条会话。请先停止运行中的工作或清空排队消息，再重试。',
      'errors.trashFailed': '无法把会话移到回收站，原会话未被删除。请稍后重试。',
      'errors.network': '无法连接 DSH Host，请检查连接后重试。',
      'errors.http': 'Host 返回了无法读取的响应，请稍后重试。',
      'errors.stale': '对话在编辑准备期间发生了变化；未改动任何内容，请重试。',
      'errors.sessionClosed': '会话在编辑完成前关闭了；如果已有改动，请重新打开会话检查。',
      'errors.restoreFailed': '恢复会话失败，回收站条目仍保留。请稍后重试。',
      'errors.invalidEntry': '回收站条目无效或已损坏，无法执行该操作。',
      'errors.unsafePath': '无法安全定位这条会话的存储位置，因此没有执行操作。请检查 DSH 日志与目录权限。',
      'errors.archiveRollbackFailed': '移动没有完成，而且撤销临时归档也失败了。请检查侧边栏，必要时手动取消归档。',
      'errors.invalidRequest': '请求参数无效，未执行操作。',
      'errors.notReady': '这条会话的日志尚未落盘，请稍后重试。',
      'trash.title': '会话回收站',
      'trash.short': '回收站',
      'trash.subtitle': '已删除的会话会保留在这里，直到你恢复或永久删除它们。',
      'trash.loading': '正在读取回收站…',
      'trash.emptyTitle': '回收站是空的',
      'trash.emptyBody': '删除的会话会出现在这里，可随时恢复。',
      'trash.total': '共 {size}',
      'trash.deletedAt': '删除于 {time}',
      'trash.ungrouped': '未分组',
      'trash.restore': '恢复',
      'trash.restoring': '正在恢复…',
      'trash.deleteForever': '永久删除',
      'trash.deleting': '正在删除…',
      'trash.emptyAction': '清空回收站',
      'trash.summary': '{count} 条会话 · {size}',
      'trash.confirmTitle': '永久删除？',
      'trash.confirmDesc': '「{title}」将从回收站永久移除，无法恢复。',
      'trash.emptyConfirmTitle': '清空回收站？',
      'trash.emptyConfirmDesc': '将永久删除回收站中的 {count} 条会话，无法恢复。',
      'trash.emptyConfirmAction': '清空回收站',
      'trash.corruptTitle': '损坏的回收站条目',
      'trash.corruptDesc': '它的清单位缺失或无效，只能移除，无法恢复。',
      'trash.removeEntry': '移除条目',
      'trash.loadFailed': '无法读取会话回收站：{message}',
      'trash.actionFailed': '操作没有完成：{message}',
      'trash.restorePartial': '会话已恢复，但有 {count} 项未能完全还原：',
      'trash.emptyPartial': '已永久删除 {removed} 条，但有 {count} 条未能删除：',
      'trash.moveCacheWarning': '会话已移出，但投影缓存可能仍有残留；请重启 DSH 或再次检查。',
      'trash.pendingSummary': '有 {count} 条会话已归档，将在下次启动 DSH 时完成删除：',
      'trash.pendingTrash': '完成移入回收站',
      'trash.pendingPermanent': '完成永久删除',
      'trash.retry': '重试',
      'trash.openFromDialog': '打开会话回收站',
      'toast.moved': '已移到回收站。',
      'toast.deletedForever': '会话已永久删除。',
      'toast.restored': '会话已恢复。',
      'toast.emptied': '回收站已清空（{count} 条）。',
      'toast.viewTrash': '查看回收站',
      'toast.edited': '消息已修改并重新发送。',
      'toast.restoredPartial': '会话已恢复，但有一些警告。',
      'toast.emptiedPartial': '回收站只清空了一部分，请查看详情。',
      'toast.movedCacheWarning': '会话已移出，但投影缓存可能有残留，请查看回收站提示。',
      'toast.deletionPending': '已归档；DSH 下次启动时会完成删除。',
      'edit.title': '编辑并重新发送',
      'edit.subtitle': '修改这条消息，并从这一点重新生成对话。',
      'edit.desc': '这条消息及其之后的内容会从当前会话和模型上下文中隐藏，再在同一会话内发送修改后的文本。会话 ID、标题和侧边栏位置保持不变。',
      'edit.warning': '文件、Git 历史、终端命令、附件、Goal 和计划不会被回滚。',
      'edit.label': '消息',
      'edit.placeholder': '输入修改后的消息…',
      'edit.hint': 'Ctrl/⌘+Enter 发送',
      'edit.limits': '仅支持已完成轮次中的纯文本用户消息；对话需空闲，且不能有活跃 Goal。',
      'edit.committedHint': '这段文字已保留在对话中。关闭弹窗后，请在输入框里重新发送。',
      'edit.save': '保存并重新发送',
      'edit.saving': '正在修改…',
      'edit.errorTitle': '没能完成这次编辑',
      'edit.committedTitle': '对话已改写，但消息未能发出',
      'footer.aria': '会话回收站（{count} 条会话）',
      'footer.emptyAria': '会话回收站，空',
    }

    const EN = {
      'common.close': 'Close',
      'common.cancel': 'Cancel',
      'common.back': 'Back',
      'common.untitled': 'Untitled conversation',
      'common.retry': 'Try again',
      'common.unknownError': 'Something unexpected went wrong. Try again.',
      'menu.delete': 'Delete conversation',
      'action.edit': 'Edit and resend',
      'action.editBusy': 'Wait until this conversation is idle to edit',
      'action.editGoal': 'Pause or clear the active Goal before editing',
      'delete.confirmTitle': 'Move to Trash?',
      'delete.confirmDesc': 'The conversation leaves the sidebar and its workspace references are removed. You can restore it from Conversation trash.',
      'delete.permanentTitle': 'Delete this conversation permanently?',
      'delete.permanentDesc': 'This removes the conversation log, DSH projection cache and workspace references. It cannot be undone, and it is not a secure erase.',
      'delete.permanentExtra': 'Workspace files, Git history, terminal commands, attachments, goals and plans are not changed.',
      'delete.keepNote': 'Moved conversations stay in the trash until you restore them, permanently delete them, or an enabled retention period removes them.',
      'delete.currentNote': 'This is the conversation you are viewing. Moving it to Trash closes this view first.',
      'delete.openNote': 'This conversation is still open in another view. Moving it to Trash closes that view first.',
      'delete.runningNote': 'This conversation is still generating. Stop it first, then try again.',
      'delete.queuedNote': 'This conversation has queued messages. Wait for them or clear the queue first.',
      'delete.unsafeNote': 'This conversation’s stored location could not be safely verified, so it cannot be deleted here. Nothing was changed.',
      'delete.fieldConversation': 'Conversation',
      'delete.fieldWorkspace': 'Project',
      'delete.fieldSize': 'Disk size',
      'delete.fieldEvents': 'Events',
      'delete.fieldState': 'State',
      'delete.noWorkspace': 'Ungrouped',
      'delete.stateIdle': 'Idle',
      'delete.stateRunning': 'Generating a reply',
      'delete.stateQueued': 'Messages queued',
      'delete.loading': 'Checking the conversation…',
      'delete.move': 'Move to Trash',
      'delete.moving': 'Moving to Trash…',
      'delete.deleteForeverEllipsis': 'Delete permanently…',
      'delete.deleteForever': 'Delete permanently',
      'delete.deleting': 'Deleting permanently…',
      'errors.busy': 'This conversation is still working. Stop or wait for it to become idle, then try again.',
      'errors.inUse': 'The conversation’s writer could not be closed safely; nothing was deleted. Try again.',
      'errors.notFound': 'This conversation no longer exists.',
      'errors.goalActive': 'An active Goal is attached to this conversation. Pause or clear it before editing a message.',
      'errors.unsupportedContent': 'This first version can only edit text-only messages; messages with images or files are left untouched.',
      'errors.messageNotFound': 'This message is no longer in the active conversation; it may already have been replaced or compacted. Reopen the conversation and try again.',
      'errors.messageNotEditable': 'Only an ordinary message you sent can be edited.',
      'errors.editInProgress': 'An edit is already being applied to this conversation. Wait for it to finish.',
      'errors.sessionNotLive': 'This conversation is not open right now. Open it and try again.',
      'errors.invalid': 'The edited message cannot be empty. Check it and try again.',
      'errors.timeout': 'The edit did not start in time. The conversation was left unchanged; try again in a moment.',
      'errors.failed': 'The edit could not be completed. Try again.',
      'errors.unknown': 'The action did not finish. Try again.',
      'errors.restoreConflict': 'A conversation with this id already exists, or its original folder is occupied, so nothing was restored.',
      'errors.entryNotFound': 'This trash entry no longer exists.',
      'errors.editedNotSent': 'The earlier conversation was hidden, but the edited message could not be sent. Your new text was kept in the conversation; close this dialog and send it again from the composer.',
      'errors.archiveFailed': 'The conversation could not be archived before deletion. Stop running work or clear queued messages, then try again.',
      'errors.trashFailed': 'The conversation could not be moved to Trash and was not deleted. Try again.',
      'errors.network': 'Could not reach the DSH Host. Check the connection and try again.',
      'errors.http': 'The Host returned an unreadable response. Try again in a moment.',
      'errors.stale': 'The conversation changed while the edit was being prepared. Nothing was changed; try again.',
      'errors.sessionClosed': 'The conversation closed before the edit finished. If it changed, reopen the conversation to check it.',
      'errors.restoreFailed': 'The conversation could not be restored; its trash entry remains. Try again.',
      'errors.invalidEntry': 'This trash entry is invalid or damaged and cannot complete that action.',
      'errors.unsafePath': 'The stored location could not be safely verified, so nothing was changed. Check DSH logs and directory permissions.',
      'errors.archiveRollbackFailed': 'The move did not finish and undoing the temporary archive also failed. Check the sidebar and unarchive it manually if needed.',
      'errors.invalidRequest': 'The request was not valid; nothing was changed.',
      'errors.notReady': 'This conversation’s log is not stored yet; try again in a moment.',
      'trash.title': 'Conversation trash',
      'trash.short': 'Trash',
      'trash.subtitle': 'Deleted conversations stay here until you restore them or delete them permanently.',
      'trash.loading': 'Loading trash…',
      'trash.emptyTitle': 'Trash is empty',
      'trash.emptyBody': 'Deleted conversations will appear here, ready to restore.',
      'trash.total': 'Total {size}',
      'trash.deletedAt': 'Deleted {time}',
      'trash.ungrouped': 'Ungrouped',
      'trash.restore': 'Restore',
      'trash.restoring': 'Restoring…',
      'trash.deleteForever': 'Delete permanently',
      'trash.deleting': 'Deleting…',
      'trash.emptyAction': 'Empty trash',
      'trash.summary': '{count} conversations · {size}',
      'trash.confirmTitle': 'Delete permanently?',
      'trash.confirmDesc': '“{title}” will be removed from the trash. This cannot be undone.',
      'trash.emptyConfirmTitle': 'Empty the trash?',
      'trash.emptyConfirmDesc': 'All {count} trashed conversations will be permanently removed. This cannot be undone.',
      'trash.emptyConfirmAction': 'Empty trash',
      'trash.corruptTitle': 'Damaged trash entry',
      'trash.corruptDesc': 'Its manifest is missing or invalid. It can only be removed, not restored.',
      'trash.removeEntry': 'Remove entry',
      'trash.loadFailed': 'Could not load Conversation trash: {message}',
      'trash.actionFailed': 'The action did not finish: {message}',
      'trash.restorePartial': 'Conversation restored, but {count} item(s) could not be fully restored:',
      'trash.emptyPartial': 'Permanently deleted {removed}, but {count} could not be removed:',
      'trash.moveCacheWarning': 'The conversation was moved, but a projection-cache record may remain; restart DSH or check again.',
      'trash.pendingSummary': '{count} archived conversation(s) are queued for deletion on the next DSH start:',
      'trash.pendingTrash': 'finish moving to Trash',
      'trash.pendingPermanent': 'finish permanent deletion',
      'trash.retry': 'Try again',
      'trash.openFromDialog': 'Open Conversation trash',
      'toast.moved': 'Moved to Trash.',
      'toast.deletedForever': 'Conversation permanently deleted.',
      'toast.restored': 'Conversation restored.',
      'toast.emptied': 'Trash emptied ({count} removed).',
      'toast.viewTrash': 'View trash',
      'toast.edited': 'Message edited and resent.',
      'toast.restoredPartial': 'Conversation restored with warnings.',
      'toast.emptiedPartial': 'The trash was only partly emptied; review the details.',
      'toast.movedCacheWarning': 'Conversation moved, but the projection cache may have a leftover record; check the Trash notice.',
      'toast.deletionPending': 'Archived; deletion will finish the next time DSH starts.',
      'edit.title': 'Edit and resend',
      'edit.subtitle': 'Change this message and regenerate the conversation from this point.',
      'edit.desc': 'This message and everything after it will be hidden from the conversation and from the model’s context. The edited text is sent again in the same conversation; its ID, title and sidebar position stay the same.',
      'edit.warning': 'Files, Git history, terminal commands, attachments, goals and plans are not rolled back.',
      'edit.label': 'Message',
      'edit.placeholder': 'Write your edited message…',
      'edit.hint': 'Ctrl/⌘+Enter to send',
      'edit.limits': 'Only text-only messages from completed turns; the conversation must be idle with no active Goal.',
      'edit.committedHint': 'This text was kept in the conversation. Close this dialog and send it again from the composer.',
      'edit.save': 'Save and resend',
      'edit.saving': 'Editing…',
      'edit.errorTitle': 'The edit could not be completed',
      'edit.committedTitle': 'Conversation changed, but the message was not sent',
      'footer.aria': 'Conversation trash ({count} conversations)',
      'footer.emptyAria': 'Conversation trash, empty',
    }

    // ---------------------------------------------------------------------
    // Styles — all colours are DSH theme-token aliases (with neutral fallbacks)
    // ---------------------------------------------------------------------

    const CSS = `
.ck-modal-root{pointer-events:auto;position:fixed;inset:0;z-index:1000;display:flex;align-items:center;justify-content:center;padding:max(24px,var(--dsh-frame-overlay-top,24px)) 24px;box-sizing:border-box;font-family:inherit;}
.ck-modal-mask{position:absolute;inset:var(--dsh-frame-chrome-top,0px) 0 0;background:var(--dsw-alias-bg-mask-1,rgba(0,0,0,.42));backdrop-filter:var(--dsw-mask-blur,blur(2px));}
.ck-modal{position:relative;z-index:1;box-sizing:border-box;display:flex;flex-direction:column;width:min(490px,100%);max-height:100%;border:0;border-radius:var(--dsw-radius-panel,16px);background:var(--dsw-alias-bg-layer-2,#202124);color:var(--dsw-alias-label-primary,#eee);box-shadow:var(--dsw-elevation-prominent,0 16px 48px rgba(0,0,0,.38));overflow:hidden;outline:none;}
.ck-modal-wide{width:min(760px,100%);}
.ck-modal-header{display:flex;align-items:flex-start;gap:12px;padding:22px 24px 10px;min-width:0;}
.ck-modal-heading{flex:1;min-width:0;}
.ck-modal-title{margin:0;font-size:17px;line-height:24px;font-weight:600;letter-spacing:-.01em;color:var(--dsw-alias-label-primary);}
.ck-modal-subtitle{margin:5px 0 0;font-size:13px;line-height:20px;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere;}
.ck-modal-body{display:flex;flex-direction:column;gap:14px;min-width:0;padding:6px 24px 0;overflow:auto;font-size:14px;line-height:22px;color:var(--dsw-alias-label-primary);}
.ck-modal-body p{margin:0;}
.ck-modal-footer{display:flex;align-items:center;justify-content:flex-end;flex-wrap:wrap;gap:8px;padding:20px 24px 24px;min-width:0;}
.ck-icon-btn{flex:none;display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;padding:0;border:none;border-radius:var(--dsw-radius-sm,6px);background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer;}
.ck-icon-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.14));}
.ck-icon-btn:disabled{opacity:.4;cursor:not-allowed;}
.ck-btn{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;gap:6px;height:36px;padding:0 14px;border:0.5px solid transparent;border-radius:var(--dsw-radius-md,8px);background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:14px;line-height:22px;cursor:pointer;white-space:nowrap;}
.ck-btn:disabled{opacity:.42;cursor:not-allowed;}
.ck-btn:focus-visible,.ck-icon-btn:focus-visible,.ck-edit-action:focus-visible,.ck-footer-action:focus-visible,.ck-menu-item:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,#4d8dff);outline-offset:2px;}
.ck-btn-sm{height:28px;padding:0 10px;font-size:12px;line-height:18px;border-radius:var(--dsw-radius-sm,6px);}
.ck-btn-primary{background:var(--dsw-alias-button-primary-fill,var(--dsw-alias-brand-primary,#3b78e7));color:var(--dsw-alias-label-primary-foreground,#fff);}
.ck-btn-primary:hover:not(:disabled){background:var(--dsw-alias-button-primary-hover,var(--dsw-alias-brand-primary,#3b78e7));}
.ck-btn-secondary{border:0.5px solid var(--dsw-alias-border-l2,rgba(127,127,127,.5));background:transparent;color:var(--dsw-alias-label-primary);}
.ck-btn-secondary:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.14));}
.ck-btn-danger{border:0.5px solid var(--dsw-alias-state-error-primary,#d64a43);background:transparent;color:var(--dsw-alias-state-error-primary,#d64a43);}
.ck-btn-danger:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover-danger,rgba(214,74,67,.12));}
.ck-btn-danger-solid{background:var(--dsw-alias-state-error-primary,#c53c36);color:var(--dsw-alias-label-primary-foreground,#fff);}
.ck-btn-danger-solid:hover:not(:disabled){filter:brightness(.94);}
.ck-meta-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px 16px;padding:12px 14px;border:0.5px solid var(--dsw-alias-border-l1,rgba(127,127,127,.22));border-radius:12px;background:var(--dsw-alias-bg-layer-1,rgba(127,127,127,.07));}
.ck-meta-cell{min-width:0;}
.ck-meta-label{font-size:11px;line-height:16px;letter-spacing:.02em;color:var(--dsw-alias-label-tertiary);}
.ck-meta-value{margin-top:2px;font-size:13px;line-height:19px;color:var(--dsw-alias-label-primary);overflow-wrap:anywhere;}
.ck-note{display:flex;align-items:flex-start;gap:8px;padding:10px 12px;border:0.5px solid var(--dsw-alias-border-l1,rgba(127,127,127,.22));border-radius:10px;background:var(--dsw-alias-bg-layer-1,rgba(127,127,127,.07));font-size:13px;line-height:20px;color:var(--dsw-alias-label-secondary);}
.ck-note svg{flex:none;margin-top:3px;}
.ck-note-warn{border-color:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#cf9a24) 36%,transparent);background:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#cf9a24) 10%,transparent);color:var(--dsw-alias-label-primary);}
.ck-note-danger{border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary,#d64a43) 40%,transparent);background:color-mix(in srgb,var(--dsw-alias-state-error-primary,#d64a43) 9%,transparent);color:var(--dsw-alias-label-primary);}
.ck-notice-detail{margin-top:4px;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary);white-space:pre-wrap;overflow-wrap:anywhere;}
.ck-error{padding:10px 12px;border:0.5px solid color-mix(in srgb,var(--dsw-alias-state-error-primary,#d64a43) 40%,transparent);border-radius:10px;background:color-mix(in srgb,var(--dsw-alias-state-error-primary,#d64a43) 10%,transparent);color:var(--dsw-alias-state-error-primary,#d64a43);font-size:13px;line-height:20px;overflow-wrap:anywhere;}
.ck-loading{display:flex;align-items:center;gap:10px;padding:12px 0 4px;color:var(--dsw-alias-label-secondary);font-size:13px;line-height:20px;}
.ck-spinner{width:16px;height:16px;flex:none;border-radius:50%;border:2px solid var(--dsw-alias-border-l2,rgba(127,127,127,.4));border-top-color:var(--dsw-alias-brand-primary,#4d8dff);animation:ck-spin .8s linear infinite;}
@keyframes ck-spin{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion:reduce){.ck-spinner{animation:none}}
.ck-field-label{display:block;font-size:13px;line-height:20px;font-weight:500;color:var(--dsw-alias-label-primary);margin-bottom:6px;}
.ck-textarea{box-sizing:border-box;display:block;width:100%;min-height:150px;max-height:42vh;resize:vertical;padding:11px 12px;border:0.5px solid var(--dsw-alias-border-l2,rgba(127,127,127,.45));border-radius:12px;background:var(--dsw-alias-bg-layer-1,rgba(127,127,127,.06));color:var(--dsw-alias-label-primary);font:inherit;font-size:14px;line-height:22px;outline:none;}
.ck-textarea::placeholder{color:var(--dsw-alias-label-tertiary);}
.ck-textarea:focus{border-color:var(--dsw-alias-brand-primary,#4d8dff);box-shadow:0 0 0 2px color-mix(in srgb,var(--dsw-alias-brand-primary,#4d8dff) 24%,transparent);}
.ck-textarea:disabled{opacity:.65;resize:none;}
.ck-field-hint{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:5px;font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary);}
.ck-trash-list{display:flex;flex-direction:column;gap:8px;}
.ck-trash-row{display:flex;align-items:flex-start;gap:12px;padding:12px;border:0.5px solid var(--dsw-alias-border-l1,rgba(127,127,127,.22));border-radius:12px;background:var(--dsw-alias-bg-layer-1,rgba(127,127,127,.06));}
.ck-trash-glyph{flex:none;display:inline-flex;align-items:center;justify-content:center;width:32px;height:32px;border-radius:10px;background:var(--dsw-alias-bg-layer-2,var(--dsw-alias-bg-base,#222));color:var(--dsw-alias-label-secondary);}
.ck-trash-main{flex:1;min-width:0;}
.ck-trash-title{font-size:14px;line-height:20px;font-weight:500;color:var(--dsw-alias-label-primary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.ck-trash-meta{display:flex;align-items:center;flex-wrap:wrap;gap:4px 10px;margin-top:4px;font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary);}
.ck-trash-actions{flex:none;display:flex;align-items:center;flex-wrap:wrap;justify-content:flex-end;gap:6px;max-width:44%;}
.ck-trash-footer-summary{flex:1;min-width:130px;font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary);}
.ck-empty{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;padding:36px 12px 30px;text-align:center;}
.ck-empty-glyph{display:inline-flex;align-items:center;justify-content:center;width:48px;height:48px;border-radius:14px;background:var(--dsw-alias-bg-layer-1,rgba(127,127,127,.08));color:var(--dsw-alias-label-tertiary);margin-bottom:2px;}
.ck-empty-title{font-size:15px;line-height:22px;font-weight:500;color:var(--dsw-alias-label-primary);}
.ck-empty-body{font-size:13px;line-height:20px;color:var(--dsw-alias-label-secondary);}
.ck-edit-action{display:inline-flex;align-items:center;justify-content:center;width:calc(28px + var(--dsh-content-font-delta,0px));height:calc(28px + var(--dsh-content-font-delta,0px));padding:6px;border:none;border-radius:var(--dsw-radius-sm,6px);background:transparent;color:var(--dsw-alias-label-tertiary);cursor:pointer;}
.ck-edit-action svg{width:calc(15px + var(--dsh-content-font-delta,0px));height:calc(15px + var(--dsh-content-font-delta,0px));}
.ck-edit-action:hover:not(:disabled):not([aria-disabled="true"]){background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.14));color:var(--dsw-alias-label-secondary);}
.ck-edit-action:disabled,.ck-edit-action[aria-disabled="true"]{opacity:.4;cursor:default;}
.ck-menu-item{display:flex;align-items:center;gap:6px;width:100%;min-height:34px;padding:6px 8px;border:none;border-radius:var(--dsw-radius-md,8px);background:transparent;cursor:pointer;font:inherit;font-size:13px;line-height:20px;color:var(--dsw-alias-label-primary);text-align:left;}
.ck-menu-item:hover,.ck-menu-item:focus-visible{background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.14));}
.ck-menu-item svg{flex:none;width:16px;height:16px;color:var(--dsw-alias-label-secondary);}
.ck-footer-action{display:inline-flex;align-items:center;gap:8px;flex:none;min-width:0;height:42px;padding:0 10px 0 8px;border:none;border-radius:12px;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:14px;line-height:20px;cursor:pointer;overflow:hidden;white-space:nowrap;box-sizing:border-box;}
.ck-footer-action[data-wide="false"]{width:36px;height:36px;padding:0;border-radius:50%;justify-content:center;gap:0;}
.ck-footer-action:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.14));}
.ck-footer-action svg{flex:none;}
.ck-footer-label{min-width:0;overflow:hidden;text-overflow:ellipsis;}
.ck-footer-count{flex:none;color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:16px;font-variant-numeric:tabular-nums;}
.ck-footer-dot{position:absolute;top:8px;right:8px;width:6px;height:6px;border-radius:50%;background:var(--dsw-alias-brand-primary,#4d8dff);}
.ck-toast{position:fixed;left:50%;bottom:28px;transform:translateX(-50%);z-index:1200;display:flex;align-items:center;gap:10px;max-width:min(520px,calc(100vw - 32px));padding:10px 12px 10px 14px;border:0.5px solid var(--dsw-alias-border-l2,rgba(127,127,127,.4));border-radius:12px;background:var(--dsw-alias-bg-overlay,#2a2c30);color:var(--dsw-alias-label-primary);box-shadow:var(--dsw-elevation-prominent,0 10px 30px rgba(0,0,0,.35));font-size:13px;line-height:20px;box-sizing:border-box;}
.ck-toast-text{min-width:0;overflow-wrap:anywhere;}
.ck-toast-action{border:none;background:transparent;padding:0;color:var(--dsw-alias-brand-primary,#6ba5ff);font:inherit;font-weight:500;cursor:pointer;white-space:nowrap;}
.ck-toast-close{width:24px;height:24px;}
[data-slot="sidebar.footer.action"]:has(.ck-footer-action){display:flex;align-items:center;width:100%;min-width:0;gap:2px;}
[data-slot="sidebar.footer.action"]:has(.ck-footer-action)>[data-slot-item]{min-width:0;flex:1 1 0;}
[data-slot="sidebar.footer.action"]:has(.ck-footer-action)>[data-slot-item]:has(.ck-footer-action){flex:0 0 auto;}
/* List entries are display:contents anchors; the real flex items are their first elements. */
[data-slot="sidebar.footer.action"]:has(.ck-footer-action)>[data-slot-item]:not(:has(.ck-footer-action))>div{flex:1 1 0;min-width:0;width:auto;}
@media (max-width:520px){.ck-meta-grid{grid-template-columns:1fr;}.ck-trash-row{flex-wrap:wrap;}.ck-trash-actions{max-width:none;width:100%;justify-content:flex-start;padding-left:44px;}.ck-modal-footer{padding:16px 20px 20px;}.ck-modal-body,.ck-modal-header{padding-left:20px;padding-right:20px;}.ck-trash-footer-summary{flex-basis:100%;}}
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
    const trashStore = createStore({
      open: false, loading: false, loaded: false, error: null,
      busy: null, confirm: null, notice: null, items: [], pending: [], totalBytes: 0, corrupt: 0,
    })
    const toastStore = createStore(null)

    let deleteRequestSeq = 0
    let editRequestSeq = 0
    let trashRefreshSeq = 0
    let toastSeq = 0
    let toastTimer

    function showToast({ key, vars, tone = 'info', action = null }) {
      const id = ++toastSeq
      if (toastTimer !== undefined) clearTimeout(toastTimer)
      toastStore.set({ id, key, vars, tone, action })
      toastTimer = setTimeout(() => {
        if (toastStore.get()?.id === id) toastStore.set(null)
      }, 5600)
    }

    function dismissToast() {
      if (toastTimer !== undefined) clearTimeout(toastTimer)
      toastTimer = undefined
      toastStore.set(null)
    }

    // ---------------------------------------------------------------------
    // Formatting and localized errors
    // ---------------------------------------------------------------------

    function formatSize(bytes) {
      if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) return '0 B'
      if (bytes < 1024) return `${String(Math.round(bytes))} B`
      const units = ['KiB', 'MiB', 'GiB']
      let value = bytes / 1024
      let index = 0
      while (value >= 1024 && index < units.length - 1) { value /= 1024; index += 1 }
      const digits = value >= 100 ? 0 : value >= 10 ? 1 : 2
      return `${value.toFixed(digits).replace(/\.0+$/, '')} ${units[index]}`
    }

    function formatDateTime(ms) {
      if (typeof ms !== 'number' || !Number.isFinite(ms)) return ''
      try {
        return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(ms))
      } catch {
        return new Date(ms).toLocaleString()
      }
    }

    function errorText(error, t, kind) {
      if (!error) return ''
      const code = typeof error === 'object' ? error.code : undefined
      if (code === 'NETWORK_ERROR') return t('errors.network')
      if (code === 'HTTP_ERROR') return t('errors.http')
      if (code === 'UNSAFE_SESSION_PATH' || code === 'SESSION_ID_MISMATCH') return t('errors.unsafePath')
      if (code === 'INVALID_ENTRY') return t('errors.invalidEntry')
      if (code === 'SESSION_NOT_MATERIALIZED') return t('errors.notReady')
      if (code === 'INVALID_SESSION_ID' || code === 'INVALID_REQUEST') return t('errors.invalidRequest')
      let key
      if (kind === 'edit') {
        switch (code) {
          case 'SESSION_BUSY': key = 'errors.busy'; break
          case 'GOAL_ACTIVE': key = 'errors.goalActive'; break
          case 'MESSAGE_NOT_FOUND': key = 'errors.messageNotFound'; break
          case 'MESSAGE_NOT_EDITABLE':
          case 'MESSAGE_NOT_EDITED_UNSUPPORTED': key = 'errors.messageNotEditable'; break
          case 'UNSUPPORTED_CONTENT': key = 'errors.unsupportedContent'; break
          case 'EDIT_IN_PROGRESS': key = 'errors.editInProgress'; break
          case 'SESSION_NOT_LIVE': key = 'errors.sessionNotLive'; break
          case 'INVALID_REQUEST': key = 'errors.invalid'; break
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
      } else if (kind === 'trash') {
        switch (code) {
          case 'RESTORE_CONFLICT': key = 'errors.restoreConflict'; break
          case 'RESTORE_FAILED': key = 'errors.restoreFailed'; break
          case 'ENTRY_NOT_FOUND': key = 'errors.entryNotFound'; break
          case 'INVALID_ENTRY': key = 'errors.invalidEntry'; break
          case 'SESSION_BUSY': key = 'errors.busy'; break
          case 'SESSION_IN_USE':
          case 'SESSION_WRITER_UNAVAILABLE': key = 'errors.inUse'; break
          default: break
        }
      } else if (kind === 'delete') {
        switch (code) {
          case 'SESSION_BUSY': key = 'errors.busy'; break
          case 'SESSION_IN_USE':
          case 'SESSION_WRITER_UNAVAILABLE': key = 'errors.inUse'; break
          case 'SESSION_NOT_FOUND': key = 'errors.notFound'; break
          case 'TRASH_FAILED': key = 'errors.trashFailed'; break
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
    // Icons
    // ---------------------------------------------------------------------

    function Svg({ size = 16, children, ...rest }) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': 'true', focusable: 'false', ...rest,
      }, children)
    }
    const TrashIcon = ({ size = 16 }) => h(Svg, { size },
      h('path', { d: 'M4 7h16' }), h('path', { d: 'M9 7V5.2c0-.66.54-1.2 1.2-1.2h3.6c.66 0 1.2.54 1.2 1.2V7' }),
      h('path', { d: 'M6.2 7l.8 11.2c.05.72.65 1.28 1.37 1.28h7.26c.72 0 1.32-.56 1.37-1.28L17.8 7' }),
      h('path', { d: 'M10 11v5M14 11v5' }))
    const PencilIcon = ({ size = 15 }) => h(Svg, { size },
      h('path', { d: 'M4 20h4l10.6-10.6a2.1 2.1 0 0 0-3-3L5 17v3z' }),
      h('path', { d: 'M13.8 8.2l3 3' }))
    const CloseIcon = ({ size = 16 }) => h(Svg, { size }, h('path', { d: 'M6 6l12 12M18 6L6 18' }))
    const RestoreIcon = ({ size = 16 }) => h(Svg, { size },
      h('path', { d: 'M4.5 9.5A7.8 7.8 0 1 1 6 17.6' }), h('path', { d: 'M4 4.5v5h5' }))
    const WarningIcon = ({ size = 16 }) => h(Svg, { size },
      h('path', { d: 'M12 4.2L3.3 19.2h17.4L12 4.2z' }), h('path', { d: 'M12 9.5v4.7' }), h('path', { d: 'M12 17.2h.01' }))
    const InboxIcon = ({ size = 22 }) => h(Svg, { size },
      h('path', { d: 'M4.5 7.5h15l1.5 6v6.2c0 .7-.56 1.3-1.3 1.3H5.3c-.74 0-1.3-.6-1.3-1.3v-6.2l.5-6z' }),
      h('path', { d: 'M4.5 13.5h4.2l1.2 2h4.2l1.2-2h4.2' }))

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
    // Reusable UI
    // ---------------------------------------------------------------------

    function Modal({ title, subtitle, onClose, busy = false, wide = false, children, footer, closeLabel, zIndex, inert = false }) {
      const titleId = useId()
      const bodyId = useId()
      const rootRef = useRef(null)
      const latest = useRef({ onClose, busy })
      latest.current = { onClose, busy }
      useEffect(() => {
        const root = rootRef.current
        if (root === null) return
        const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
        const target = root.querySelector('[data-autofocus]')
          ?? root.querySelector('textarea:not([disabled]), input:not([disabled]), button:not([disabled])')
        if (target instanceof HTMLElement) target.focus({ preventScroll: true })
        const onKeyDown = (event) => {
          const state = latest.current
          if (event.key === 'Escape') {
            event.stopPropagation()
            if (!state.busy) state.onClose()
            return
          }
          if (event.key !== 'Tab') return
          const focusable = [...root.querySelectorAll('button:not([disabled]), textarea:not([disabled]), input:not([disabled]), [href], [tabindex]:not([tabindex="-1"])')]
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
      }, [])
      return h('div', {
        ref: rootRef,
        className: 'ck-modal-root',
        style: zIndex === undefined ? undefined : { zIndex },
        inert: inert || undefined,
        'aria-hidden': inert ? 'true' : undefined,
        onMouseDown: (event) => { if (!event.target.closest?.('.ck-modal') && !latest.current.busy) latest.current.onClose() },
      },
        h('div', { className: 'ck-modal-mask', 'aria-hidden': 'true' }),
        h('div', { className: wide ? 'ck-modal ck-modal-wide' : 'ck-modal', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId, 'aria-describedby': bodyId, tabIndex: -1 },
          h('div', { className: 'ck-modal-header' },
            h('div', { className: 'ck-modal-heading' },
              h('h2', { id: titleId, className: 'ck-modal-title' }, title),
              subtitle ? h('p', { className: 'ck-modal-subtitle' }, subtitle) : null),
            h('button', { type: 'button', className: 'ck-icon-btn', 'aria-label': closeLabel, disabled: busy, onClick: () => latest.current.onClose() }, h(CloseIcon))),
          h('div', { className: 'ck-modal-body', id: bodyId }, children),
          footer ? h('div', { className: 'ck-modal-footer' }, footer) : null))
    }

    function Spinner() { return h('span', { className: 'ck-spinner', 'aria-hidden': 'true' }) }

    function ErrorBlock({ children }) {
      return h('div', { className: 'ck-error', role: 'alert' }, children)
    }

    function trashNoticeView(notice, t) {
      if (notice === null || notice === undefined) return null
      if (notice.kind === 'restore-warnings') {
        const warnings = Array.isArray(notice.warnings) ? notice.warnings : []
        return { text: t('trash.restorePartial', { count: warnings.length }), detail: warnings.join('\n') }
      }
      if (notice.kind === 'empty-partial') {
        const failed = Array.isArray(notice.failed) ? notice.failed : []
        return {
          text: t('trash.emptyPartial', { removed: notice.removed ?? 0, count: failed.length }),
          detail: failed.map((item) => `${String(item.entryId ?? '')}: ${String(item.message ?? '')}`).join('\n'),
        }
      }
      if (notice.kind === 'move-cache-warning') return { text: t('trash.moveCacheWarning'), detail: '' }
      return null
    }

    // ---------------------------------------------------------------------
    // Delete conversation dialog
    // ---------------------------------------------------------------------

    function DeleteDialog({ actions, t }) {
      const dialog = useSyncExternalStore(deleteStore.subscribe, deleteStore.get)
      if (dialog === null) return null
      const preview = dialog.preview
      const permanent = dialog.phase === 'permanent'
      const title = (preview?.title ?? '').trim() || dialog.displayTitle?.trim() || t('common.untitled')
      const workspace = preview?.workspace?.title?.trim() || t('delete.noWorkspace')
      const stateLabel = preview === null ? '' : preview.running ? t('delete.stateRunning') : preview.queued ? t('delete.stateQueued') : t('delete.stateIdle')
      const unsafe = preview?.blockCode === 'UNSAFE_SESSION_PATH'
      const canDelete = dialog.status === 'ready' && preview !== null && !preview.running && !preview.queued && !unsafe && !dialog.busy
      const busy = dialog.busy
      const error = dialog.error ? errorText(dialog.error, t, 'delete') : ''

      const body = []
      if (dialog.status === 'loading') {
        body.push(h('div', { className: 'ck-loading', role: 'status', key: 'loading' }, h(Spinner), t('delete.loading')))
      } else if (dialog.status === 'error') {
        body.push(h(ErrorBlock, { key: 'err' }, errorText(dialog.error, t, 'delete')))
      } else if (preview !== null) {
        if (!permanent) {
          body.push(h('p', { key: 'desc' }, t('delete.confirmDesc')))
          body.push(h('div', { className: 'ck-meta-grid', key: 'meta' },
            h('div', { className: 'ck-meta-cell' }, h('div', { className: 'ck-meta-label' }, t('delete.fieldConversation')), h('div', { className: 'ck-meta-value' }, title)),
            h('div', { className: 'ck-meta-cell' }, h('div', { className: 'ck-meta-label' }, t('delete.fieldWorkspace')), h('div', { className: 'ck-meta-value' }, workspace)),
            h('div', { className: 'ck-meta-cell' }, h('div', { className: 'ck-meta-label' }, t('delete.fieldSize')), h('div', { className: 'ck-meta-value' }, formatSize(preview.sizeBytes))),
            h('div', { className: 'ck-meta-cell' }, h('div', { className: 'ck-meta-label' }, t('delete.fieldState')), h('div', { className: 'ck-meta-value' }, stateLabel))))
          body.push(h('div', { className: 'ck-note', key: 'keep' }, h(RestoreIcon), h('span', null, t('delete.keepNote'))))
          if (preview.running) body.push(h('div', { className: 'ck-note ck-note-warn', key: 'running' }, h(WarningIcon), h('span', null, t('delete.runningNote'))))
          else if (preview.queued) body.push(h('div', { className: 'ck-note ck-note-warn', key: 'queued' }, h(WarningIcon), h('span', null, t('delete.queuedNote'))))
          else if (preview.live && actions.isCurrentSession(dialog.sessionId)) body.push(h('div', { className: 'ck-note ck-note-warn', key: 'current' }, h(WarningIcon), h('span', null, t('delete.currentNote'))))
          else if (preview.live) body.push(h('div', { className: 'ck-note ck-note-warn', key: 'open' }, h(WarningIcon), h('span', null, t('delete.openNote'))))
          if (unsafe) body.push(h('div', { className: 'ck-note ck-note-warn', key: 'unsafe' }, h(WarningIcon), h('span', null, t('delete.unsafeNote'))))
        } else {
          body.push(h('div', { className: 'ck-note ck-note-danger', key: 'perm' }, h(WarningIcon), h('span', null, t('delete.permanentDesc'))))
          body.push(h('div', { className: 'ck-note', key: 'extra' }, h(WarningIcon), h('span', null, t('delete.permanentExtra'))))
          body.push(h('div', { className: 'ck-meta-grid', key: 'meta' },
            h('div', { className: 'ck-meta-cell' }, h('div', { className: 'ck-meta-label' }, t('delete.fieldConversation')), h('div', { className: 'ck-meta-value' }, title)),
            h('div', { className: 'ck-meta-cell' }, h('div', { className: 'ck-meta-label' }, t('delete.fieldWorkspace')), h('div', { className: 'ck-meta-value' }, workspace))))
          if (preview.running) body.push(h('div', { className: 'ck-note ck-note-warn', key: 'running' }, h(WarningIcon), h('span', null, t('delete.runningNote'))))
          else if (preview.queued) body.push(h('div', { className: 'ck-note ck-note-warn', key: 'queued' }, h(WarningIcon), h('span', null, t('delete.queuedNote'))))
          if (unsafe) body.push(h('div', { className: 'ck-note ck-note-warn', key: 'unsafe' }, h(WarningIcon), h('span', null, t('delete.unsafeNote'))))
        }
        if (error) body.push(h(ErrorBlock, { key: 'error' }, error))
      }

      const footer = []
      if (dialog.status === 'loading') {
        footer.push(h('button', { type: 'button', className: 'ck-btn ck-btn-secondary', key: 'close', onClick: actions.closeDelete }, t('common.close')))
      } else if (dialog.status === 'error') {
        footer.push(h('button', { type: 'button', className: 'ck-btn ck-btn-secondary', key: 'close', onClick: actions.closeDelete }, t('common.close')))
        footer.push(h('button', { type: 'button', className: 'ck-btn ck-btn-primary', key: 'retry', 'data-autofocus': true, onClick: actions.retryDeletePreview }, t('common.retry')))
      } else if (!permanent) {
        footer.push(h('button', { type: 'button', className: 'ck-btn ck-btn-secondary', key: 'cancel', disabled: busy, onClick: actions.closeDelete }, t('common.cancel')))
        footer.push(h('button', { type: 'button', className: 'ck-btn ck-btn-danger', key: 'perm', disabled: !canDelete, onClick: () => actions.setDeletePhase('permanent') }, t('delete.deleteForeverEllipsis')))
        footer.push(h('button', { type: 'button', className: 'ck-btn ck-btn-primary', key: 'move', disabled: !canDelete, 'data-autofocus': true, onClick: actions.submitDelete }, busy ? t('delete.moving') : t('delete.move')))
      } else {
        footer.push(h('button', { type: 'button', className: 'ck-btn ck-btn-secondary', key: 'back', disabled: busy, 'data-autofocus': true, onClick: () => actions.setDeletePhase('confirm') }, t('common.back')))
        footer.push(h('button', { type: 'button', className: 'ck-btn ck-btn-danger-solid', key: 'perm', disabled: !canDelete, onClick: actions.submitDelete }, busy ? t('delete.deleting') : t('delete.deleteForever')))
      }

      return h(Modal, {
        key: dialog.status === 'ready' ? (permanent ? 'delete-permanent' : 'delete-confirm') : 'delete-pending',
        title: permanent ? t('delete.permanentTitle') : t('delete.confirmTitle'),
        subtitle: title,
        onClose: actions.closeDelete,
        busy,
        closeLabel: t('common.close'),
        footer,
      }, body)
    }

    // ---------------------------------------------------------------------
    // Conversation trash
    // ---------------------------------------------------------------------

    function TrashRow({ item, busy, actions, t }) {
      const isCorrupt = item.corrupt === true
      const busyHere = busy?.entryId === item.entryId
      const restoreBusy = busyHere && busy.kind === 'restore'
      const purgeBusy = busyHere && busy.kind === 'purge'
      const title = isCorrupt ? t('trash.corruptTitle') : (item.title?.trim() || t('common.untitled'))
      const workspace = isCorrupt ? '' : (item.workspace?.title?.trim() || t('trash.ungrouped'))
      return h('div', { className: 'ck-trash-row', 'data-trash-entry': item.entryId },
        h('div', { className: 'ck-trash-glyph' }, isCorrupt ? h(WarningIcon, { size: 17 }) : h(TrashIcon, { size: 17 })),
        h('div', { className: 'ck-trash-main' },
          h('div', { className: 'ck-trash-title', title }, title),
          isCorrupt
            ? h('div', { className: 'ck-trash-meta' }, h('span', null, t('trash.corruptDesc')))
            : h('div', { className: 'ck-trash-meta' },
              h('span', null, t('trash.deletedAt', { time: formatDateTime(item.deletedAtMs) })),
              h('span', null, workspace),
              h('span', null, formatSize(item.sizeBytes)))),
        h('div', { className: 'ck-trash-actions' },
          isCorrupt
            ? h('button', { type: 'button', className: 'ck-btn ck-btn-sm ck-btn-danger', disabled: busy !== null, onClick: () => actions.requestPurge(item.entryId, title) }, busyHere ? t('trash.deleting') : t('trash.removeEntry'))
            : [
              h('button', { type: 'button', key: 'restore', className: 'ck-btn ck-btn-sm ck-btn-primary', disabled: busy !== null, onClick: () => actions.restoreEntry(item.entryId) }, restoreBusy ? t('trash.restoring') : t('trash.restore')),
              h('button', { type: 'button', key: 'purge', className: 'ck-btn ck-btn-sm ck-btn-danger', disabled: busy !== null, onClick: () => actions.requestPurge(item.entryId, title) }, purgeBusy ? t('trash.deleting') : t('trash.deleteForever')),
            ]))
    }

    function TrashConfirm({ actions, t }) {
      const state = useSyncExternalStore(trashStore.subscribe, trashStore.get)
      if (!state.open || state.confirm === null) return null
      const confirm = state.confirm
      const busy = state.busy !== null
      const isPurge = confirm.kind === 'purge'
      const title = isPurge ? (confirm.title?.trim() || t('common.untitled')) : ''
      const body = isPurge
        ? h('p', null, t('trash.confirmDesc', { title }))
        : h('p', null, t('trash.emptyConfirmDesc', { count: state.items.length }))
      const footer = [
        h('button', { type: 'button', key: 'cancel', className: 'ck-btn ck-btn-secondary', disabled: busy, 'data-autofocus': true, onClick: actions.closeTrashConfirm }, t('common.cancel')),
        h('button', { type: 'button', key: 'ok', className: 'ck-btn ck-btn-danger-solid', disabled: busy, onClick: actions.confirmTrashAction }, busy ? t('trash.deleting') : (isPurge ? t('trash.deleteForever') : t('trash.emptyConfirmAction'))),
      ]
      return h(Modal, {
        title: isPurge ? t('trash.confirmTitle') : t('trash.emptyConfirmTitle'),
        subtitle: isPurge ? title : '',
        onClose: actions.closeTrashConfirm,
        busy,
        closeLabel: t('common.close'),
        zIndex: 1100,
        footer,
      }, body)
    }

    function TrashPanel({ actions, t }) {
      const state = useSyncExternalStore(trashStore.subscribe, trashStore.get)
      if (!state.open) return null
      const busy = state.busy !== null
      const body = []
      const notice = trashNoticeView(state.notice, t)
      if (notice !== null) {
        body.push(h('div', { key: 'notice', className: 'ck-note ck-note-warn', role: 'status' },
          h(WarningIcon),
          h('div', null,
            h('div', null, notice.text),
            notice.detail !== '' ? h('div', { className: 'ck-notice-detail' }, notice.detail) : null)))
      }
      if (state.error !== null) {
        const message = errorText(state.error, t, 'trash')
        body.push(h('div', { key: 'error', className: 'ck-error', role: 'alert' },
          h('div', null, message),
          h('div', { style: { marginTop: '8px' } }, h('button', { type: 'button', className: 'ck-btn ck-btn-sm ck-btn-secondary', onClick: actions.retryTrash }, t('trash.retry')))))
      }
      const pendingList = Array.isArray(state.pending) ? state.pending : []
      if (pendingList.length > 0) {
        body.push(h('div', { key: 'pending', className: 'ck-note ck-note-warn', role: 'status' },
          h(WarningIcon),
          h('div', null,
            h('div', null, t('trash.pendingSummary', { count: pendingList.length })),
            h('div', { className: 'ck-notice-detail' },
              pendingList.map((item) => `${item.title?.trim() || t('common.untitled')} — ${item.mode === 'permanent' ? t('trash.pendingPermanent') : t('trash.pendingTrash')}`).join('\n')))))
      }
      if (state.loading && state.items.length === 0) {
        body.push(h('div', { className: 'ck-loading', role: 'status', key: 'loading' }, h(Spinner), t('trash.loading')))
      } else if (state.loaded && state.items.length === 0 && pendingList.length === 0) {
        body.push(h('div', { className: 'ck-empty', key: 'empty' },
          h('div', { className: 'ck-empty-glyph' }, h(InboxIcon, { size: 24 })),
          h('div', { className: 'ck-empty-title' }, t('trash.emptyTitle')),
          h('div', { className: 'ck-empty-body' }, t('trash.emptyBody'))))
      } else if (state.items.length > 0) {
        body.push(h('div', { className: 'ck-trash-list', key: 'list' },
          state.items.map((item) => h(TrashRow, { key: item.entryId, item, busy: state.busy, actions, t }))))
      }
      const summary = t('trash.summary', { count: state.items.length, size: formatSize(state.totalBytes) })
      const footer = [
        h('div', { className: 'ck-trash-footer-summary', key: 'summary' }, summary),
        h('button', { type: 'button', key: 'empty', className: 'ck-btn ck-btn-danger', disabled: busy || state.items.length === 0, onClick: actions.requestEmptyTrash }, state.busy?.kind === 'empty' ? t('trash.deleting') : t('trash.emptyAction')),
        h('button', { type: 'button', key: 'close', className: 'ck-btn ck-btn-secondary', disabled: busy, onClick: actions.closeTrash }, t('common.close')),
      ]
      return h(React.Fragment, null,
        h(Modal, {
          title: t('trash.title'),
          subtitle: t('trash.subtitle'),
          onClose: actions.closeTrash,
          busy,
          wide: true,
          inert: state.confirm !== null,
          closeLabel: t('common.close'),
          footer,
        }, body),
        h(TrashConfirm, { actions, t }))
    }

    // ---------------------------------------------------------------------
    // Edit-and-resend dialog
    // ---------------------------------------------------------------------

    function EditDialog({ actions, t }) {
      const edit = useSyncExternalStore(editStore.subscribe, editStore.get)
      if (edit === null) return null
      const busy = edit.busy
      const committed = edit.error?.committed === true
      const canSave = !busy && !committed && edit.draft.trim().length > 0
      const error = edit.error ? errorText(edit.error, t, 'edit') : ''
      const body = [
        h('p', { key: 'desc' }, t('edit.desc')),
        h('div', { className: 'ck-note ck-note-warn', key: 'warning' }, h(WarningIcon), h('span', null, t('edit.warning'))),
        h('div', { className: 'ck-note', key: 'limits' }, h('span', null, t('edit.limits'))),
        h('div', { key: 'field' },
          h('label', { className: 'ck-field-label', htmlFor: 'ck-edit-textarea' }, t('edit.label')),
          h('textarea', {
            id: 'ck-edit-textarea',
            className: 'ck-textarea',
            'data-autofocus': true,
            value: edit.draft,
            rows: 7,
            maxLength: MAX_DRAFT_CHARS,
            placeholder: t('edit.placeholder'),
            disabled: busy,
            readOnly: committed,
            spellCheck: false,
            onChange: (event) => actions.setEditDraft(event.target.value),
            onFocus: (event) => {
              const length = event.currentTarget.value.length
              try { event.currentTarget.setSelectionRange(length, length) } catch {}
            },
            onKeyDown: (event) => {
              if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
                event.preventDefault()
                if (canSave) actions.submitEdit()
              }
            },
          }),
          h('div', { className: 'ck-field-hint' },
            h('span', null, committed ? t('edit.committedHint') : t('edit.hint')),
            h('span', null, `${String(edit.draft.length)} / ${String(MAX_DRAFT_CHARS)}`))),
      ]
      if (edit.error) {
        body.push(h('div', { className: 'ck-error', role: 'alert', key: 'error' },
          h('div', { style: { fontWeight: 500, marginBottom: '2px' } }, committed ? t('edit.committedTitle') : t('edit.errorTitle')),
          h('div', null, error)))
      }
      const footer = committed
        ? [h('button', { type: 'button', key: 'close', className: 'ck-btn ck-btn-primary', 'data-autofocus': true, onClick: actions.closeEdit }, t('common.close'))]
        : [
            h('button', { type: 'button', key: 'cancel', className: 'ck-btn ck-btn-secondary', disabled: busy, onClick: actions.closeEdit }, t('common.cancel')),
            h('button', { type: 'button', key: 'save', className: 'ck-btn ck-btn-primary', disabled: !canSave, onClick: actions.submitEdit }, busy ? t('edit.saving') : t('edit.save')),
          ]
      return h(Modal, {
        title: t('edit.title'),
        subtitle: t('edit.subtitle'),
        onClose: actions.closeEdit,
        busy,
        closeLabel: t('common.close'),
        footer,
      }, body)
    }

    // ---------------------------------------------------------------------
    // Toast + frame-wide overlay host
    // ---------------------------------------------------------------------

    function ToastHost({ t }) {
      const toast = useSyncExternalStore(toastStore.subscribe, toastStore.get)
      if (toast === null) return null
      return h('div', { className: 'ck-toast', role: 'status', 'aria-live': 'polite', 'data-tone': toast.tone },
        h('span', { className: 'ck-toast-text' }, t(toast.key, toast.vars ?? {})),
        toast.action ? h('button', { type: 'button', className: 'ck-toast-action', onClick: () => { const action = toast.action; dismissToast(); action.onClick() } }, t(toast.action.labelKey)) : null,
        h('button', { type: 'button', className: 'ck-icon-btn ck-toast-close', 'aria-label': t('common.close'), onClick: dismissToast }, h(CloseIcon, { size: 14 })))
    }

    function KitOverlay({ actions, t }) {
      const trash = useSyncExternalStore(trashStore.subscribe, trashStore.get)
      const dialog = useSyncExternalStore(deleteStore.subscribe, deleteStore.get)
      const edit = useSyncExternalStore(editStore.subscribe, editStore.get)
      return h(React.Fragment, null,
        trash.open ? h(TrashPanel, { actions, t }) : dialog !== null ? h(DeleteDialog, { actions, t }) : edit !== null ? h(EditDialog, { actions, t }) : null,
        h(ToastHost, { t }))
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
      }, h(TrashIcon), h('span', null, t('menu.delete')))
    }

    function TrashFooterAction({ wide, actions, t }) {
      const count = useSyncExternalStore(trashStore.subscribe, () => {
        const state = trashStore.get()
        return (state.items?.length ?? 0) + (state.pending?.length ?? 0)
      })
      const label = count > 0 ? t('footer.aria', { count }) : t('footer.emptyAria')
      return h('button', {
        type: 'button',
        className: 'ck-footer-action',
        'data-wide': wide ? 'true' : 'false',
        'data-conversation-kit-action': 'open-trash',
        'aria-label': label,
        title: label,
        onClick: actions.openTrash,
      },
        h('span', { style: { position: 'relative', display: 'inline-flex' }, 'aria-hidden': 'true' },
          h(TrashIcon, { size: wide ? 16 : 18 }),
          !wide && count > 0 ? h('span', { className: 'ck-footer-dot' }) : null),
        wide ? h('span', { className: 'ck-footer-label' }, t('trash.short')) : null,
        wide && count > 0 ? h('span', { className: 'ck-footer-count' }, String(count)) : null)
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
        stores: { deleteStore, editStore, trashStore, toastStore },
        components: { KitOverlay, DeleteDialog, EditDialog, TrashPanel, TrashFooterAction, DeleteMenuItem, EditUserAction },
        dictionaries: { ZH, EN },
        dismissToast,
      },
      inject: ['connection', 'locale', 'slots', 'sessions', 'uiConversation', 'uiWorkspace'],
      apply(ctx) {
        const t = ctx.locale.bind(NS)
        ctx.effect(() => ctx.locale.register(NS, { zh: ZH, en: EN }), 'conversation-kit: locale dictionaries')

        // Inject one original stylesheet and own its lifetime with the plugin context.
        ctx.effect(() => {
          const style = document.createElement('style')
          style.dataset.plugin = 'dsh-conversation-kit'
          style.textContent = CSS
          document.head.appendChild(style)
          return () => { style.remove() }
        }, 'conversation-kit: stylesheet')

        // Keep the trash count queryable from the sidebar footer without polling.
        void (async () => {
          try {
            const res = await api('trash.list', {})
            trashStore.set({ ...trashStore.get(), items: res.items ?? [], totalBytes: res.totalBytes ?? 0, corrupt: res.corrupt ?? 0, loaded: true })
          } catch {}
        })()

        const actions = {
          isCurrentSession(sessionId) {
            try {
              return [...document.querySelectorAll('[data-conversation-session]')]
                .some((element) => element.getAttribute('data-conversation-session') === sessionId)
            } catch { return false }
          },
          openDelete(sessionId, displayTitle) {
            const requestId = ++deleteRequestSeq
            deleteStore.set({ requestId, sessionId, displayTitle: displayTitle ?? '', status: 'loading', preview: null, phase: 'confirm', busy: false, error: null })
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
          retryDeletePreview() {
            const current = deleteStore.get()
            if (current === null || current.busy) return
            actions.openDelete(current.sessionId, current.displayTitle)
          },
          setDeletePhase(phase) {
            const current = deleteStore.get()
            if (current === null || current.busy || current.status !== 'ready') return
            deleteStore.set({ ...current, phase, error: null })
          },
          async submitDelete() {
            const current = deleteStore.get()
            if (current === null || current.busy || current.status !== 'ready' || current.preview === null) return
            if (current.preview.running || current.preview.queued || current.preview.blockCode === 'UNSAFE_SESSION_PATH') return
            const permanent = current.phase === 'permanent'
            deleteStore.set({ ...current, busy: true, error: null })
            let preArchived = false
            let ui = null
            try {
              const shouldArchive = current.preview.live === true
                && current.preview.archived !== true
                && !current.preview.running
                && !current.preview.queued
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
              const response = await api('session.trash', {
                sessionId: current.sessionId,
                permanent,
                prior: { archivedBefore: current.preview.archived === true, pinnedBefore: current.preview.pinned === true },
              })
              const pendingDeletion = response.result?.pending === true
              const cacheWarning = response.result?.cacheCleared === false
              deleteStore.set(null)
              if (pendingDeletion) {
                trashStore.set({ ...trashStore.get(), notice: null })
                showToast({
                  key: 'toast.deletionPending',
                  tone: 'warning',
                  action: { labelKey: 'toast.viewTrash', onClick: actions.openTrash },
                })
              } else if (cacheWarning) {
                trashStore.set({ ...trashStore.get(), notice: { kind: 'move-cache-warning' } })
                showToast({
                  key: 'toast.movedCacheWarning',
                  tone: 'warning',
                  action: permanent ? null : { labelKey: 'toast.viewTrash', onClick: actions.openTrash },
                })
              } else {
                trashStore.set({ ...trashStore.get(), notice: null })
                showToast({
                  key: permanent ? 'toast.deletedForever' : 'toast.moved',
                  tone: 'success',
                  action: permanent ? null : { labelKey: 'toast.viewTrash', onClick: actions.openTrash },
                })
              }
              void refreshTrash()
              void ctx.sessions.refresh().catch(() => {})
            } catch (error) {
              let rollbackFailed = false
              if (preArchived && ui !== null) {
                try { await ui.unarchiveSession(current.sessionId) } catch { rollbackFailed = true }
                if (!rollbackFailed && current.preview.pinned === true) {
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
              editStore.set(null)
              showToast({ key: 'toast.edited', tone: 'success' })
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
          openTrash() {
            const current = trashStore.get()
            const firstOpen = !current.loaded
            trashStore.set({ ...current, open: true, confirm: null, error: null, loading: firstOpen || current.loading })
            void refreshTrash({ loading: firstOpen, sweep: true })
          },
          closeTrash() {
            const current = trashStore.get()
            if (current.busy !== null) return
            trashStore.set({ ...current, open: false, confirm: null, error: null, notice: null })
          },
          retryTrash() {
            const current = trashStore.get()
            trashStore.set({ ...current, error: null, loading: true })
            void refreshTrash({ loading: true, sweep: true })
          },
          requestPurge(entryId, title) {
            const current = trashStore.get()
            if (current.busy !== null || current.confirm !== null) return
            trashStore.set({ ...current, confirm: { kind: 'purge', entryId, title: title ?? '' } })
          },
          requestEmptyTrash() {
            const current = trashStore.get()
            if (current.busy !== null || current.confirm !== null || current.items.length === 0) return
            trashStore.set({ ...current, confirm: { kind: 'empty' } })
          },
          closeTrashConfirm() {
            const current = trashStore.get()
            if (current.busy !== null) return
            trashStore.set({ ...current, confirm: null })
          },
          async restoreEntry(entryId) {
            const current = trashStore.get()
            if (current.busy !== null) return
            trashStore.set({ ...current, busy: { kind: 'restore', entryId }, error: null })
            try {
              const response = await api('trash.restore', { entryId })
              const warnings = Array.isArray(response.result?.warnings)
                ? response.result.warnings.filter((warning) => typeof warning === 'string' && warning.trim() !== '')
                : []
              if (warnings.length > 0) {
                trashStore.set({ ...trashStore.get(), busy: null, error: null, notice: { kind: 'restore-warnings', warnings } })
                showToast({ key: 'toast.restoredPartial', tone: 'warning' })
              } else {
                trashStore.set({ ...trashStore.get(), busy: null, error: null, notice: null })
                showToast({ key: 'toast.restored', tone: 'success' })
              }
              void refreshTrash()
              void ctx.sessions.refresh().catch(() => {})
            } catch (error) {
              trashStore.set({ ...trashStore.get(), busy: null, error: { code: error.code, message: error instanceof Error ? error.message : String(error) } })
            }
          },
          async confirmTrashAction() {
            const current = trashStore.get()
            if (current.confirm === null || current.busy !== null) return
            const confirm = current.confirm
            const busy = confirm.kind === 'empty' ? { kind: 'empty' } : { kind: 'purge', entryId: confirm.entryId }
            trashStore.set({ ...current, confirm: null, busy, error: null })
            try {
              if (confirm.kind === 'empty') {
                const res = await api('trash.empty', {})
                const result = res.result ?? {}
                const failed = Array.isArray(result.failed) ? result.failed : []
                if (failed.length > 0) {
                  trashStore.set({
                    ...trashStore.get(), busy: null, error: null,
                    notice: { kind: 'empty-partial', removed: result.removed ?? 0, failed },
                  })
                  showToast({ key: 'toast.emptiedPartial', tone: 'warning' })
                } else {
                  trashStore.set({ ...trashStore.get(), busy: null, error: null, notice: null })
                  showToast({ key: 'toast.emptied', vars: { count: result.removed ?? 0 }, tone: 'success' })
                }
              } else {
                await api('trash.purge', { entryId: confirm.entryId })
                trashStore.set({ ...trashStore.get(), busy: null, error: null, notice: null })
                showToast({ key: 'toast.deletedForever', tone: 'success' })
              }
              void refreshTrash()
              void ctx.sessions.refresh().catch(() => {})
            } catch (error) {
              trashStore.set({ ...trashStore.get(), busy: null, error: { code: error.code, message: error instanceof Error ? error.message : String(error) } })
            }
          },
        }

        async function refreshTrash({ loading = false, sweep = false } = {}) {
          const seq = ++trashRefreshSeq
          const current = trashStore.get()
          if (loading) trashStore.set({ ...current, loading: true, error: null })
          try {
            const res = await api('trash.list', sweep ? { sweep: true } : {})
            if (seq !== trashRefreshSeq) return
            trashStore.set({
              ...trashStore.get(),
              items: Array.isArray(res.items) ? res.items : [],
              pending: Array.isArray(res.pending) ? res.pending : [],
              totalBytes: typeof res.totalBytes === 'number' ? res.totalBytes : 0,
              corrupt: typeof res.corrupt === 'number' ? res.corrupt : 0,
              loaded: true, loading: false, error: null,
            })
          } catch (error) {
            if (seq !== trashRefreshSeq) return
            trashStore.set({
              ...trashStore.get(),
              loading: false,
              error: { code: error.code ?? 'UNKNOWN', message: error instanceof Error ? error.message : String(error) },
            })
          }
        }

        // Visibility seam first: marker definitions exist before the first builder runs.
        ctx.effect(() => ctx.uiConversation.events.register(createEditMarkerDefinition()), 'conversation-kit: edit marker definition')
        const disposeVisibility = installChatVisibility(ctx)
        ctx.effect(() => disposeVisibility, 'conversation-kit: hide replaced turns')
        ctx.on('connection/reset', () => { void refreshTrash() })

        // Public extension seats.
        ctx.slots.inject('sidebar.workspaces.session.menu.item', () => ctx.slots.register({
          name: 'sidebar.workspaces.session.menu.item',
          id: 'conversation-kit.delete',
          order: 900,
          locale: NS,
          inject: () => ({ actions }),
        }, DeleteMenuItem))

        ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({
          name: 'sidebar.footer.action',
          id: 'conversation-kit.trash',
          order: 100,
          locale: NS,
          inject: () => ({ actions }),
        }, TrashFooterAction))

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
          if (toastTimer !== undefined) clearTimeout(toastTimer)
          toastStore.set(null)
        }, 'conversation-kit: toast cleanup')
      },
    }
  },
})
