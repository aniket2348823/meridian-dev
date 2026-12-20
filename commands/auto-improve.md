---
description: Self-audit and auto-improve the Meridian Dev engineering setup
agent: build
---

# Auto-Improve Setup

Run the deterministic self-audit and auto-fix engine from your Meridian Dev installation root (`<meridian-root>`):

1. Execute `node <meridian-root>/scripts/checks/auto-improve.js --apply` (add `--prune-backups` if user wants old `backup-*` folders archived).
2. Read `<meridian-root>/.opencode-memory/AUTO-IMPROVE-REPORT.md`.
3. For any remaining P0/P1 findings that require judgment (e.g., lane conflicts, agent prompt/permission mismatches), roast and fix them without touching local primary agents, local config, or `modern-web-guidance`/`unslop` descriptions.
4. Run `node <meridian-root>/scripts/checks/regression-check.js` and report before/after results.
