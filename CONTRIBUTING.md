# Contributing to Meridian Dev

Contributions that improve routing accuracy, skill quality, harness compatibility, or verification rigor are welcome.

## Development Workflow

1. Fork the repository and create a focused branch from `main`.
2. Keep changes minimal, scoped, and aligned with [`AGENTS.md`](AGENTS.md):
   - **Zero hardcoded `model:` fields** inside `agents/*.md`.
   - **Two-tier skill budget**: core vendor skills belong in `skills/` only when broadly needed; stack-specific skills belong in `skills-library/on-demand/` with an entry in `skills-library/on-demand/index.json` (`0` standing tokens).
   - **Deterministic routing**: keep the 12 priority lanes in `AGENTS.md` non-overlapping, with every referenced skill and agent resolvable by `scripts/lib/registry.js`.
   - **Portability**: avoid machine-specific paths and keep `bin/install.js` zero-dependency (Node.js built-ins only).
3. Run the verification suite locally before opening a pull request.

## Required Verification Checks

All pull requests must pass the full verification suite with zero regressions:

```bash
npm test            # Structural, frontmatter, lane-order & agent-contract suite
npm run scan        # Prompt-injection, hidden-directive & mojibake scanner (high=0)
npm run audit       # Lane integrity & registry audit
npm run bench       # 12-case routing benchmark (no hit@3 regressions)
npm run eval        # 6-scenario golden routing & fixture evals
```

If you modify `bin/install.js` or any harness manifest (`.claude-plugin/`, `.cursor-plugin/`, `.codex-plugin/`, `gemini-extension.json`), also verify:

```bash
node bin/install.js --list
node bin/install.js --target cursor --dest /tmp/meridian-smoke --dry-run
```

## Pull Request Guidelines

- Use clear, conventional commit messages (e.g., `fix(installer): ...`, `feat(skills): ...`, `docs(readme): ...`).
- Describe **why** the change is needed and include the exact command output proving verification passed.
- Never commit secrets, personal API keys, local `.env` files, or `.opencode-memory/` runtime artifacts.
