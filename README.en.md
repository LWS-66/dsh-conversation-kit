# DSH Conversation Kit (`dsh-conversation-kit`)

[![CI](https://github.com/LWS-66/dsh-conversation-kit/actions/workflows/ci.yml/badge.svg)](https://github.com/LWS-66/dsh-conversation-kit/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/dsh-conversation-kit.svg?color=cb3837)](https://www.npmjs.com/package/dsh-conversation-kit)

Two ordinary DeepSeek-web conveniences for DeepSeek Harness (DSH): **edit a message you sent** and **delete a conversation you no longer want**.

[中文](https://github.com/LWS-66/dsh-conversation-kit/blob/v0.2.1/README.md) · [Changelog](https://github.com/LWS-66/dsh-conversation-kit/blob/v0.2.1/CHANGELOG.md) · [Security notes](https://github.com/LWS-66/dsh-conversation-kit/blob/v0.2.1/SECURITY.md) · [Notices](https://github.com/LWS-66/dsh-conversation-kit/blob/v0.2.1/NOTICE.md)

> **Status: v0.2.1 — released on GitHub and npm, 2026-12-21.** Verified against DSH Desktop **0.3.0-rc.4** on Windows 11.
> npm: [`dsh-conversation-kit@0.2.1`](https://www.npmjs.com/package/dsh-conversation-kit).

## Highlights

- **A real Agent-product plugin without changing DSH itself**: authenticated same-origin Host routes plus a native-theme Client UI, delivered in one npm package with no runtime dependencies.
- **In-place conversation rewriting on an append-only log**: the edit regenerates in the same conversation without forking; id, title and sidebar position stay unchanged, while old turns are hidden from the active view and model context via surface replacement.
- **Safe deletion of an open conversation**: temporarily archive and flush, fence the persistence writer and evict Agent/Session registrations, then remove the log, workspace references and projection cache. If a low-level seam is unavailable, the operation explicitly falls back to finishing on the next start.
- **Verified in a real environment**: 38 automated tests cover the real AgentLoop, JSONL persistence and React DOM; edit-resend and permanent deletion were checked in a real DSH Desktop 0.3.0-rc.4 window; CI runs on Node 22 and 24.
- **End-to-end delivery**: implementation, tests, real screenshots, bilingual documentation, GitHub Releases and npm publishing, including a refactor from a recoverable trash UI to a minimal permanent-delete UI.

![UI sketch: the message bubble becomes a plain inline input, and a minimal delete confirmation](https://raw.githubusercontent.com/LWS-66/dsh-conversation-kit/v0.2.1/docs/preview.svg)

## v0.2 — DeepSeek-web-style, nothing extra

| Action | How | Result |
| --- | --- | --- |
| **Edit a message** | Click the **pencil** below your message → the bubble becomes a plain input in place → press `Enter` or **Send** | The edited text is sent as a new user message in the **same conversation**. The old message and every later turn are hidden from the current view and model context. The conversation id, title and sidebar position stay unchanged — **not a fork**. |
| **Delete a conversation** | Sidebar conversation `⋯` → **Delete conversation** → plain confirmation → **Delete** | **Permanent, immediate deletion.** The conversation log, DSH projection cache and workspace reference are removed. **No Trash. No recovery.** |

The interface uses only DSH’s native fonts, theme tokens, text, inputs and buttons:

- Editing is an **inline input**: focused automatically, grows with its text; `Shift+Enter` adds a newline and `Esc` cancels. There is no edit modal, character counter, shortcut hint, scope warning, backdrop blur or animation.
- Deleting shows only **“Delete this conversation?” / “This cannot be undone.” / “Cancel” / “Delete”**. No metadata card, disk usage, project name, warning icon, second “delete permanently” step or success toast.
- No trash button in the sidebar footer. Errors or a deferred deletion appear as plain text in the same small dialog.

### What editing does — and does not do

- Only **text-only user messages from completed turns** are editable. Messages containing images or attachments do not get a working edit action.
- The conversation must be idle and have no active Goal. A blocked edit explains why and never silently falls back to something else.
- **Conversation only**: files, commands, Git state, attachments, Goals and plans are not rolled back.
- Editing follows DSH’s append-only log. Old content remains in the raw audit trail and is hidden from the active view and model context. This is not a redaction tool.

### What deletion does — and does not do

- A running or queued conversation, or a session whose stored path fails validation, shows **“Cannot delete this conversation”** with the reason and does nothing.
- For a conversation open in the current Host, deletion archives it first, flushes it, closes and awaits its persistence writer, removes the live Agent/Session registrations, then permanently removes the log and references. Other conversations, workspace files, Git history, attachments, Goals and plans are untouched.
- If the rc.4 writer-close seam is unavailable, the dialog plainly says the conversation left the list and deletion finishes on the next DSH start. A projection-cache warning is also shown in the same dialog instead of being swallowed.
- Permanent deletion is logical deletion from DSH data, **not secure erasure**. OS backups, snapshots, shared attachments and exported copies are outside its scope.

## Real DSH Desktop screenshots

Captured from the installed v0.2.0 in a real DSH Desktop 0.3.0-rc.4 window on 2026-12-21 (Chinese UI, dark theme). v0.2.1 only fixes documentation and publishing presentation; the UI is unchanged. Only a temporary demo conversation is shown; images are cropped to the plugin surface.

**Inline edit — the original message position becomes a plain input**

![Inline message editor](https://raw.githubusercontent.com/LWS-66/dsh-conversation-kit/v0.2.1/docs/screenshots/inline-edit.png)

**Permanent delete — a title, one short line, two buttons**

![Delete confirmation](https://raw.githubusercontent.com/LWS-66/dsh-conversation-kit/v0.2.1/docs/screenshots/delete-confirm.png)

## Upgrading from v0.1.0 — breaking changes

v0.2 chooses **direct permanent deletion like the DeepSeek web app**. It removes the v0.1 Trash panel, restore/empty/retention features and their Host routes. `session.trash`, `trash.list`, `trash.restore`, `trash.purge` and `trash.empty` are no longer registered, and `trashRetentionDays` no longer exists.

- Conversations already in `$DSH_HOME/trash/dsh-conversation-kit/` from v0.1 are **not shown and not automatically deleted** by v0.2. To recover one, reinstall v0.1.0 (npm `0.1.0` or Git tag `v0.1.0`). If you are sure they are unwanted, dispose of that directory yourself at your own risk.
- Existing v0.1 `pending.json` records still finish on Host start; new records can only queue **permanent** deletion.
- If you need recoverable deletion, stay on v0.1.0.

## Compatibility

| Item | Value |
| --- | --- |
| Verified DSH | Desktop **0.3.0-rc.4** (`engines.dsh`: `>=0.3.0-rc.4 <0.4.0-0`) |
| Node.js | `>=22.12.0` (verified locally on Node 26; CI on Node 22 / 24) |
| Platform | Windows 11; path checks are portable but POSIX/macOS is not verified on real hardware |
| Runtime dependencies | None. Host uses Node built-ins only; Client only `require('react')` from DSH’s browser module table |

**`engines.dsh` is not a guarantee for other versions.** The plugin uses several non-permanent DSH rc.4 seams:

- Editing: `agent/pre-step`, deprecated `agent/request`, a `uiConversation.views` Chat-builder wrapper, and a wrapper around the `conversation.chat.node` `user` renderer entry (the official component is swapped for the inline editor only while editing).
- Deletion: `sessionPersistence.tracker` (`writers` / `openHandles` / `closeCompletion`), `agents.store` / `detachEntered`, `sessions.store` / `entry.detach`, and the projection cache’s internal table.
- These seams are capability-probed or have fallbacks. After a DSH upgrade, run the tests and re-check the UI in a temporary profile first.

## Install / update

**Install the exact version `dsh-conversation-kit@0.2.1`**, not just the bare package name:

- **GUI**: DSH → **Plugins** → add plugin → `dsh-conversation-kit@0.2.1`.
- **CLI**:

```sh
dsh plugin --profile desktop add dsh-conversation-kit@0.2.1
```

> **Why pin the version?** pnpm 11 enables `minimumReleaseAge: 1440` by default (a 24-hour release-age cooldown). A version published less than 24 hours ago is skipped when pnpm resolves a plain package name or range, so bare `dsh-conversation-kit` may temporarily resolve to the older `0.1.0` (the old Trash UI). An exact version installs `0.2.1` immediately; after about 24 hours the bare name resolves to the current release too. This is pnpm’s release-age policy, not a wrong npm `latest` tag.

### Or install from a local checkout

Repository and releases: [github.com/LWS-66/dsh-conversation-kit](https://github.com/LWS-66/dsh-conversation-kit).

```sh
git clone https://github.com/LWS-66/dsh-conversation-kit.git
```

1. Open DSH’s **Plugins** page and add the cloned `dsh-conversation-kit` directory as a local plugin. Plugin Manager’s `install_bundle` also accepts the absolute directory path as `target`.
2. Confirm both Host and Client are loaded. When updating an existing install, reload the plugin or restart DSH after updating the source so the new Host routes and Client UI load together.
3. Removing the plugin does not delete your conversations. v0.2 leaves no trash data; see the v0.1 note above for old trash folders.

## Verification

Completed for v0.2.0 on 2026-12-21:

- **38 automated tests**: UI (jsdom + React DOM), Client state machine, real AgentLoop edit/resend/rejection paths, and real JSONL persistence permanent-deletion/rollback/deferred paths. `npm test` is green.
- **Manual check in a real DSH Desktop 0.3.0-rc.4 window**: new temporary conversation → reply received → pencil opens an inline input in place → edit and send → old turn hidden, same conversation continues → `⋯ → Delete conversation` → minimal confirmation → conversation gone from sidebar and storage with an empty trash directory.
- Not verified: other DSH versions, POSIX/macOS, mobile, click-level sidechat editing, attachment editing. The rc.4 caveats around a surviving idle Agent shell and cache cleanup remain as in v0.1.

## Development and tests

```sh
npm ci
npm run check     # manifest check + all tests
npm pack --dry-run --ignore-scripts
```

Tests run with temporary `DSH_HOME` directories and never touch real conversations. Files: `test/unit.test.mjs`, `test/client-visibility.test.mjs`, `test/client-ui.test.mjs`, `test/client-actions.test.mjs`, `test/edit-real-loop.test.mjs`, `test/delete-integration.test.mjs`.

Main files:

- `client.js` — native-looking UI, inline editor, plain confirmation dialog, edit-visibility wrapper.
- `index.js` — only `session.preview`, `session.delete`, `message.edit` authenticated same-origin Host routes.
- `src/host/edit.js` — append-only hide + resend in the same conversation.
- `src/host/trash.js` — low-level atomic permanent deletion / writer fencing / deferred completion (the legacy v0.1 helper functions remain internal; the v0.2 Host only calls the permanent path).
- `src/host/session-fence.js`, `paths.js`, `errors.js` — rc.4 lifecycle seams, path validation and errors.

## License and acknowledgements

MIT. See [NOTICE.md](https://github.com/LWS-66/dsh-conversation-kit/blob/v0.2.1/NOTICE.md) for community prior art. This project is not affiliated with DeepSeek; DeepSeek and DeepSeek Harness are names of their respective owners.
