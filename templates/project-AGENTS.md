# Project AGENTS.md

> Stamp this starter template into any repository root so Meridian Dev (or any `AGENTS.md`-compatible coding agent) knows your exact commands, boundaries, and verification gates on turn 1.

## Stack & Layout
- **Runtime / Language**: `<e.g. Node 22 / TypeScript 5 / Python 3.12>`
- **Framework / DB**: `<e.g. Next.js 15 App Router, Postgres 16, Redis>`
- **Key Directories**:
  - `src/` — application source
  - `tests/` — unit, integration, and E2E suites
  - `migrations/` — expand-contract SQL migrations

## Verified Commands (Run Before Claiming Done)
- **Install**: `<npm ci | pnpm install | uv sync>`
- **Typecheck**: `<npm run typecheck | mypy src>`
- **Lint / Format**: `<npm run lint | ruff check .>`
- **Test**: `<npm test | pytest>`
- **Build**: `<npm run build>`

## Architecture Boundaries & Invariants
- All external inputs validated at the HTTP/RPC boundary before entering services.
- Authn/authz and tenant ownership enforced inside service/repository queries.
- Database migrations are strictly backward-compatible (expand → migrate → contract).
- Never commit `.env`, API keys, tokens, or unredacted PII.

## Protected Files (Confirm Before Modifying)
- `<e.g. prisma/schema.prisma, terraform/prod/*, .github/workflows/release.yml>`

## Session Memory
- Record durable project decisions in `.agent-memory/DECISIONS.md` (or `.opencode-memory/DECISIONS.md` on OpenCode) with date and rationale.
- On resume, check `git status` and `git log -n 5` before trusting prior session notes.
