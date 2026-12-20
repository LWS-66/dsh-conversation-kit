# Changelog

All notable changes to DSH Conversation Kit are documented here. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions
follow [Semantic Versioning](https://semver.org/).

## [0.1.0] — 2026-12-20

First public-review candidate. Verified against DeepSeek Harness Desktop
**0.3.0-rc.4** only.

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
  - Serialized trash mutations, path/realpath/symlink containment checks and
    strict manifest validation.
- In-place **Edit and resend** for a sent, text-only user message:
  - Pencil action in the official user-message actions row; opens a prefilled,
    accessible editor with the files/Git/commands warning.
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
- A conversation with running/queued work cannot be moved to Trash. A
  conversation still retained by a view is first closed/archived through DSH’s
  own archive/navigation path and asked to release its session; if it is still
  held after a bounded wait, trashing is refused and the temporary archive is
  rolled back. That Client→Host live-release path is not desktop-click verified.
