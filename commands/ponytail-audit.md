---
description: Whole-repo read-only audit for over-engineering, dead abstractions, and bloat
agent: code-reviewer
subtask: true
---
Skills to load first: ponytail-review

Perform a read-only whole-repo bloat audit (scope: $ARGUMENTS or repository root). Do not modify any files.

1. Inspect `package.json` / `pyproject.toml` / `go.mod` / `Cargo.toml` and core source directories for:
   - Single-implementation interfaces, unused factories, speculative DI wrappers, and custom error-class hierarchies
   - Dependencies replaceable by stdlib or native platform features
   - Duplicated helpers or over-abstracted utility layers
2. Return a ranked Top-10 cut list (`Rank | Location | What to Delete/Simplify | Replacement | Estimated LOC/Dep Saved`).
3. Respect hard safety boundaries: never recommend deleting security controls, input validation, migration locks, or public APIs.
