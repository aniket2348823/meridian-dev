---
description: Run local skill content security scan + defensive code/dependency security audit
agent: security-reviewer
---

# Security Scan Command

Run automated defensive security verification across the Meridian Dev setup and target repository:

1. **Skill Content Security Gate**:
   Run `npm run scan` (`node <meridian-root>/scripts/checks/skill-scan.js`) and confirm `high=0` (blocks hidden instructions, bidi overrides, mojibake).
2. **Code, Config & Supply-Chain Audit**:
   Load `security-review`, `insecure-defaults`, `semgrep`, `supply-chain-risk-auditor`, and `fp-check` as applicable:
   - Run `npm audit --audit-level=high` / `pip-audit` (or lockfile audit) for the project.
   - Run Semgrep (`semgrep --config auto --metrics=off`) if installed, or trace high-risk auth/input/secret/CI surfaces directly.
   - Verify every CRITICAL/HIGH finding through `fp-check` (reachability + concrete `file:line` evidence) before reporting.
3. **Report**:
   Return exact commands, exit codes, and verified findings sorted by severity (CRITICAL → HIGH → MEDIUM), plus concrete minimal fixes.

$ARGUMENTS
