---
description: "Harvest all ponytail: ceiling comments into a tracked debt ledger (read-only)"
agent: code-explorer
subtask: true
---
Search the workspace (or path: $ARGUMENTS) using the `grep` tool for `ponytail:` comments (read-only; do not run shell commands or modify any files).

Output a compact Markdown debt ledger:

| File:Line | Deliberate Shortcut | Known Ceiling | Upgrade Trigger |
|---|---|---|---|

Group by risk (concurrency/data-integrity ceilings first, performance/ergonomic ceilings second). If zero `ponytail:` markers exist, state `No ponytail: debt markers found.` in one line.
