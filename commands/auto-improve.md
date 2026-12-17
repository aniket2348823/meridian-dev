---
description: Self-audit and auto-improve the OpenCode engineering setup
agent: build
---

# Auto-Improve Setup

Run the deterministic self-audit and auto-fix engine on `~/.config/opencode`:

1. Execute `node ~/.config/opencode/scripts/checks/auto-improve.js --apply` (add `--prune-backups` if user wants old `backup-*` folders archived).
2. Read `~/.config/opencode/.opencode-memory/AUTO-IMPROVE-REPORT.md`.
3. For any remaining P0/P1 findings that require judgment (e.g., lane conflicts, agent prompt/permission mismatches), roast and fix them without touching `bug-bounty.md`, its 43 flat `.md` skills, `opencode.json`, or `modern-web-guidance`/`unslop` descriptions.
4. Run `node ~/.config/opencode/scripts/checks/regression-check.js` and report before/after results.
