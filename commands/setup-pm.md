---
description: Detect and configure project package manager (npm, pnpm, yarn, bun, uv)
agent: build
---

# Setup Package Manager

Detect and configure the active package manager for the current project: $ARGUMENTS

## Workflow

1. **Inspect lockfiles**: Check for `pnpm-lock.yaml`, `yarn.lock`, `bun.lockb`/`bun.lock`, `package-lock.json`, `uv.lock`, or `pyproject.toml`.
2. **Check global/project config**: Check `packageManager` field in `package.json`.
3. **Verify CLI**: Run `<pm> --version` to confirm availability.
4. **Report**: Summarize detected package manager and recommended install/test commands.
