# Meridian Dev — Universal Engineering Team Architecture

## Overview

Meridian Dev turns any AI coding harness (**Claude Code, Cursor, Codex CLI, OpenCode, GitHub Copilot, Windsurf, Cline, Roo Code, Gemini CLI / Antigravity, or any `AGENTS.md` tool**) into a lean, model-agnostic engineering organization with two orthogonal standing stances — **Caveman** (terse conversational prose, Auto-Clarity for technical prose) and **Ponytail** (default `full` minimalism for code & scope, with hard safety/UI-craft exemptions and `/ponytail` slash controls; upstream `skills/ponytail*` files untouched) — built around:

1. **12 High-Signal Engineering Lanes** ([AGENTS.md](../AGENTS.md))
   - Priority-ordered top-to-bottom: Security → Incident/Bug/Build → Architecture/Spec → Database → Backend/Auth/Stripe/Resilience → Frontend/UI/Next.js → Performance/CWV → Infra/Docker/CI/Release → Tests/Playwright/Property → Code Review/Bug Hunt/Simplify → Repo Map/Docs → Specialist On-Demand.
   - Intentional cross-cutting domain skills serving two adjacent lanes (allowlisted in `scripts/evals/final-audit.js`): `contract-first`, `documentation-and-adrs`, `next-bundle-optimizer`, `fp-check`.
2. **11 Consolidated Engineering Subagents** (`agents/`)
   - `planner`, `architect`, `frontend-engineer`, `backend-engineer`, `devops-engineer`, `debugger`, `tdd-guide`, `code-reviewer`, `security-reviewer`, `database-reviewer`, `code-explorer`.
   - Zero hardcoded `model:` fields — every subagent inherits your active session LLM.
   - Every engineering subagent enforces: dispatch skill-loading contract (`Skills to load first:`), least-privilege tool permissions, `steps: 25` budget, numeric output cap, and proof-backed receipts (exact commands + exit codes).
3. **Two-Tier Skill Loading (Lean Standing Budget)**
   - **Active Core (`skills/` + `~/.agents/skills/`)**: `76` repo core `SKILL.md` dirs (`84` deduplicated with `~/.agents/skills/`, `~3,423` engineering description tokens/turn; `105` total live registered skills including superpowers plugins + built-ins, `~4,571` full-registry tokens). Anchored by official vendor skills from Matt Pocock, Karpathy, Compound Engineering, Anthony Fu, Vercel/Next.js, Trail of Bits, Sentry, Better Auth, Stripe, Docker, Microsoft Playwright, Cloudflare, OpenAI, Anthropic, Redis, Upstash, and Supabase, plus deep local playbooks and protected UI craft skills.
   - **On-Demand Library (`skills-library/on-demand/`)**: `159` specialist stack skills (Go, Rust, Django, Laravel, Prisma, Terraform, Cloudflare Workers, shadcn, Vite, pnpm, Neon, Clerk, Mobile/Expo, Load/Chaos Testing, Privacy/PII Compliance, ML, Office) indexed in `index.json` at **`0` standing tokens** until grepped and read on demand.
4. **Optional OpenCode v2 Runtime Guardrails (`plugins/ecc-hooks/` & `plugins/caveman/`)**
   - Pre-execution destructive-command confirmation (`git push --force`, `reset --hard`, `clean -fd`, `rm -rf`, `DROP/TRUNCATE`, `terraform destroy`, `kubectl delete namespace`, `docker system prune`).
   - Post-edit auto-format, synchronous syntax/lint verification (`node --check`, `ruff`/`py_compile`), debounced typecheck (`tsc`, `go vet`, `cargo check`), and polyglot exported-symbol preservation guard (JS/TS/Python/Go/Rust) injected visibly into tool output.
   - Test-aware secret scanner (skips generic hardcoded-assignment false positives in test/fixture files while still catching real tokens/keys everywhere).
   - Session compaction note preservation and rotating tool/skill telemetry in `.opencode-memory/TELEMETRY.jsonl`.
5. **Deterministic Verification & Acceptance Harness (`scripts/`)**
   - `scripts/checks/auto-improve.js` — audits frontmatter, dead paths (`~/.opencode`, `{baseDir}`, Claude refs), agent permissions, active/on-demand duplicates, and syncs `.opencode-memory/CONTEXT.md`.
   - `scripts/checks/regression-check.js` — 27 structural, config, live-registry, manifest-sync, lane-priority, dispatch-contract, agent, command, and routing-surface invariants.
   - `scripts/checks/skill-scan.js` — content security scanner blocking prompt injections, hidden HTML directives, bidi overrides, and mojibake.
   - `scripts/checks/harness-gate.js` — Propose-Probe-Compose acceptance gate comparing every edit against the saved baseline in `.opencode-memory/harness-gate.json`.
   - `scripts/evals/` — `final-audit.js`, `audit-lanes.js`, `probe-corpus.js`, `routing-bench.js`, `eval-team.js` (6 golden behavioral scenarios, including multi-file IDOR and export-preserving refactor), `holdout-*.js`, and `skill-ablate.js`.
