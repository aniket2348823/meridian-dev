---
name: insecure-defaults
description: Detect fail-open security defaults, fallback secrets, permissive CORS/auth, weak crypto, and debug flags. Use during security audits or config reviews.
metadata:
  origin: trailofbits/skills
---

# Insecure defaults audit

**1. Check the corpus is there.**

```
ls -1 ${CLAUDE_PLUGIN_ROOT}/references
```

Must list `*.md` files. If it errors or lists none, **stop and say so**. Don't search
elsewhere, don't guess, don't run the audit anyway.

**2. Run it.** `Workflow` tool:

```
name: "insecure-defaults:audit-pipeline"
args: { scope: "$1" or ".", pluginRoot: "${CLAUDE_PLUGIN_ROOT}" }
```

Pass the `${CLAUDE_PLUGIN_ROOT}` value as printed above; it's already the real path.

**3. Print the result**, by `status`:

- `findings`, `no-findings-confirmed`: print `report`.
- `no-candidates`: the sweeps ran and matched nothing, which is a real result. There is
  no `report`; print `note`, including its point that this is not proof of absence.
- `report-failed`: the audit completed but the write-up died. Print `note`, then present
  `findings`, `refuted` and `coverage` yourself.
- anything else: the audit **didn't complete**, so it isn't a clean result. Print `note`
  and say the run failed.
