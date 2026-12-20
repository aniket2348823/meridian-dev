# meridian-dev — OpenCode World-Class Engineering Team

A lean, battle-tested, model-agnostic multi-agent engineering setup for OpenCode v2 (`AGENTS.md`, `11` elite engineering agents, `12` high-signal lanes, official vendor skills, runtime safety/telemetry hooks, and an automated verification harness).

## Directory Structure

```text
~/.config/opencode/
├── AGENTS.md                 # 12 World-Class Engineering Lanes
├── opencode.example.json     # Sanitized portable config + optional GitHub/Postgres/Sentry MCP templates
├── cli.json                  # OpenCode CLI UI preferences
├── package.json              # Plugin deps (@opencode-ai/plugin, yaml) + npm scripts
├── installed-skills.json     # Synced live registry manifest (105 live skills, ~4,571 tokens)
├── agents/                   # 11 elite engineering agents
├── commands/                 # 31 working slash commands (incl. /ponytail, /ponytail-review, /ponytail-debt, /ponytail-audit)
├── plugins/                  # Local plugins (caveman/, ecc-hooks/)
├── skills/                   # 76 active core vendor skills + playbooks
├── skills-library/
│   └── on-demand/            # 159 indexed specialist stack skills (0 standing tokens)
├── templates/
│   └── project-AGENTS.md     # Starter template to onboard any new repository
├── docs/
│   ├── ARCHITECTURE.md       # System architecture & verification reference
│   └── HOLDOUT.md            # Encrypted holdout evaluation guide
├── scripts/
│   ├── install.ps1 / .sh     # One-command Windows / macOS / Linux bootstrap
│   ├── checks/               # auto-improve, regression-check, harness-gate, skill-scan, weekly-review
│   └── evals/                # final-audit, audit-lanes, probe-corpus, routing-bench, eval-team, holdout
├── .github/workflows/ci.yml  # Automated GitHub Actions verification CI
└── .opencode-memory/         # Session context, architectural decisions, misroute log & gate state
```

## Architecture Highlights

- **Dual Standing Stances (`AGENTS.md`)**: **Caveman** governs conversational prose (with Auto-Clarity for code/reviews/plans/security); **Ponytail** governs code minimalism (default `full`, toggle via `/ponytail [lite|full|ultra|off]`, hard exemptions for security, migrations, boundary tests, and UI visual craft; upstream `skills/ponytail*` untouched).
- **12 High-Signal Engineering Lanes** (`AGENTS.md`): Priority-ordered top-to-bottom (`security > incident/bug/build > architecture/plan > domain implementation > tests/e2e > review/docs > on-demand`).
- **11 Consolidated Engineering Agents** (`agents/`): `planner`, `architect`, `frontend-engineer`, `backend-engineer`, `devops-engineer`, `debugger`, `tdd-guide`, `code-reviewer`, `security-reviewer`, `database-reviewer`, `code-explorer` *(inherits your active OpenCode LLM; zero hardcoded provider lock-in)*.
- **Official Vendor Skills**: `mattpocock/skills` (`grill-with-docs`, `domain-modeling`, `codebase-design`, `tdd`, `writing-for-agents`), `multica-ai/andrej-karpathy-skills` (`karpathy-guidelines`), `EveryInc/compound-engineering-plugin` (`ce-compound`), `antfu/skills` (`vitest`, + `vite`/`pnpm` on-demand), `vercel/next.js`, `vercel-labs/agent-skills`, `trailofbits/skills`, `getsentry/skills`, `better-auth/skills`, `stripe/ai`, `docker/skills`, `microsoft/playwright-cli`, `cloudflare/skills`, `openai/skills`, `anthropics/skills`, `supabase`, `redis/agent-skills` (`redis-core`, + `redis-connections`/`redis-security` on-demand), `upstash/context7` (`find-docs`), `shadcn-ui/ui` (on-demand), `prisma/skills` (on-demand), `neondatabase/agent-skills` (on-demand), `clerk/skills` (on-demand), `obra/superpowers`, `impeccable`, `emil-design-eng`, `design-taste-frontend`, `hallmark`, `unslop`, `ponytail`, `modern-web-guidance`.
- **On-Demand Specialist Library (`159` skills, `0` standing tokens)**: Go, Rust, Django, Laravel, Prisma, Terraform, Cloudflare Workers, shadcn, Vite, pnpm, Neon, Clerk, Mobile/Expo, Load/Chaos Testing, Privacy/PII Compliance, ML, Office docs — indexed in `skills-library/on-demand/index.json`.
- **Runtime Hooks (`plugins/ecc-hooks/`)**: Pre-execution destructive-command guard, multi-language format/check (`prettier`/`biome`/`tsc`, `ruff`, `gofmt`/`go vet`, `rustfmt`/`cargo check`), test-aware secret scanner, compaction preservation, and rotating tool/skill telemetry.

## Quick Setup (Windows / macOS / Linux)

```bash
git clone https://github.com/aniket2348823/meridian-dev.git ~/.config/opencode
cd ~/.config/opencode

# Windows (PowerShell):
.\scripts\install.ps1

# macOS / Linux:
bash ./scripts/install.sh
```

To onboard a new codebase, copy `templates/project-AGENTS.md` to `<repo>/AGENTS.md` and fill in your build/test/lint commands.

## Verification & Maintenance Commands

- `npm run check` — self-audit (`auto-improve.js --apply`) + 27-point `regression-check.js`
- `npm test` — structural, frontmatter, lane-table, agent, command & routing-surface checks
- `npm run scan` — content security scanner for all active `SKILL.md` files (`high=0`)
- `npm run gate` — multi-suite acceptance gate (`harness-gate.js check --fast`)
- `npm run eval` — 6-scenario golden benchmark (`--live` runs end-to-end prompts against your active LLM)
- `npm run bench` — routing benchmark (`scripts/evals/routing-bench.js`)

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for full details.
