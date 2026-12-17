# HOLDOUT.md — encrypted routing holdout set

## Purpose

The 13-case routing bench (`scripts/evals/routing-bench.js`) was **tuned on itself**: the
same cases were used to pick greps, adjust skill descriptions, and measure
improvements. A score on it is not evidence of generalization. This holdout gives
the setup a **credible held-out routing measurement**: fresh cases authored by the
human, never seen by the AI developer while any routing change was made, stored
encrypted so the AI cannot read them and cannot tune to them.

## Who authors (HUMAN ONLY)

- **The human user authors the cases and holds the passphrase.**
- **The AI developer must never see the passphrase or the plaintext cases** —
  not in chat, not in files, not in logs, not in any command output it reads.
- If the AI can read a case, that case is burned and must be replaced.

## How to author (run as the human, in your own terminal)

Create a case file (JSON array), then:

```
node scripts/evals/holdout-init.js --from-file cases.json
```

You will be prompted for a passphrase twice (hidden input, min 8 characters,
must match). Suggested: **10+ diverse cases** spanning different lanes
(frontend, backend, data, security, infra, mobile, docs, tests, incident, …) so
the score is not a single-lane artifact.

Schema example (placeholder content):

```json
[
  {
    "prompt": "The <thing> keeps <verb> when <condition> — make it stop",
    "expected": "<skill-name-from-installed-skills-registry>",
    "greps": ["keyword1", "keyword2"]
  },
  {
    "prompt": "I need to <task description in natural language>",
    "expected": "<another-skill-name>"
  }
]
```

- `prompt` — natural-language user request, as a real user would write it.
- `expected` — skill name from the `installed-skills.json` registry; validated
  at init time (invalid names are rejected, nothing is written).
- `greps` — optional; auto-derived from the prompt when omitted (stopword list,
  token length ≥ 3, cap 4). Explicit greps must match
  `[A-Za-z0-9 .+_/-]` (letters, digits, space, `.`, `+`, `_`, `-`, `/`).
  Any other character is rejected at init time (exit 1, nothing written);
  holdout-check enforces the same allowlist again before greps reach any
  shell, so a hand-crafted `.enc` cannot smuggle cmd.exe metacharacters
  into routeB.

Output goes to `scripts/evals/holdout.enc` (override with `--out <path>`; existing
files are refused unless `--force`). Success prints the path, case count, and a
reminder that **the passphrase cannot be recovered** — store it yourself; there
is no reset.

## How to check (run as the human, in your own terminal)

```
node scripts/evals/holdout-check.js
```

Hidden passphrase prompt → decrypt → every case runs through routeA (2-grep
simulation) and routeB (`npx skills find`, 60 s timeout) → score is hit@1
(expected skill is the first candidate). Options: `--file <path>`,
`--route a|b|both` (default `both`).

### Output interpretation

```
holdout: <N>/<M> pass (routeA), <N>/<M> pass (routeB)
<opaqueid> A:PASS B:FAIL
<opaqueid> A:PASS B:PASS
holdout: total <ms>ms
```

- Aggregate line + one line per case, plus — when routeB runs — one fixed
  notice line (see Trust boundary). **Nothing else** — no prompt text, no
  greps, no expected skill names, no candidate lists. Per-case ids are
  `sha256(prompt).slice(0,8)`, opaque even to you without re-deriving them.
- Exit codes: `0` = completed (any score), `1` = harness error (missing
  file/registry/bad args), `2` = decrypt failure (wrong passphrase or corrupted
  file — printed as the single line `decrypt failed — wrong passphrase or
  corrupted file`, nothing else).
- Interpretation: report the two hit@1 numbers. Compare against the 11-case
  bench only as a sanity check — the holdout number is the one that counts,
  because the bench was tuned on itself.

## Trust boundary

- **routeA is fully local.** Candidate matching runs in-process against the
  `AGENTS.md` lane table + `installed-skills.json` registry — no network, no
  subprocess, no egress.
- **routeB transmits keywords to an external CLI.** It shells out to
  `npx -y skills find <greps>`: the case grep keywords are sent over the
  network to the npm registry / `skills` CLI, and `-y` auto-installs and runs
  whatever that package resolves to at run time (supply-chain exposure — an
  unpinned dependency you do not control).
- **For air-gapped secrecy run `--route a`** (local only). Whenever routeB is
  selected, holdout-check prints this one-line notice on stdout:
  `note: routeB sends keywords to external 'skills' CLI (use --route a for local-only)`.
- Supply-chain caveat: because of `-y`, the executing `skills` CLI version is
  whatever npx resolves on that run. If routeB results must be trusted, pin
  or pre-install the package yourself and audit it before use.

## Discipline rule (non-negotiable)

**The AI must never be given the passphrase nor the plaintext cases. Run
`holdout-check` in the user's own terminal, not through the agent.** The agent
may be told the exit code and the aggregate line if the user chooses to share
them; it must never be handed the passphrase, the case file, or an
`--passphrase-env` value. Cases are write-once: any case the AI has seen is
removed and replaced.

## Test-only escape hatch

### Non-interactive passphrase policy

- The **only** supported non-interactive channel for both scripts is
  `--passphrase-env <VAR>` (test-only). It behaves identically in
  `holdout-init.js` and `holdout-check.js`: the passphrase is read from the
  named environment variable instead of the hidden prompt (min 8 characters).
- Any other non-TTY attempt is rejected with a clear error (exit 1) — stdin
  is never used as a passphrase channel.
- Environment variables are visible to any process on the machine that can
  read the process environment (and they leak into shell history, child
  processes, and CI logs). **`--passphrase-env` must never hold the REAL
  holdout passphrase** — test fixtures only.

### Usage

For automated testing only, both scripts accept:

```
node scripts/evals/holdout-init.js --from-file cases.json --passphrase-env HOLDOUT_TEST_PASS
node scripts/evals/holdout-check.js --passphrase-env HOLDOUT_TEST_PASS
```

`HOLDOUT_TEST_PASS` (or any var name you pass) supplies the passphrase from the
environment instead of the hidden prompt. **Test-only** — never use it for the
real holdout; environment variables leak into shell history, child processes,
and CI logs. If stdin is piped and no TTY is available, init requires this flag
(with `--from-file`); otherwise the passphrase prompt fails with a clear error
(exit 1) instead of hanging or exiting silently.

## Cryptographic reference

| Field | Value |
|---|---|
| Envelope | `{"v":1,"kdf":"scrypt","salt":b64,"iv":b64,"ct":b64,"tag":b64}` (single JSON file, `scripts/evals/holdout.enc`) |
| Cipher | AES-256-GCM, 16-byte random IV, 16-byte auth tag |
| KDF | scrypt(passphrase, salt, N=2^15, r=8, p=1) → 32-byte key |
| Salt | 16 random bytes, unique per file |
| Key memory cap | 128 MiB (`maxmem`) |

The passphrase is never written to disk by either script, never logged, never
defaulted. GCM's auth tag makes any byte-flip in salt/iv/ct/tag fail closed as
a decrypt error (exit 2).
