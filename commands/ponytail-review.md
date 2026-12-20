---
description: Review current diff exclusively for over-engineering and deletable bloat
agent: code-reviewer
subtask: true
---
Skills to load first: ponytail-review

Review the current git diff (or target files: $ARGUMENTS) exclusively for over-engineering, reinvented standard library, speculative abstractions, unrequested error-class hierarchies, and redundant dependencies.

1. Run `git diff --staged` and `git diff` (or inspect `$ARGUMENTS`).
2. Emit one concise line per finding: `file:line | what to cut | stdlib/native/simpler replacement`.
3. Never suggest removing trust-boundary validation, security checks, concurrency guards, or required public exports.
4. End with a one-line verdict (`CLEAN` or total lines/abstractions cuttable).
