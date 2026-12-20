# Security Policy

## Scope

This policy covers security issues in **Meridian Dev**, including:

- **Prompt-injection or hidden-directive risks** in `AGENTS.md`, `agents/`, `commands/`, `skills/`, or `skills-library/on-demand/`
- **Installer safety issues** in `bin/install.js`, `scripts/install.sh`, or `scripts/install.ps1` (path traversal, unintended file overwrite outside target boundaries, unsafe `--uninstall` behavior)
- **Runtime hook bypasses or secret leakage** in `plugins/ecc-hooks/` or `plugins/caveman/`
- **Supply-chain or CI workflow weaknesses** in `.github/workflows/ci.yml` or `scripts/`

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities.

Instead, report privately via **GitHub Security Advisories** (`Security` → `Report a vulnerability` on [`aniket2348823/meridian-dev`](https://github.com/aniket2348823/meridian-dev/security)) with:

1. Affected file path(s) and commit SHA
2. Minimal reproduction steps or proof-of-concept input
3. Impact assessment and suggested remediation (if known)

## Automated Security Controls

Every commit is checked by `npm run scan` (`scripts/checks/skill-scan.js`) across all active and on-demand skill files to enforce `high = 0` against hidden directives, injection payloads, and unsafe patterns, and `plugins/ecc-hooks/` enforces pre-execution confirmation for destructive shell commands and test-aware secret scanning.
