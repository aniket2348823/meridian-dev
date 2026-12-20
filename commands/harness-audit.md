---
description: Run the deterministic Meridian Dev engineering harness audit and verification gates.
---

# Harness Audit Command

Run the deterministic self-audit and verification checks from your Meridian Dev installation root (`<meridian-root>`):

1. **Dry-run self-audit + regression check**:
   ```bash
   node <meridian-root>/scripts/checks/harness-audit.js
   ```
   *(Delegates to `scripts/checks/auto-improve.js` in dry-run mode + runs all structural, live-registry, frontmatter, lane-table, agent, command, and routing-surface checks in `regression-check.js`.)*
2. **Full verification suite (optional deeper check)**:
   - `npm run scan` — skill content security scanner (`high=0`)
   - `npm run gate` — acceptance gate against saved baseline (`harness-gate.js check --fast`)
   - `npm run eval` — 6-scenario golden fixture check (`--live` for live LLM smoke eval)
3. **Report**:
   Return exact counts, exit codes, and any P0/P1 findings from `.opencode-memory/AUTO-IMPROVE-REPORT.md`. To apply deterministic fixes, run `npm run check` (`auto-improve.js --apply`).

$ARGUMENTS
