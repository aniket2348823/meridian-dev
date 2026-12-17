---
name: skills-library
description: "On-demand router into 159 indexed specialist stack skills (Go, Rust, Django, Laravel, Prisma, Terraform, Cloudflare, shadcn, Vite, pnpm, Neon, Clerk, Mobile/Expo, Load/Chaos, Privacy/PII, ML, Office) at 0 standing tokens."
license: Apache-2.0
compatibility: opencode
---

# Skills Library Router

Active core skills load natively. This router indexes the curated on-demand library so specialist stacks cost **0 standing tokens** until actually needed.

Root: `~/.config/opencode/skills-library/`

| Library | Count | Index |
|---|---|---|
| `on-demand/<name>/SKILL.md` | 159 (Go, Rust, Django, Laravel, Prisma, Terraform, Cloudflare, shadcn, Vite, pnpm, Neon, Clerk, Mobile/Expo, Load/Chaos, Privacy/PII, ML, Office, extra UI) | `on-demand/index.json` |

## Protocol (follow exactly)

1. Turn the task into 2–4 keywords.
2. Grep the catalog `~/.config/opencode/skills-library/on-demand/index.json` once (never walk the whole tree).
3. `read` **at most 2** matching `SKILL.md` files directly from `~/.config/opencode/skills-library/on-demand/<name>/SKILL.md`.
4. **Relevance gate**: if none of the top-3 hits directly solves the task, declare MISS and work directly — never load a near-miss skill and **never auto-install** external skills silently.
