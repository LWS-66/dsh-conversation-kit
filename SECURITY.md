# Security notes

## Trust boundary

DSH Conversation Kit adds exact same-origin **Host Fetch routes** under
`/api/conversation-kit/*`. DSH’s authenticated Connection accepts these routes
only for the Host **owner** principal (`Peer.principal.kind === 'owner'`) and
applies its normal browser-source checks (same authority, cross-site requests
refused, signed session cookie). The plugin opens no port of its own, makes no
network requests, and sends no conversation data anywhere.

The plugin deliberately exposes **no agent tool and no Remote-access endpoint**.
AI agents cannot move a conversation to Trash, restore it, or edit history
through this plugin. The API exists for the signed-in owner using the DSH UI.

## Input and path checks

- Session ids must match a conservative opaque-id alphabet; entry ids must be a
  single path segment.
- Session file locations come from DSH’s `sessionPersistence.stat()`, then are
  checked for realpath containment below `$DSH_HOME/sessions`, a direct session
  directory named after the id, a regular JSONL log file and no symlink/junction
  escape.
- Trash manifests are JSON validated for schema, ids, relative directory
  segments, size bounds and timestamps before any restore or move.
- Deferred-deletion records (`trash/dsh-conversation-kit/pending.json`) are
  validated session ids, modes, titles and stored workspace/state snapshots;
  they are read only from the plugin’s own trash directory and written
  atomically with owner-only permissions.
- Session directories are moved only when they contain regular files and
  directories; links or special files cause a refusal.
- Projection-cache files are addressed only under the expected cache directory
  with the validated session id.
- Request bodies are JSON, limited to 512 KiB, and all inputs are revalidated by
  the Host before use.
- Trash mutations are serialized; edits are owned per Agent with one operation
  at a time.

## What deletion does and does not remove

**Move to Trash** moves the DSH session directory to
`$DSH_HOME/trash/dsh-conversation-kit/sessions/<entry>/session/`, writes a
manifest, detaches Workspace membership, clears archive/pin references, deletes
the projection-cache record/file and asks the Client list to drop the row.
For a conversation opened in the current Host process, the same operation first
closes and awaits its persistence writer(s) and detaches its in-memory Agent and
Session registrations through the rc.4 seams listed in the README, so the old
Agent cannot write or reopen the moved log. **Delete permanently** / **Empty
trash** removes the trashed directory and manifest. When a writer cannot be
closed safely, no files are moved: the session stays archived and a pending
record is completed on the next Host start.

Permanent deletion is logical removal from DSH’s own data, **not** guaranteed
secure erasure. It does not touch:

- workspace files, repositories, Git history or branches;
- shared attachment blobs under `$DSH_HOME/attachments` or elsewhere;
- OS backups, snapshots, filesystem journals or files previously exported or
  copied by the user;
- data held in unrelated third-party plugins or logs.

## Conversation edits

An edit keeps DSH’s append-only log: the original message and later turns remain
in the raw audit trail, while a surface replacement removes them from the active
model-visible surface. This is intentional and is how DSH compaction works.
It is **not** a redaction tool and does not erase raw session history. Files,
Git state, commands and attachments are not rolled back.

## Reporting

When the project is published, report security issues privately through the
GitHub repository’s security advisory channel rather than a public issue.
