# Security notes

## Trust boundary

DSH Conversation Kit adds exact same-origin **Host Fetch routes** under
`/api/conversation-kit/*`. DSH’s authenticated Connection accepts these routes
only for the Host **owner** principal (`Peer.principal.kind === 'owner'`) and
applies its normal browser-source checks (same authority, cross-site requests
refused, signed session cookie). The plugin opens no port of its own, makes no
network requests, and sends no conversation data anywhere.

The plugin deliberately exposes **no agent tool and no Remote-access endpoint**.
AI agents cannot delete a conversation or edit history through this plugin. The
API exists for the signed-in owner using the DSH UI. In v0.2 the delete
endpoint is permanent-only; no request field can select a recoverable mode.

## Input and path checks

- Session ids must match a conservative opaque-id alphabet.
- Session file locations come from DSH’s `sessionPersistence.stat()`, then are
  checked for realpath containment below `$DSH_HOME/sessions`, a direct session
  directory named after the id, a regular JSONL log file and no symlink/junction
  escape.
- Deletion staging manifests are JSON validated for schema, ids, relative
  directory segments, size bounds and timestamps before any move.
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
- Deletion mutations are serialized; edits are owned per Agent with one
  operation at a time.

## What deletion does and does not remove

**Delete conversation** is always permanent in v0.2. It uses a short-lived
staging folder under `$DSH_HOME/trash/dsh-conversation-kit/` only as part of
one atomic removal operation; after success that folder is removed and no
recoverable entry is kept. The operation detaches Workspace membership, clears
archive/pin references, deletes the projection-cache record/file and asks the
Client list to drop the row. For a conversation opened in the current Host
process, it first closes and awaits its persistence writer(s) and detaches its
in-memory Agent and Session registrations through the rc.4 seams listed in the
README, so the old Agent cannot write or reopen the removed log. When a writer
cannot be closed safely, no files are moved: the session stays archived and a
pending **permanent** deletion is completed on the next Host start.

v0.1.0 wrote recoverable entries below the same `trash` directory. v0.2 neither
lists nor restores or deletes those old entries; they remain on disk until the
owner recovers them with v0.1.0 or removes them deliberately.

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
