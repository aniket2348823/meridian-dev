---
description: Set Ponytail minimalism level (lite | full | ultra | off)
---
Set Ponytail coding minimalism level: $ARGUMENTS

- If empty, use `full`.
- `lite`: build what's asked, plus name the simpler alternative in one line.
- `full`: enforce the 7-rung minimalism ladder (YAGNI -> reuse -> stdlib -> native -> existing dep -> 1-liner -> minimum clean code). Default standing stance.
- `ultra`: deletion before addition; ship the shortest working solution and challenge speculative requirements.
- `off` / `stop`: disable Ponytail for the rest of this session (also triggered by `"stop ponytail"` or `"normal mode"`).

Propagate `Ponytail: <level>` in every delegated subagent prompt while overridden. Never simplify away trust-boundary validation, security/`fp-check`, concurrency/migration safety, exported APIs, Boundary & Edge tests, or visual UI craft.
