# DSH Conversation Kit (`dsh-conversation-kit`)

[![CI](https://github.com/LWS-66/dsh-conversation-kit/actions/workflows/ci.yml/badge.svg)](https://github.com/LWS-66/dsh-conversation-kit/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/dsh-conversation-kit.svg?color=cb3837)](https://www.npmjs.com/package/dsh-conversation-kit)

Two missing conversation tools for DeepSeek Harness: a **recoverable conversation trash** and **in-place editing of a sent message with regeneration in the same session**.

[中文](README.zh.md) · [Changelog](CHANGELOG.md) · [Security notes](SECURITY.md) · [Third-party notices](NOTICE.md)

> **Status: 0.1.0 — public release.** Verified only against DSH Desktop **0.3.0-rc.4**. Source: [LWS-66/dsh-conversation-kit](https://github.com/LWS-66/dsh-conversation-kit) · npm: [`dsh-conversation-kit@0.1.0`](https://www.npmjs.com/package/dsh-conversation-kit). Report issues at [GitHub Issues](https://github.com/LWS-66/dsh-conversation-kit/issues).

![Feature illustration: a conversation moved to a recoverable trash and a sent message edited in place](docs/preview.svg)

## What it does

| Capability | Where | Result |
| --- | --- | --- |
| Move to Trash | A conversation’s `⋯` menu → **Delete conversation** → **Move to Trash** | Removes the row from the sidebar, workspace references and projection cache; the whole original session directory stays recoverable under `$DSH_HOME/trash/dsh-conversation-kit/sessions/`. |
| Permanent delete | **Delete conversation** → **Delete permanently…** → confirm **Delete permanently** | Removes the log, trash entry, DSH references and projection cache. Cannot be undone. |
| Conversation trash | **Trash** (with count) at the sidebar foot | Restore, permanently delete one entry, empty the trash, or remove a damaged entry. |
| Edit and resend | Pencil beside a sent user message → edit the prefilled text directly → **Save and resend** (or `Enter`) | Hides that message and every later turn from the active view and model context, then sends the edited text as a new message in the same session. **Same session id, title and sidebar position — no fork.** |

The confirmed plan also includes the **official experimental sidechat** package. It is installed separately in this environment (`@deepseek-ai/dsh-client-ui-sidechat@0.3.0-rc.4`, exactly matching DSH). It is not part of this repository and has not been rewritten; it provides `/side`, `Ctrl+Alt+S`, right-sidebar tabs, selection actions and the source session’s **Side conversations** section. See [Official sidechat](#official-sidechat).

## Screenshots — real DSH Desktop UI

Captured from the installed 0.1.0 build in a real DSH Desktop 0.3.0-rc.4 window on 2026-12-20 (Chinese locale; disposable demo conversation only; cropped to the plugin UI). `docs/preview*.svg` remains the explanatory illustration used by the plugin detail page.

**Edit and resend — focused compact editor**

![Edit dialog](docs/screenshots/edit-dialog.png)

**Move to Trash — confirmation**

![Delete confirmation](docs/screenshots/delete-confirm.png)

**Conversation trash — restore, delete permanently, empty trash**

![Conversation trash](docs/screenshots/trash-panel.png)

## Compatibility — read first

| Item | Value |
| --- | --- |
| DSH actually verified | Desktop **0.3.0-rc.4** (`engines.dsh`: `>=0.3.0-rc.4 <0.4.0-0`) |
| Node.js | `>=22.12.0` (tests ran on Node 26; DSH Desktop bundles its own runtime) |
| Runtime dependencies | None (Host uses Node built-ins; Client only `require('react')` from DSH’s browser module table) |
| Platform | Windows 11 on this machine; path checks are platform-aware, but POSIX was not exercised |

**Do not read the `engines.dsh` range as proof that every 0.3.x release works.** The plugin uses several DSH 0.3.0-rc.4 internals that may change: `agent/pre-step`, the deprecated `agent/request` hook, a thin wrapper around the private `uiConversation.views` Chat builder, the internal `table` field of `sessionProjectionCache`, and the private seams used to close a live session for deletion — `sessionPersistence.tracker` (`writers`/`openHandles`/`closeCompletion`), `agents.store`/`detachEntered`, and `sessions.store`/`entry.detach`. Every seam is feature-detected; if writer lifecycle support is unavailable, deletion degrades to “archive now, finish on next Host start” instead of claiming success. Re-run tests in a temporary profile after upgrading DSH.

## Installation

Source code and releases: [github.com/LWS-66/dsh-conversation-kit](https://github.com/LWS-66/dsh-conversation-kit). npm package: [`dsh-conversation-kit@0.1.0`](https://www.npmjs.com/package/dsh-conversation-kit). Clone it, then install from the local package directory:

```sh
git clone https://github.com/LWS-66/dsh-conversation-kit.git
```

1. Open DSH **Plugins**, add a local plugin/directory and choose the `dsh-conversation-kit` repository root. Alternatively call Plugin Manager `install_bundle` with the directory’s absolute path.
2. Refresh the page after installation. The Host and Client should appear in the plugin inventory.
3. For sidechat, install the official `@deepseek-ai/dsh-client-ui-sidechat@0.3.0-rc.4` from **Plugins** (or the official README’s `dsh plugin ... add` command) and refresh once. The Host does not push newly registered projections to an already connected page.

Uninstall through **Plugins**. Removing the plugin does not delete trashed session files; after reinstalling, entries are still listed. To discard that data, empty the trash before uninstalling (or remove `$DSH_HOME/trash/dsh-conversation-kit/` manually at your own risk).

### Official sidechat

The official experimental package `@deepseek-ai/dsh-client-ui-sidechat@0.3.0-rc.4` is installed and enabled on this machine as required by the handoff. It is not this repository’s dependency or output:

- `/side`, `Ctrl+Alt+S`, the selection-pill **Side conversation** action, the right-sidebar **Side conversation** tab and the source session’s **Side conversations** panel all come from that package.
- It forks an `origin: 'side'` child session shown in the right sidebar. That is official sidechat behavior, not this plugin’s editing approach.
- Our edit action uses the common user-message actions slot and Chat visibility layer, so it is designed to work in sidechat’s Chat view too; however a click-level UI test inside a real sidechat tab was **not completed** in this environment (see [Verification](#verification)).

## Usage

### Delete, trash and permanent deletion

1. Open a sidebar conversation’s `⋯` menu and choose **Delete conversation**.
2. The confirmation dialog shows the conversation title, project, disk size, state and safety notes:
   - Primary **Move to Trash**: reversible; recommended for everyday use.
   - Secondary **Delete permanently…**: switches to a stronger second confirmation. Only **Delete permanently** there removes the log directly.
3. While a conversation is **generating** or has **queued messages**, destructive buttons are disabled. Stop generation or wait for it to finish first. **A conversation opened at any point during this Host process can be deleted directly.** DSH 0.3.0-rc.4 keeps a resumed Agent alive in the Host process (releasing Client references or archiving does not dispose it), so deletion no longer waits for Agent disposal. The Client first closes/archives the current view through DSH’s official archive/navigation path (the same session in another view is also archived first); the Host then rechecks idle, applies the Archive gate, flushes buffers, closes the session’s persistence writer and waits for it, removes the in-memory Agent/Session registrations, and only then moves or permanently deletes the files. The row disappears without restarting DSH. The confirmation no longer shows a misleading “open in another view” reminder merely because an Agent is still in memory; an idle conversation can be confirmed directly, and only running/queued work disables the actions with its own warning.
4. If the current DSH/backend does not expose a verifiable writer-close seam (for example after a future rc change), the Host does not risk moving the files and no longer reports “still open in a view”: the conversation stays behind the Archive gate and the deletion is queued in `pending.json` to finish on the **next DSH start**. Conversation trash lists those pending sessions explicitly, and the toast says “Archived; deletion will finish the next time DSH starts” instead of pretending the session is already in Trash.
5. The **Trash** button with a count at the sidebar foot opens **Conversation trash**:
   - **Restore** moves the original directory back to its original place and restores its relative position in the project plus its archived/pinned flags from deletion time.
   - **Delete permanently** removes one entry after confirmation.
   - **Empty trash** permanently removes all entries after confirmation.
   - A damaged trash entry (missing/invalid manifest) is shown as **Damaged trash entry** and can only be removed; it never breaks the whole panel.
6. Successful moves to Trash, permanent deletions and emptying the trash no longer show a Toast; the sidebar and the trash list are the feedback. Only states that need an explanation (deferred deletion, projection-cache warning, partial failure) show a warning toast; the deferred-deletion warning still includes a **View trash** shortcut.

**Restore position rules:** the manifest records the project’s `sessionIds` order at deletion time. Restore places the session before the nearest still-existing successor in that snapshot (or at the project’s front/end if none exists). Pinned state is restored, but the relative order among several pinned sessions may become “most recently pinned first” because DSH’s public `pinSession` only prepends.

### Edit and resend

1. Hover — or focus the actions row of — an ordinary **user message you sent**, then click the pencil button **Edit and resend** next to copy/branch.
2. Clicking the pencil opens a compact editor already focused with the original text prefilled and the cursor at the end, ready to change. Press `Enter` (or `Ctrl/⌘+Enter`) to save and resend, `Shift+Enter` for a newline, `Esc` to cancel. The stacked explanatory boxes are gone; one short scope line remains below the field: “Conversation only — files, commands, attachments, Goals and plans are not rolled back.”
3. After confirmation:
   - That message and everything after it are hidden from the current conversation and the model context (not dimmed, not forked into a new session).
   - The edited text is sent as a new user message in **the same session** and regenerated.
   - Session id, title and sidebar position remain unchanged. The append-only raw log keeps the old records for audit.
   - Hiding is derived from durable surface-replacement markers, so it survives reload, reconnect and paging; no localStorage is used.
4. Submitting unchanged text is allowed and acts as an in-place retry.

#### First-version limits (refused explicitly, never silently downgraded)

- Only **text-only** ordinary user messages. Messages containing images or files get no edit button, and the Host refuses them.
- Only the user message that **opened a completed turn**. In-flight turns, queued messages, mid-turn steering, Goal rounds, etc. are not supported.
- The conversation must be **idle** (`agent.status === 'idle'`, no `nextTurn`/`nextStep` queue).
- No **active Goal** may be attached; pause or clear it first.
- One edit operation per conversation; concurrent/repeated requests are refused.
- **Nothing outside the conversation is rolled back**: files, Git, terminal commands, attachments, goals, plans, todos and other side effects stay as they are. A single short line below the editor says so (no repeated warning boxes).
- If the surface replacement was committed but the model request fails before admitting the edited message, the old context stays hidden; the plugin preserves the new text as a user message and reports “the conversation was rewritten, but the message could not be sent” instead of pretending nothing happened.

## Configuration

Edit the `conversation-kit` row in the profile’s `cordis.patch.yml` (or the plugin’s config page, where the current DSH version exposes it):

```yaml
- id: conversation-kit
  name: 'dsh-conversation-kit'
  config:
    trashRetentionDays: 0   # default 0 = automatic cleanup off. >0: permanently remove entries older than N days at startup / when the trash opens
```

- `trashRetentionDays`: integer `0..3650`; `0` disables automatic cleanup (default and recommended initially). When enabled, expired trash entries are permanently deleted with no extra confirmation on the **next Host start** or when **Conversation trash** is explicitly opened/retried. Background count fetches, reconnects and page reloads do not sweep.
- No other settings. The first version deliberately has no “auto-delete open sessions” or “auto-restore files” switches.

## Data and security

- **Storage:** `$DSH_HOME/trash/dsh-conversation-kit/sessions/<timestamp>-<sessionId>-<nonce>/`
  - `manifest.json`: title, deletion time, size, original relative directory, project snapshot and archived/pinned state;
  - `session/`: the whole original session directory, moved intact (`session.v4.jsonl.zstd` or `session.v4.jsonl`).
- **Deferred deletion record:** `$DSH_HOME/trash/dsh-conversation-kit/pending.json` (written only when the writer-close seam is unavailable or a move is interrupted; it stores session ID, title, mode, original archived/pinned state and reason). Host startup processes it before serving the trash; a successful move becomes a normal trash entry, while permanent mode deletes it directly.
- Moves use same-volume `rename`: write the manifest and move the session into a `.staging-*` directory first, then atomically rename that directory to the final entry. Startup attempts to recover crash-interrupted staging entries.
- **API:** only authenticated same-origin `POST /api/conversation-kit/*` routes via DSH `connection.fetch`. Exact Fetch routes accept only the Host **owner** principal and are protected by DSH’s Origin/Host/same-site checks. The plugin opens no port and makes no outbound network requests.
- **No agent tools:** models/subagents cannot call delete, restore or history editing. Only the signed-in Desktop owner through the UI can.
- **Path checks:** conservative session-id alphabet; location taken from `sessionPersistence.stat()` and verified by realpath containment, directory name matching the id, regular files, and refusal of symlink/junction escapes; strict manifest validation; serialized mutations.
- **Scope of permanent deletion:** removes the session directory, trash entry, DSH workspace/archive/pin references and the projection cache record/file, and notifies the list. It is **not forensic secure erasure** and never touches workspace files, Git, shared attachments, backups or other plugins’ data.
- Full threat boundary and retained-data notes: [SECURITY.md](SECURITY.md).

## How it works

```text
index.js                      Host entry: Config + seven authenticated Fetch routes
src/host/edit.js              in-place edit state machine, real loop hooks, replacement, recovery
src/host/trash.js             trash move/list/restore/purge/empty/staging recovery, deferred deletions
src/host/session-fence.js     rc.4 writer close and in-memory Agent+Session removal; fallback handoff
src/host/paths.js             DSH_HOME paths and id/manifest/relative-path validation
src/host/config.js            standard-schema validation for trashRetentionDays
src/host/errors.js            stable error codes and HTTP statuses
client.js                     one browser module: native-log visibility layer, slot components, CSS
locale/*.json                 en/zh plugin metadata and detail declaration
docs/DETAIL*.md, preview*.svg single-image detail docs; icon.svg is the plugin icon
test/                         real agent loop, JSONL trash, React DOM, visibility unit tests
```

### Why editing is not a fork

DSH’s `Session` log is append-only. The plugin never edits log files and never opens a turn itself:

1. `message.edit` performs zero-side-effect read-only preflight: live agent, idle, empty queue, no active Goal, target on the current surface, ordinary `user/message`, text-only, its turn completed, and it was the first input of the turn.
2. The Host calls `agent.followup(newMessage)` so DSH’s loop opens the next turn/step normally; the plugin only registers one session-scoped operation.
3. `agent/pre-step` confirms that this edit’s message is the one claimed and that no other message joined the batch.
4. `agent/request` runs after `step/start` is open and before the new user message is committed. It appends one empty-content `system/message` replace covering the target through the then-current surface tail; `sourceEventSeqs` cites every shadowed node. It returns normally. DSH’s own system-prompt rebuild repairs the replaced system nodes, and the changed content generation makes the request header use `reason: 'series'` for a new request series.
5. The loop then appends the edited `user/message` to the same log and calls the model. The session id, title, workspace position and turn counter remain owned by DSH.
6. On the Client, a hidden node definition registered through `uiConversation.events.register` matches only replacement events whose message id starts with `conversation-kit-edit:` and carries `{target, marker}`. A thin wrapper around the `uiConversation.views` Chat builder marks nodes whose `anchorSeq` lies in `[target, marker]` as `visibility: 'hidden'` — the Chat builder’s own supported node visibility semantic — so they leave Turn navigation, grouping and the timeline too. A `turn-process` summary is hidden when its whole turn is hidden.

The old text remains in the append-only raw log; it is simply no longer part of the current surface/model context. “Hidden” is not deletion: audit/export still sees the raw records.

### Why the trash restores correctly

- Before moving, it saves the target project’s `sessionIds` order, original archive/pin state and relative session directory.
- After moving, it uses public `workspaceRegistry` methods (`Workspace.detachSession`, `unpinSession`, `unarchiveSession`) and never edits `workspace.json` directly.
- It clears the `sessionProjectionCache` in-memory table entry and on-disk file (with a bounded repeat-delete window of up to ~600 ms so a final checkpoint written on `session/disposed` cannot reappear after deletion).
- Restore checks for id/directory conflicts, moves the directory back, calls `attachSession` + `insertSessionBefore`, restores archive or pin state, attempts to emit `api-session/added`, and the Client also refreshes its session list.

### Why a conversation opened in this Host can also be deleted

DSH 0.3.0-rc.4’s `dsh-api-session-controller` takes only `ctx.agents.resume(...).agent` from `AgentHandle` and discards the handle. Closing a Client view or archiving therefore does not dispose the Host Agent; it stays in the current Host process until restart. The old implementation waited for `sessions.get(id)` / `agents.get(id)` to disappear, so every conversation opened in this Host hit a 5-second timeout.

The fixed order is:

1. Admission still requires an `idle` Agent and empty `nextTurn`/`nextStep` queues; running/queued sessions return `SESSION_BUSY` without touching files.
2. With the Archive gate active, flush the session and record the original project, archived and pinned state.
3. `fenceLiveSession` closes every write handle for the session and waits for `close()`/`closeCompletion()`, proving that no write handle remains in `writers`/`openHandles`. It then evicts the exact Agent from the Agent registry and detaches the Session from the Session store (which emits `session/disposed` → `api-session/removed`, removes it from the list, and makes further appends on the old Agent impossible).
4. Only after all of that succeeds does the Host `rename` the session directory. The old Agent shell may still be owned by the DSH loop until Host shutdown, but it cannot be resolved by id, cannot write, and is not reused when the restored conversation is reopened.
5. If any seam in step 3 is unavailable or writer close fails, staging is rolled back, `pending.json` records the deletion and the Archive gate stays active. Conversation trash shows it as pending; the next Host start has no old Agent and completes the deletion.

## Verification

### Verified on this machine (DSH Desktop 0.3.0-rc.4, 2026-12-20)

- **Plugin load:** `dsh-conversation-kit` Host fiber `active`; official `@deepseek-ai/dsh-client-ui-sidechat@0.3.0-rc.4` installed and fiber `active`. Live Client slot registries show this plugin’s occupants in `sidebar.workspaces.session.menu.item`, `conversation.chat.user-actions`, `sidebar.footer.action` and `shell.overlay`.
- **Real Desktop review:** the user exercised the installed plugin in the running DSH Desktop window during review. That feedback surfaced the opened-session deletion bug and drove fixes for the misleading view reminder, the edit-dialog clutter and redundant edit/delete success toasts.
- **Real UI screenshots:** captured from the installed build in the running DSH Desktop window (`docs/screenshots/edit-dialog.png`, `delete-confirm.png`, `trash-panel.png`). The demo conversation was disposable; target-session data was not modified while capturing.
- **Real DSH AgentLoop (not a fake loop):** `test/edit-real-loop.test.mjs` mounts the production `SessionStore`, projections, system prompt, tools, AgentRegistry and AgentLoop with only the model stream replaced by a scripted adapter. It covers editing the last, first and middle message; turn numbers, unchanged session id and raw-log retention; current surface and model requests excluding the old tail; consecutive edits; zero-event rejection of missing/non-text/empty/malformed requests; refusal while generating (`SESSION_BUSY`) and with an active Goal; `validateSessionLog` validity; a new request series and correct system-prompt rebuild.
- **Real JSONL persistence + trash (real Host Agents retained):** `test/trash-integration.test.mjs` uses the actual `@deepseek-ai/dsh-session-persistence-jsonl` package, real AgentLoop/AgentRegistry/SessionStore and an in-memory Workspace-service stand-in. Sessions are opened through real `ctx.agents.create` and **`handle.dispose()` is never called** before `session.trash`. It covers: deleting a conversation opened in this Host (immediate path, not pending), zero remaining write handles, Agent/Session registrations removed, no ghost live Session, restoring then reopening with real `ctx.agents.resume` and continuing the conversation, immediate permanent deletion, blank session, running refusal; plus retention sweep, project order, archived/pinned state, projection-cache cleanup, `api-session/removed`, restore conflicts, damaged entries and traversal rejection. A separate regression hides the writer seam, asserts `pending:true` with the file and Archive gate kept, then simulates the next Host start and verifies `processPendingDeletions` completes the move and restore. All pass.
- **Client logic:** `test/client-visibility.test.mjs` covers cut hiding, multiple cuts, incremental markers, whole-turn `turn-process` hiding, marker matching and target classification. `test/client-ui.test.mjs` mounts the real components under jsdom + React 19 and covers delete confirmation/permanent confirmation, busy/queued disablement, localized errors, edit dialog opening directly in the focused editor with one scope line/`Enter` save/`Shift+Enter` newline/submitting/committed-failure copy, trash list/restore/purge/empty/damaged/empty/loading/retry, footer wide/rail layouts, the pencil button and toast actions.
- **Published release:** GitHub [repository](https://github.com/LWS-66/dsh-conversation-kit) and [v0.1.0 release](https://github.com/LWS-66/dsh-conversation-kit/releases/tag/v0.1.0); npm [`dsh-conversation-kit@0.1.0`](https://www.npmjs.com/package/dsh-conversation-kit) (`latest`); GitHub Actions [CI](https://github.com/LWS-66/dsh-conversation-kit/actions/workflows/ci.yml) green on Windows with Node 22.x and 24.x. The temporary npm publish token was revoked after publishing.

### Not yet verified

- **Formal pixel review:** real screenshots are included, but light/dark theme contrast and narrow-sidebar geometry were not formally measured. The screenshots show the Chinese locale and default theme only; `docs/preview*.svg` remain explanatory illustrations, **not runtime screenshots**.
- **Full edit flow inside an official sidechat tab:** sidechat is installed and active; our shared slot/Chat-wrapper logic is expected to work there, but no click-level end-to-end test inside a real sidechat tab was completed.
- **Cross-restart restore on the real Desktop profile:** covered with real JSONL persistence in a temporary directory; not yet repeated against the user’s existing desktop profile (to avoid touching existing conversations).
- **Click-level automation of deleting an opened conversation:** the Host side — real Agent retained, deletion/restore/reopen — is covered by automation, and deletion was exercised in the installed build during real-window review. There is no automated click-level test of the `uiWorkspace.archiveSession` → Host chain inside the DSH UI; if it misbehaves, report the DSH logs and symptoms.
- **Search index and real-page cold recovery:** projection-cache removal is tested; the `session-query-sqlite` search index relies on DSH’s own reconciliation on the next query and was not exercised end-to-end with a real search. Edit cuts are verified in the real loop’s log/surface layer and in jsdom component tests; actual browser refresh/reconnect/paging behavior remains part of the pending visual review.
- **POSIX / macOS / other DSH versions:** untested.

## Development and tests

```sh
cd dsh-conversation-kit
npm ci
npm test
```

`npm test` uses Node’s built-in `node:test` and needs no build step:

- `test/edit-real-loop.test.mjs` — editing on the real DSH 0.3.0-rc.4 AgentLoop;
- `test/trash-integration.test.mjs` — real JSONL persistence + trash lifecycle, including live-Host-Agent deletion without manual dispose and the pending fallback/next-start completion;
- `test/client-visibility.test.mjs` — edit-cut visibility wrapper and marker definition;
- `test/client-ui.test.mjs` — real components under jsdom + React 19;
- `test/client-actions.test.mjs` — Client action state machine against a mocked same-origin API (partial-result notices, archive/release handshake and rollback);
- additional pure-module tests for config, paths/manifests and helpers.

Tests create a private temporary `DSH_HOME` and never read or modify your real conversations or trash.

## Known limitations (summary)

- DSH 0.3.0-rc.4 only; internal seams may break on upgrade.
- Editing is limited to text-only ordinary messages that opened a completed turn; images/files/attachments, steering, running turns and active Goals are refused.
- Editing rolls back nothing outside conversation history — files, Git, commands, attachments, goals, plans and todos stay; session title/id/position stay too.
- The raw append-only log still contains old records, so editing is not erasure; permanent deletion is not secure erase either. Global usage/statistics, exports and audit views that fold the whole raw log may still include hidden turns, while the current view, Turn navigation and model context do not.
- Pin state is restored, but pin-list internal ordering may not be exact.
- Automatic retention cleanup is off by default; when enabled, expired entries are permanently deleted without confirmation.
- Deleting an opened conversation depends on rc.4 persistence/Agent/Session private seams (feature-detected); if unavailable it becomes `pending.json` and waits for the next Host start instead of deleting immediately. Pending entries currently have no separate “cancel pending deletion” button.
- The deleted conversation’s old Agent shell may remain owned by the DSH AgentLoop until Host shutdown (there is no public synchronous destroy path). It has been removed from the registry and Session store and its writer is closed, so it cannot write or be reopened; it disappears completely on restart.
- Official sidechat remains an experimental package; see its own npm README for its limits.

## License and acknowledgements

Original implementation under the MIT license. Design acknowledgements and third-party notices are in [NOTICE.md](NOTICE.md); the license is in [LICENSE](LICENSE).
