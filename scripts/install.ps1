# Cross-platform Windows bootstrap for Meridian Dev (OpenCode native or any --target <tool>)
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root

if ($args.Count -gt 0 -and ($args[0] -in @("--target", "-t", "--list", "--help", "-h"))) {
  & node (Join-Path $Root "bin\install.js") @args
  exit $LASTEXITCODE
}

function Invoke-Checked {
  param([string]$Label, [scriptblock]$Cmd)
  Write-Host $Label
  & $Cmd
  if ($LASTEXITCODE -ne 0) {
    throw "Failed ($LASTEXITCODE): $Label"
  }
}

Invoke-Checked "[1/5] Installing Node dependencies..." { npm install }

if (-not (Test-Path "opencode.json")) {
  Write-Host "[2/5] Creating opencode.json from opencode.example.json..."
  Copy-Item "opencode.example.json" "opencode.json"
} else {
  Write-Host "[2/5] Keeping existing opencode.json..."
}

Invoke-Checked "[3/5] Running self-audit and security scan..." { npm run check }
Invoke-Checked "[3b/5] Running content security scan..." { npm run scan }
Invoke-Checked "[3c/5] Running final-audit, probe-corpus, routing-bench, and eval..." {
  node scripts/evals/final-audit.js
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
  node scripts/evals/probe-corpus.js
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
  npm run bench
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
  npm run eval
}

if (Test-Path ".opencode-memory\harness-gate.json") {
  Invoke-Checked "[4/5] Running harness-gate check against local baseline..." { npm run gate }
} else {
  Write-Host "[4/5] No local harness-gate baseline yet — skipping gate check (run 'npm run gate:baseline' once OpenCode is running)."
}

Write-Host "[5/5] Reloading OpenCode configuration (if opencode CLI is on PATH)..."
if (Get-Command opencode -ErrorAction SilentlyContinue) {
  opencode reload
  if ($LASTEXITCODE -ne 0) { throw "opencode reload failed ($LASTEXITCODE)" }
}
Write-Host "Setup complete!"
