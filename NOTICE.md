# Notices and prior art

DSH Conversation Kit is an original implementation. No source file from another
plugin is vendored, imported at runtime, or copied into this package. It has no
runtime dependencies beyond DSH itself and the browser's React module table.

While researching the DeepSeek Harness 0.3.0-rc.4 extension points, the
following community projects were read for platform constraints and design
lessons. Their authors deserve credit for documenting those seams publicly:

- **SiriLee/dsh-rewind** (MIT, Copyright (c) 2026 SiriLee) — demonstrated that
  DSH's Chat view builder honors `visibility: 'hidden'` for individual nodes,
  and that a hidden conversation definition can carry durable cut coordinates
  to a thin Chat-builder wrapper. The visibility wrapper design in
  `client.js` follows that idea for this plugin's own surface-replace markers.
- **Imzl-zl/dsh-redo** (MIT, Copyright (c) 2026 Imzl-zl) — documented the
  `agent/pre-step` + `agent/request` + append-only surface replacement pattern
  for reverting a model context in place, plus the requirement that
  `system/message` replacements carry complete `sourceEventSeqs` and run only
  inside an already-opened loop step.
- **Gorkaseto/dsh-delete-sessions** (Apache-2.0) — the sidebar `⋯` menu entry
  form the user asked us to retain, and practical notes on detaching sessions
  from the Workspace registry and notifying the Client list.
- **hkkz9522/dsh-session-manager** (MIT) — prior art for deletion previews and
  live-session safety checks.

The exact design and code here were written for DSH 0.3.0-rc.4. If a future
maintainer decides to copy code rather than ideas from either MIT project,
retain the respective copyright and permission notice in that contribution.
