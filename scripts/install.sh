#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

# If user passes --target / --list / --help, delegate directly to the universal installer
if [ "${1:-}" = "--target" ] || [ "${1:-}" = "-t" ] || [ "${1:-}" = "--list" ] || [ "${1:-}" = "--help" ] || [ "${1:-}" = "-h" ]; then
  exec node "$ROOT/bin/install.js" "$@"
fi

echo "[1/5] Installing Node dependencies..."
npm install

if [ ! -f "opencode.json" ]; then
  echo "[2/5] Creating opencode.json from opencode.example.json..."
  cp opencode.example.json opencode.json
else
  echo "[2/5] Keeping existing opencode.json..."
fi

echo "[3/5] Running self-audit, security scan, audits, and eval..."
npm run check
npm run scan
node scripts/evals/final-audit.js
node scripts/evals/probe-corpus.js
npm run bench
npm run eval

if [ -f ".opencode-memory/harness-gate.json" ]; then
  echo "[4/5] Running harness-gate check against local baseline..."
  npm run gate
else
  echo "[4/5] No local harness-gate baseline yet — skipping gate check (run 'npm run gate:baseline' once OpenCode is running)."
fi

echo "[5/5] Reloading OpenCode configuration (if opencode CLI is on PATH)..."
if command -v opencode >/dev/null 2>&1; then
  opencode reload
fi
echo "Setup complete!"
