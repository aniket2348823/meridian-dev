# OpenCode Session Memory

Local runtime memory files live here and are gitignored by default so personal paths, telemetry, and machine-specific baselines never leak into version control:

- `CONTEXT.md` — live registry counts & standing token summary (auto-synced by `npm run check`)
- `DECISIONS.md` — durable architectural & harness decisions with provenance
- `LOG.md` — append-only session log
- `MISROUTES.md` — append-only routing outcome log (feeds `scripts/checks/weekly-review.js`)
- `TELEMETRY.jsonl` — rotating tool & skill invocation telemetry written by `ecc-hooks`
- `harness-gate.json` — local baseline scorecard for `scripts/checks/harness-gate.js`
