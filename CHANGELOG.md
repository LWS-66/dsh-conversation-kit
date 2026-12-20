# Changelog

All notable changes to DSH Conversation Kit are documented here. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions
follow [Semantic Versioning](https://semver.org/).

## [0.1.0] — 2026-12-20

First public release. Verified against DeepSeek Harness Desktop
**0.3.0-rc.4** only. Repository: <https://github.com/LWS-66/dsh-conversation-kit>.
npm: <https://www.npmjs.com/package/dsh-conversation-kit>.

### Added

- Recoverable conversation deletion:
  - **Delete conversation** in a sidebar conversation’s `⋯` menu, with a
    confirmation dialog showing title, project, size, state and safety notes.
  - **Move to Trash** with a durable manifest and atomic staging-folder move.
  - **Delete permanently** from the confirmation dialog (second confirmation)
    and for individual trash entries.
  - **Conversation trash** panel opened from the sidebar footer: restore,
    delete permanently, empty trash, damaged-entry removal and refresh/retry.
  - Restores the original project membership and relative order, plus archived
    and pinned flags captured at deletion time.
  - Removes Workspace membership, archive/pin references, the DSH projection
    cache record and the Client list entry when a conversation moves to trash.
  - Optional `trashRetentionDays` (`0` = off by default) for automatic permanent
    cleanup at startup or when the trash is opened.
  - Deletes conversations opened during the current Host process: after
    archiving and flushing, the persistence writer is closed and awaited, the
    live Agent entry and Session store entry are removed, and only then is the
    log moved. If the rc.4 writer/lifecycle seams are unavailable, the
    conversation stays archived and a durable `pending.json` record completes
    deletion on the next Host start; Conversation trash lists those pending
    sessions instead of reporting success.
  - Serialized trash mutations, path/realpath/symlink containment checks and
    strict manifest validation.
- In-place **Edit and resend** for a sent, text-only user message:
  - Pencil action in the official user-message actions row; opens a compact,
    focused, prefilled editor. `Enter` (or `Ctrl/⌘+Enter`) saves and resends,
    `Shift+Enter` inserts a newline, `Esc` cancels. A single short line below
    the field says files, commands, attachments, Goals and plans are not rolled
    back.
  - Hides the target message and every later turn from the current Chat view
    and the model context by appending an empty `system/message` surface
    replacement inside the next loop step. The session id, title, project
    position and turn numbering stay unchanged — no fork, no new session.
  - Appends the edited text as the new user message, starts a new request
    series and preserves the native system prompt rebuild.
  - Durable hidden cuts derived from the append-only log, so replaced turns
    stay hidden after reload, reconnect and paging.
  - Safe preflight: idle agent, empty inbox, completed target turn, no active
    Goal, ordinary opening prompt, text-only content. Rejections write no
    session events.
  - Per-conversation operation ownership and a bounded timeout; one edit at a
    time.
- Public-quality package scaffolding:
  - English and Simplified Chinese plugin metadata, UI dictionaries and README.
  - Original icon and single-image detail illustration.
  - `engines.dsh` compatibility declaration and Node version floor.
  - Automated tests against the real DSH 0.3.0-rc.4 agent loop, real JSONL
    session persistence, the real workspace-registry surface and React DOM.
  - GitHub Actions CI, MIT license, security notes and changelog.
  - Real DSH Desktop screenshots (Chinese locale) for the compact edit dialog,
    Move-to-Trash confirmation and Conversation trash panel under
    `docs/screenshots/`.

### Fixed

- Deleting a conversation that had been opened in the current Host could time
  out with “still open in a view” and leave no trash entry. DSH 0.3.0-rc.4 keeps
  a resumed Agent alive for the lifetime of the Host even after Client views
  are closed or archived, so waiting for `ctx.sessions.get(id)` /
  `ctx.agents.get(id)` to disappear could never succeed. The deletion flow now
  does not use Agent disposal as a precondition; it closes the writer safely
  and fences the live registrations, with an archive+pending fallback.
- Removed the misleading “still open in another view” reminder from the delete
  confirmation. A live Host Agent means the conversation was opened in this
  Host at some point; it does not prove that another view is open. Idle
  conversations can be deleted directly; only running or queued work disables
  the destructive actions and shows its own warning. The confirmation text and
  action buttons are sufficient.
- Simplified the edit dialog: removed the subtitle, multi-sentence explanation
  and stacked warning/limits boxes, switched to Enter-to-save with
  Shift+Enter newline, and kept one concise non-rollback note below the
  focused editor.
- Removed the redundant “Message edited and resent” success toast after an
  edit; the updated message and the regenerated reply are visible in place.
- Removed success toasts after moving a conversation to Trash, permanent
  deletion, purging a trash entry and emptying the trash. The sidebar and the
  trash list show the result directly; warning/partial/deferred-outcome toasts
  remain because they explain something that is not a clean success.

### Known limitations

- Only DSH Desktop **0.3.0-rc.4** has been tested. The plugin uses rc.4
  internals (private Chat view builder wrapper for hiding replaced turns, a
  deprecated pre-request hook, the projection-cache table field). Newer DSH
  releases may need updates.
- **Edit** supports only ordinary text-only user messages that opened a
  completed turn. Images, files, steering messages, active Goal conversations
  and in-flight turns are refused. Attachments are not re-sent.
- **Edit** never rolls back workspace files, Git history, terminal commands,
  attachments, goals, plans, todos or other side effects. It changes
  conversation history only.
- Raw-log aggregates (global usage/statistics, exports and audit views) may
  still include hidden turns because DSH projects them from the append-only
  log; the current view, Turn navigation and model context do not.
- If an edited turn is committed and the model request then fails before the
  new message is admitted, the old context stays hidden and the new text is
  appended after the turn ends; the failure is reported honestly rather than
  silently restoring an unrecoverable surface.
- **Permanent deletion** is a logical removal of DSH-owned session files and
  references. It is not forensic secure erasure and does not touch workspace
  files, Git, shared attachments or backups made outside DSH.
- Automatic retention cleanup is opt-in and irreversible once enabled.
- A conversation with running/queued work cannot be moved to Trash; it returns
  `SESSION_BUSY` without touching files. A conversation that is still retained
  by a view is first closed/archived through DSH’s official archive/navigation
  path; after that the Host closes the writer and fences the Agent/Session
  registrations. That real-window Client→Host click path is not
  desktop-click verified.
- Live-conversation deletion relies on private rc.4 persistence/Agent/Session
  seams (feature-detected): `sessionPersistence.tracker` writer bookkeeping,
  `agents.store`/`detachEntered`, and `sessions.store`/`entry.detach`. If they
  are unavailable or writer close fails, deletion is deferred to the next Host
  start via `pending.json` (archived first). Pending items have no separate
  cancel button.
- The old Agent shell may stay owned by the DSH AgentLoop until Host shutdown
  (DSH exposes no public synchronous destroy path). It is evicted from the
  registry and Session store and its writer is closed, so it cannot write or be
  reopened; it is gone after restart.
