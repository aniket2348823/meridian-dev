<p align="center"><img src="https://img.shields.io/badge/Version-2.0.0-blueviolet?style=for-the-badge" alt="Version"/> <img src="https://img.shields.io/badge/Node.js-22+-339933?style=for-the-badge&logo=nodedotjs&logoColor=white" alt="Node.js"/> <img src="https://img.shields.io/badge/Spec-AGENTS.md-3776AB?style=for-the-badge&logo=markdown&logoColor=white" alt="AGENTS.md"/> <img src="https://img.shields.io/badge/Agents-11-009688?style=for-the-badge" alt="Agents"/> <img src="https://img.shields.io/badge/License-MIT-2EA043?style=for-the-badge" alt="License"/></p>

# Meridian Dev — Multi-Agent AI Software Engineering Team

> A model-agnostic multi-agent engineering architecture for AI coding tools — pairing 12 priority-ordered routing lanes, 11 role-scoped agents, and 235 curated skills with proof-backed verification.

---

## Table of Contents

- [Overview](#overview)
- [Key Capabilities](#key-capabilities)
- [System Architecture](#system-architecture)
- [Routing Lanes & Agents](#routing-lanes--agents)
- [Standing Stances](#standing-stances)
- [Getting Started](#getting-started)
- [Verification & Benchmarks](#verification--benchmarks)
- [Project Structure](#project-structure)
- [Documentation](#documentation)
- [License](#license)

---

## Overview

Meridian Dev turns **Claude Code, Cursor, OpenAI Codex CLI, OpenCode, GitHub Copilot, Windsurf, Cline, Roo Code, Gemini CLI, Antigravity, or any `AGENTS.md`-compatible tool** into a disciplined software engineering team.

Rather than letting a single unconstrained agent load conflicting prompts, over-engineer boilerplate, or declare tasks complete without running tests, Meridian Dev enforces a deterministic contract from [`AGENTS.md`](AGENTS.md):

- **Deterministic Routing** — 12 strict priority lanes (`security > bug/build > architecture > domain > tests > review > on-demand`) with a solo fast-path (`<3` low-risk files) and disjoint multi-agent fan-out (`>=3` files or `>=2` domains)
- **Two-Tier Skill Loading** — `76` active core vendor skills (`~3,273` standing tokens, hard `max 2` cap per turn / `max 3` per subagent) plus `159` specialist stack skills indexed in `skills-library/on-demand/index.json` at **`0` standing tokens**
- **Model-Agnostic Agents** — `11` role-scoped agents with least-privilege tool rules, zero hardcoded `model:` lock-in, explicit skill-load receipts, and numeric output caps
- **Proof-Backed Completion** — mandatory command execution, Boundary & Edge Matrix coverage, exported-API signature preservation, and `fp-check` false-positive filtering on security and PR reviews

---

## Key Capabilities

| Layer | Design |
|---|---|
| **Cross-Harness Packaging** | Native manifests for `skills.sh`, Claude Code, Cursor, Codex, Gemini CLI, and OpenCode v2, plus a zero-dependency CLI (`bin/install.js`) covering 11 setups with `--dry-run`, fenced merging, and `--uninstall` |
| **Official Vendor Core** | 76 active core skills from Vercel, Next.js, Trail of Bits, Sentry, Matt Pocock, Andrej Karpathy, Compound Engineering, Anthony Fu, Better Auth, Stripe, Docker, Playwright, Cloudflare, OpenAI, Anthropic, Supabase, Redis, and Upstash |
| **Zero-Token On-Demand** | 159 specialist skills (Go, Rust, Django, Laravel, Prisma, Terraform, Cloudflare Workers, shadcn/ui, Vite, pnpm, Neon, Clerk, Mobile/Expo, Load/Chaos, Privacy/PII, ML) loaded strictly on demand via single-grep `index.json` |
| **Dual Standing Stances** | **Caveman** keeps conversational chat concise with Auto-Clarity for technical prose; **Ponytail** keeps implementation code minimal and YAGNI without compromising security, migrations, exports, tests, or UI craft |
| **Slash Commands** | 31 portable commands in [`commands/`](commands/) (`/plan`, `/orchestrate`, `/tdd`, `/e2e`, `/build-fix`, `/code-review`, `/security-scan`, `/ponytail`, `/ponytail-review`, `/ponytail-debt`, `/verify`, `/learn`) |
| **Optional OpenCode Hooks** | `plugins/ecc-hooks/` adds destructive-command confirmation, polyglot format/typecheck (`tsc`, `ruff`, `go vet`, `cargo check`), export-preservation guards, secret scanning, and telemetry; `plugins/caveman/` adds dynamic `/caveman` toggles |

---

## System Architecture

```text
┌──────────────────────────────────────────────────────────────┐
│  AI Coding Harness (11 Supported Tools · Zero Model Lock-In) │
└──────────────────────────────┬───────────────────────────────┘
                               ▼
┌──────────────────────────────────────────────────────────────┐
│  Core Contract (AGENTS.md)                                   │
│  Caveman (Prose) · Ponytail (Code) · Hard Cap (Max 2 Skills) │
│  12 Priority-Ordered Routing Lanes                           │
└──────────────┬───────────────────────────────┬───────────────┘
               ▼                               ▼
   ┌───────────────────────┐       ┌───────────────────────┐
   │ Fast-Path (<3 files)  │       │ Multi-Domain Fan-Out  │
   │ Direct execution      │       │ 11 Specialist Agents  │
   └───────────┬───────────┘       └───────────┬───────────┘
               └───────────────┬───────────────┘
                               ▼
       ┌───────────────────────┼───────────────────────┐
       ▼                       ▼                       ▼
 Active Core (76)        On-Demand (159)        Verification Suite
 ~3,273 tokens           0 standing tokens      27 checks · high=0
```

---

## Routing Lanes & Agents

### 12 Priority Engineering Lanes

| # | Lane | Process Skill | Agent(s) | Key Domain Skills |
|---:|---|---|---|---|
| 1 | **Security / Secrets / SAST** | `security-review` | `security-reviewer` | `trailofbits-differential-review`, `insecure-defaults`, `semgrep`, `fp-check`, `supply-chain-risk-auditor`, `gha-security-review` |
| 2 | **Bug / Build / Incident / SLO** | `systematic-debugging` | `debugger` | `regression-hunt`, `observability-and-instrumentation` |
| 3 | **Architecture / ADR / RFC / PRD** | `brainstorming` → `writing-plans` | `planner`, `architect` | `grill-with-docs`, `domain-modeling`, `codebase-design`, `contract-first`, `spec-to-code-compliance` |
| 4 | **Database / Postgres / Redis** | `database-migrations` | `backend-engineer`, `database-reviewer` | `supabase-postgres-best-practices`, `redis-core` |
| 5 | **Backend / API / Auth / Billing** | `backend-patterns`, `api-design` | `backend-engineer` | `better-auth-best-practices`, `stripe-best-practices`, `api-backward-compatibility`, `distributed-resilience`, `modern-python`, `fastapi-patterns` |
| 6 | **Frontend / UI / React / Next.js** | `impeccable` / `emil-design-eng` | `frontend-engineer` | `vercel-react-best-practices`, `next-performance`, `next-bundle-optimizer`, `design-taste-frontend`, `polish`, `animate`, `frontend-a11y` *(+7)* |
| 7 | **Performance / CWV / Profiler** | `performance-optimization` | `backend-engineer`, `frontend-engineer` | `web-perf`, `next-bundle-optimizer` |
| 8 | **Infra / Docker / K8s / CI-CD** | `deployment-patterns` | `devops-engineer` | `docker-build-strategies`, `kubernetes-patterns`, `gh-fix-ci`, `git-workflow-and-versioning`, `iterate-pr` |
| 9 | **Tests / TDD / Vitest / E2E** | `tdd` | `tdd-guide` | `vitest`, `playwright-cli`, `property-based-testing`, `python-testing`, `react-testing` |
| 10 | **Review / PR / Simplify** | `requesting-code-review` | `code-reviewer` | `code-review`, `code-simplifier`, `find-bugs`, `fp-check`, `karpathy-guidelines`, `ponytail-review`, `verification-before-completion` |
| 11 | **Exploration / Docs / Context7** | `search-first` | `code-explorer` | `find-docs`, `documentation-and-adrs`, `repo-agents-md` |
| 12 | **Specialist Stacks / Compound** | `skills-library`, `auto-improve` | `backend-engineer`, `frontend-engineer` | `ce-compound`, `writing-for-agents`, `skill-creator`, `shared-context`, `caveman` |

<details>
<summary><strong>View all 11 specialist agents (<code>agents/</code>)</strong></summary>

| Agent | Responsibility |
|---|---|
| `planner` | Read-only PRDs, execution plans, milestone breakdown, clarifying questions |
| `architect` | System boundaries, contracts, ADRs, deep modules, data modeling |
| `backend-engineer` | APIs, Better Auth, Stripe idempotency, Postgres/Redis, Python & TypeScript |
| `frontend-engineer` | React/Next.js, Server/Client boundaries, CWV, visual craft, WCAG AA |
| `devops-engineer` | Multi-stage Docker, K8s, least-privilege CI/CD, safe rollbacks |
| `debugger` | Reproducer-first root-cause triage, git bisect, regression tests |
| `tdd-guide` | Vitest, Playwright E2E, pytest, property-based & boundary testing |
| `code-reviewer` | Bug detection, `fp-check` verification, export safety, bloat review |
| `security-reviewer` | Differential security review, Semgrep, GHA hardening, zero-FP gate |
| `database-reviewer` | Expand-contract migrations, lock safety, query plans, Redis integrity |
| `code-explorer` | Read-only symbol tracing, call graphs, Context7 API lookups |

</details>

---

## Standing Stances

| Stance | Governs | Default | Runtime Controls | Non-Negotiable Exemptions |
|---|---|---|---|---|
| **Caveman** | Chat prose | `full` | `/caveman [lite\|full\|ultra\|wenyan]`, `"normal mode"` | Code, commits, PRs, plans, ADRs, security warnings, questions, proof-backed reviews (Auto-Clarity) |
| **Ponytail** | Code & scope | `full` | `/ponytail [lite\|full\|ultra\|off]`, `"stop ponytail"` | Trust-boundary validation, authn/authz, concurrency/data-loss guards, `fp-check`, migrations, public exports, boundary tests, UI craft & a11y |

Ponytail applies a 7-rung simplicity ladder after reading existing code and callers (`YAGNI → reuse → stdlib → native → existing dep → one-liner → minimum clean code`) and tracks real operational trade-offs with `// ponytail: <shortcut>; <ceiling & upgrade path>` via `/ponytail-debt`.

---

## Getting Started

### Install by Tool

```bash
# Open Agent Skills (skills.sh)
npx skills add aniket2348823/meridian-dev

# Claude Code (native marketplace or direct CLI)
/plugin marketplace add aniket2348823/meridian-dev && /plugin install meridian-dev@meridian-dev
npx github:aniket2348823/meridian-dev --target claude --scope global

# Cursor, Codex, Gemini CLI, Antigravity
npx github:aniket2348823/meridian-dev --target cursor      --dest /path/to/repo
npx github:aniket2348823/meridian-dev --target codex
gemini extensions install https://github.com/aniket2348823/meridian-dev
npx github:aniket2348823/meridian-dev --target antigravity

# GitHub Copilot, Windsurf, Cline, Roo Code, or any AGENTS.md tool
npx github:aniket2348823/meridian-dev --target copilot     --dest /path/to/repo   # or windsurf | cline | roo | generic

# OpenCode v2 (includes optional plugins/ runtime hooks)
git clone https://github.com/aniket2348823/meridian-dev.git ~/.config/opencode
bash ~/.config/opencode/scripts/install.sh   # Windows: .\scripts\install.ps1
```

```bash
# Preview actions safely, list all 11 targets, or uninstall cleanly
node bin/install.js --list
npx github:aniket2348823/meridian-dev --target cursor --dest /path/to/repo --dry-run
npx github:aniket2348823/meridian-dev --target cursor --dest /path/to/repo --uninstall
```

> Copy [`templates/project-AGENTS.md`](templates/project-AGENTS.md) into any repository's `AGENTS.md` to configure project-specific build, lint, and test commands.

---

## Verification & Benchmarks

| Suite | Command | Verified Result |
|---|---|---|
| **Regression & Contracts** | `npm test` | **`27 / 27 PASS`** (`23/23` offline) |
| **Prompt-Injection & Security Scan** | `npm run scan` | **`high = 0`** across `277` active + on-demand files |
| **Lane & Registry Audit** | `npm run audit` | **`16 ok, 0 gaps`** · `0` schema/lane violations |
| **Deterministic Routing Bench** | `npm run bench` | **`12 / 12` hit@3** (`8/12` hit@1, `0` misses) |
| **Golden Behavioral Evals** | `npm run eval` | **`6 / 6 PASS`** (offline & `--live`) |
| **Live Multi-File Benchmarks** | `S1–S6`, `H1–H4` | **`10 / 10 PASS`** · `0/10` internal skill leaks |

Additional maintenance targets: `npm run check` (self-audit + regression), `npm run gate` (fast Propose-Probe-Compose gate), and `npm run gate:full` (full gate with benchmark).

---

## Project Structure

```text
meridian-dev/
├── AGENTS.md                        # Core 12-lane routing contract + Caveman & Ponytail stances
├── bin/install.js                   # Zero-dependency CLI installer (11 targets)
├── .claude-plugin/ · .cursor-plugin/ · .codex-plugin/ · gemini-extension.json
├── agents/                          # 11 model-agnostic specialist engineering agents
├── commands/                        # 31 portable slash commands
├── skills/                          # 76 active core vendor skills (SKILL.md)
├── skills-library/on-demand/        # 159 indexed specialist stack skills (0 standing tokens)
├── templates/project-AGENTS.md      # Drop-in repository onboarding template
├── plugins/                         # Optional OpenCode v2 hooks (ecc-hooks/, caveman/)
├── scripts/                         # Shared registry, checks/, evals/, and bootstrap wrappers
├── docs/                            # ARCHITECTURE.md & HOLDOUT.md
└── opencode.example.json            # Optional OpenCode v2 provider & MCP starter config
```

---

## Documentation

| Document | Purpose |
|---|---|
| [`AGENTS.md`](AGENTS.md) | 12-lane routing table, standing stances, dispatch & verification rules |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | System architecture, token budgets, hooks & verification harness |
| [`docs/HOLDOUT.md`](docs/HOLDOUT.md) | Encrypted held-out routing benchmark guide (`holdout-init.js` / `holdout-check.js`) |
| [`templates/project-AGENTS.md`](templates/project-AGENTS.md) | Repository onboarding starter template |

---

## License

Licensed under the **[MIT License](LICENSE)**. Copyright © 2026 Meridian Dev.

---

<p align="center">
  <sub>Built with ❤️ by <a href="https://github.com/aniket2348823">aniket2348823</a></sub>
</p>
