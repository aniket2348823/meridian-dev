# meridian-dev — Universal AI Engineering Team

A lean, battle-tested, model-agnostic multi-agent engineering setup that works in **any AI coding harness** — **Claude Code, Cursor, OpenAI Codex CLI, OpenCode, GitHub Copilot, Windsurf, Cline, Roo Code, Gemini CLI / Antigravity, and any `AGENTS.md`-compatible tool**.

Built around `AGENTS.md` (12 high-signal engineering lanes), `11` specialist agents, `76` active official vendor skills, `159` zero-standing-token on-demand stack skills, `31` portable slash commands, dual standing stances (**Caveman** prose + **Ponytail** code minimalism), and a deterministic verification harness.

---

## Install in Any Coding Setup

### 1. Open Agent Skills (Works Across 15+ Tools via `skills.sh`)
```bash
npx skills add aniket2348823/meridian-dev
```
*(Installs skills automatically into Claude Code, Cursor, Codex, OpenCode, Copilot, Windsurf, Cline, Roo, Gemini CLI, Antigravity, Amp, Zed, and more.)*

### 2. Native Harness Plugin / Extension Installs
| Coding Setup | Native 1-Command Install |
|---|---|
| **Claude Code** | `/plugin marketplace add aniket2348823/meridian-dev`<br>`/plugin install meridian-dev@meridian-dev` |
| **Cursor** | Native `.cursor-plugin/plugin.json` + `.cursor/rules/meridian-dev.mdc`, or:<br>`npx github:aniket2348823/meridian-dev --target cursor` |
| **OpenAI Codex CLI** | Native `.codex-plugin/plugin.json` + `AGENTS.md`, or:<br>`npx github:aniket2348823/meridian-dev --target codex` |
| **Gemini CLI** | `gemini extensions install https://github.com/aniket2348823/meridian-dev` |
| **GitHub Copilot** | `npx github:aniket2348823/meridian-dev --target copilot` |
| **Windsurf** | `npx github:aniket2348823/meridian-dev --target windsurf` |
| **Cline / Roo Code** | `npx github:aniket2348823/meridian-dev --target cline` *(or `--target roo`)* |
| **Antigravity** | `npx github:aniket2348823/meridian-dev --target antigravity` |
| **Any `AGENTS.md` Tool** *(Zed, Amp, Factory, Devin, Aider)* | `npx github:aniket2348823/meridian-dev --target generic` |
| **OpenCode v2** *(native + optional runtime hooks)* | `git clone https://github.com/aniket2348823/meridian-dev.git ~/.config/opencode && cd ~/.config/opencode && bash scripts/install.sh` *(Windows: `.\scripts\install.ps1`)* |

> **Safe, zero-clobber installs:** `bin/install.js` has **zero external dependencies**, supports `--dry-run`, `--scope global|project`, `--dest <dir>`, `--uninstall`, and merges into existing `CLAUDE.md` / `AGENTS.md` / `GEMINI.md` / `copilot-instructions.md` files inside fenced `<!-- meridian-dev-begin -->` blocks without overwriting your custom rules. Run `node bin/install.js --list` to see all 11 targets.

To onboard a specific repository, copy [templates/project-AGENTS.md](templates/project-AGENTS.md) to `<repo>/AGENTS.md` and fill in your build/test/lint commands.

---

## Repository Structure

```text
meridian-dev/
├── AGENTS.md                 # Universal 12-lane engineering contract + Caveman & Ponytail stances
├── bin/install.js            # Zero-dependency universal CLI installer (11 targets + --dry-run)
├── .claude-plugin/           # Native Claude Code plugin & marketplace manifests
├── .cursor-plugin/           # Native Cursor plugin manifest (+ .cursor/rules/meridian-dev.mdc)
├── .codex-plugin/            # Native OpenAI Codex plugin manifest
├── gemini-extension.json     # Native Gemini CLI extension manifest
├── agents/                   # 11 tool-agnostic specialist engineering agents
├── commands/                 # 31 portable slash commands (incl. /ponytail, /ponytail-review, /ponytail-debt, /ponytail-audit)
├── skills/                   # 76 active core vendor skills (auto-discovered by `npx skills add`)
├── skills-library/
│   └── on-demand/            # 159 indexed specialist stack skills (0 standing tokens)
├── templates/
│   └── project-AGENTS.md     # Starter template to onboard any repository
├── docs/
│   ├── ARCHITECTURE.md       # System architecture & verification reference
│   └── HOLDOUT.md            # Encrypted holdout evaluation guide
├── plugins/                  # Optional OpenCode v2 runtime plugins (ecc-hooks/, caveman/)
├── opencode.example.json     # Optional OpenCode v2 starter config + MCP templates
├── scripts/                  # Verification harness (regression-check, skill-scan, harness-gate, eval-team, routing-bench)
└── .github/workflows/ci.yml  # Automated GitHub Actions verification CI
```

