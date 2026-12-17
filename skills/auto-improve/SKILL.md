---
name: auto-improve
description: "Self-audit and auto-improve the OpenCode setup (skills, agents, commands, AGENTS.md, memory) and verify with regression-check.js."
---

# Auto-Improve Setup

Continuously audit, roast, and refine `~/.config/opencode` without breaking frozen files (`bug-bounty.md`, its 43 flat `.md` skills, `opencode.json` provider/model config, or `modern-web-guidance`/`unslop` descriptions).

## Workflow

1. **Run deterministic audit**:
   `node ~/.config/opencode/scripts/checks/auto-improve.js`
2. **Apply safe deterministic fixes** (Claude-ref porting, stale `.opencode-memory/CONTEXT.md` sync, optional `--prune-backups`):
   `node ~/.config/opencode/scripts/checks/auto-improve.js --apply`
3. **Roast & refine architectural issues**:
   Review `.opencode-memory/AUTO-IMPROVE-REPORT.md` for P0/P1 findings (permission mismatches, broken command refs, lane collisions, missing subagents) and fix them cleanly.
4. **Verify**:
   Confirm `node ~/.config/opencode/scripts/checks/regression-check.js` exits `0` with all checks passing.
