---
description: Aggregate all self-improvement data sources into a prioritized weekly fix list.
---

# Weekly Review Command

Aggregate the setup's self-improvement data sources into one prioritized fix list, evidence-based, then route every fix through the harness gate.

## Usage

`/weekly-review [--json] [--since <iso-date>]`

- `--json`: structured JSON output (for automation)
- `--since`: lower bound for MISROUTES/telemetry scope (default = 7 days ago)
- Test/dev only (do not use in normal runs): `--telemetry <path> --misroutes <path> --gate <path>` point the report at fixture files.

## Deterministic Engine

Always run:

```bash
node ~/.config/opencode/scripts/checks/weekly-review.js [--json] [--since <iso-date>]
```

The script is the source of truth for parsing, taxonomy, and fix-list rules. Do not re-cluster or re-score by hand.

Report sections (each marked `unavailable (<reason>)` when its source cannot be read — never crash, never invent data):

1. **MISROUTES clusters** — `no`/`partial` log lines classified into a fixed taxonomy (`missing-signal`, `keyword-collision`, `tier-misplacement`, `skill-missing`, `wrong-skill`, else `unclassified`), plus `yes` right-hit count. Empty log = "log empty", exit stays 0.
2. **Telemetry lane histogram** — top-15 `skill_loaded` by skill, top-15 `subagent_spawned` by agent, distinct sessions. Scope note: trajectory events start 2026-12-13.
3. **Gate history** — current baseline (hash, created_at, scores), `baseline_history` table, `pending` state, bench decline flag (numbers only).
4. **Dead-skill report** — registry names MINUS skills seen in `skill_loaded` events: "never loaded since 2026-12-13 (candidates for review, NOT auto-archive)". Capped at 30 + `+N more`.
5. **Prioritized fix list** — deterministic rules only: P0 = gate `pending.result === 'reject'`; P1 = misroute category count >= 2, or unclassified/needs-manual notes; P2 = dead-skill count > 50, or bench decline. No triggers → "no automated findings — review sections manually."
6. **Footer** — generation timestamp, per-source mtime/line counts, and the apply line.

Exit codes: `0` = report generated (even with all sources missing), `1` = internal error only.

## Output Contract

Return to the user:

1. The full Markdown report (or raw JSON if `--json` was requested — never reformat it).
2. For every P0/P1 item: a concrete proposed fix, each backed by the report's evidence pointer (file + count).
3. The provenance table so the user can see which sources were actually read.

## Guardrails (mandatory)

- **Every fix goes through the harness gate.** Propose → `node scripts/checks/harness-gate.js check` → on pass `node scripts/checks/harness-gate.js adopt`. NEVER apply a direct ungated edit to AGENTS.md, the lane table, skill descriptions, or checkers.
- **.opencode-memory/MISROUTES.md stays append-only.** Never rewrite or delete log lines; the report only reads them.
- **Dead-skill list is candidates-only.** No auto-archive, no skill deletion — 1–2 weeks of telemetry is a short window and a weak signal. Report the list, let the user decide.
- Report sections marked `unavailable` are honest gaps: say so, do not fabricate numbers.

## Checklist

- Run the script; use its output directly; do not rescore manually.
- Present P0 first, then P1, then P2, in that order.
- For each proposed fix, name the exact gate command sequence.
- If nothing triggers: say "no automated findings — review sections manually" and stop.

## Arguments

$ARGUMENTS:
- `--json` (optional structured output)
- `--since <iso-date>` (optional scope lower bound)