---

## Architecture Highlights

- **Dual Standing Stances (`AGENTS.md`)**: **Caveman** governs conversational prose (with Auto-Clarity for code/reviews/plans/security); **Ponytail** governs code minimalism (default `full`, toggle via `/ponytail [lite|full|ultra|off]`, hard exemptions for security, migrations, boundary tests, and UI visual craft; upstream `skills/ponytail*` untouched).
- **12 High-Signal Engineering Lanes** (`AGENTS.md`): Priority-ordered top-to-bottom (`security > incident/bug/build > architecture/plan > domain implementation > tests/e2e > review/docs > on-demand`).
- **11 Consolidated Engineering Agents** (`agents/`): `planner`, `architect`, `frontend-engineer`, `backend-engineer`, `devops-engineer`, `debugger`, `tdd-guide`, `code-reviewer`, `security-reviewer`, `database-reviewer`, `code-explorer` *(zero hardcoded `model:` fields — inherits your active LLM)*.
- **Official Vendor Skills**: `mattpocock/skills` (`grill-with-docs`, `domain-modeling`, `codebase-design`, `tdd`, `writing-for-agents`), `multica-ai/andrej-karpathy-skills` (`karpathy-guidelines`), `EveryInc/compound-engineering-plugin` (`ce-compound`), `antfu/skills` (`vitest`, + `vite`/`pnpm` on-demand), `vercel/next.js`, `vercel-labs/agent-skills`, `trailofbits/skills`, `getsentry/skills`, `better-auth/skills`, `stripe/ai`, `docker/skills`, `microsoft/playwright-cli`, `cloudflare/skills`, `openai/skills`, `anthropics/skills`, `supabase`, `redis/agent-skills` (`redis-core`, + `redis-connections`/`redis-security` on-demand), `upstash/context7` (`find-docs`), `shadcn-ui/ui` (on-demand), `prisma/skills` (on-demand), `neondatabase/agent-skills` (on-demand), `clerk/skills` (on-demand), `obra/superpowers`, `impeccable`, `emil-design-eng`, `design-taste-frontend`, `hallmark`, `unslop`, `ponytail`, `modern-web-guidance`.
- **On-Demand Specialist Library (`159` skills, `0` standing tokens)**: Go, Rust, Django, Laravel, Prisma, Terraform, Cloudflare Workers, shadcn, Vite, pnpm, Neon, Clerk, Mobile/Expo, Load/Chaos Testing, Privacy/PII Compliance, ML, Office docs — indexed in `skills-library/on-demand/index.json`.

### Optional OpenCode v2 Runtime Extensions (`plugins/` & `opencode.example.json`)
When installed natively in OpenCode (`--target opencode`), `plugins/ecc-hooks/` adds runtime guardrails: pre-execution destructive-command confirmation, multi-language format/check (`prettier`/`biome`/`tsc`, `ruff`, `gofmt`/`go vet`, `rustfmt`/`cargo check`), polyglot exported-symbol preservation guard, test-aware secret scanning, compaction carryover, and rotating telemetry.

---

## Verification & Maintenance Commands

- `npm run check` — self-audit (`auto-improve.js --apply`) + 27-point `regression-check.js`
- `npm test` — structural, frontmatter, lane-table, agent, command & routing-surface checks
- `npm run scan` — content security scanner for all active `SKILL.md` files (`high=0`)
- `npm run gate` — multi-suite acceptance gate (`harness-gate.js check --fast`)
- `npm run eval` — 6-scenario golden benchmark (`--live` runs end-to-end prompts against your active LLM)
- `npm run bench` — routing benchmark (`scripts/evals/routing-bench.js`)

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for full details.
