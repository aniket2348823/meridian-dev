---
name: powershell-patterns
description: "Windows automation with PowerShell 7: pipelines, error handling, paths, jobs, REST, registry, services, Pester. Use when writing, reviewing, or debugging .ps1 scripts."
license: MIT
---

# PowerShell patterns

Production idioms for PowerShell 7 (`pwsh`). Windows-first, cross-platform aware.

## Safety defaults for any script

```powershell
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true   # PS 7.3+
```

- `-ErrorAction Stop` on cmdlets whose failure matters.
- `try/catch/finally` around anything that mutates state; never swallow.
- `Write-Error` for recoverable, `throw` for fatal. `Write-Host` = UI only.

## Paths

```powershell
$p = Join-Path $PSScriptRoot 'data' 'input.csv'
if (-not (Test-Path -LiteralPath $p)) { throw "missing: $p" }
$full = [IO.Path]::GetFullPath($p)
$leaf = Split-Path -Leaf $p
$dir  = Split-Path -Parent $p
```

- Prefer `-LiteralPath` when the name may contain `[ ] * ?`.
- Never string-concatenate with `\`; use `Join-Path`.
- `$PSScriptRoot` for script-relative, `$HOME` / `$env:USERPROFILE` for user data.

## Objects, not text

```powershell
Get-ChildItem -File |
  Where-Object Extension -eq '.log' |
  Select-Object Name, Length, LastWriteTime |
  Sort-Object LastWriteTime -Descending

[pscustomobject]@{ Name = 'x'; Count = 3 }
```

- Filter left, shape right. Avoid `Format-Table` for data — it destroys objects.
- `ForEach-Object` streams; `foreach` is faster in tight loops.

## Hot loop performance

```powershell
$list = [System.Collections.Generic.List[object]]::new()
foreach ($i in 1..10000) { $list.Add($i) }   # not $arr += $i
```

- `+=` on arrays is O(n²). Use `List[T]`, `StringBuilder`, or pipeline.
- Measure before changing: `Measure-Command { ... }`.
- `[regex]::Match` beats repeated `-match` in loops.

## Processes and jobs

```powershell
$proc = Start-Process -FilePath $exe -ArgumentList $args -PassThru -NoNewWindow
$proc.WaitForExit(30000) | Out-Null
if (-not $proc.HasExited) { $proc.Kill() }
$proc.ExitCode
```

```powershell
1..5 | ForEach-Object -Parallel {
  Invoke-RestMethod "https://api.example.com/item/$_"
} -ThrottleLimit 5
```

- `Start-Job` = separate process (slow, isolated). `ThreadJob` / `-Parallel` = same process (fast, shared state).
- Always set a timeout; always check `HasExited`.

## REST

```powershell
$headers = @{ Authorization = "Bearer $env:API_TOKEN" }
$body = @{ name = 'x' } | ConvertTo-Json -Depth 10
$r = Invoke-RestMethod -Uri $uri -Method Post -Headers $headers `
  -ContentType 'application/json' -Body $body -TimeoutSec 30
```

- `Invoke-RestMethod` parses JSON; `Invoke-WebRequest` gives headers/status.
- `-SkipHttpErrorCheck` (PS7) to inspect 4xx bodies instead of catching.
- Retry with backoff on 429/5xx; never on 4xx.
- `[Net.ServicePointManager]::SecurityProtocol` is a Windows PowerShell 5.1 workaround only.

## JSON / CSV / encoding

```powershell
$obj = Get-Content $f -Raw | ConvertFrom-Json -Depth 50
$obj | ConvertTo-Json -Depth 50 | Set-Content $f -Encoding utf8NoBOM
Import-Csv $f -Delimiter ';' | Export-Csv $out -NoTypeInformation -Encoding utf8
```

- Default `ConvertTo-Json` depth is 2 — silent truncation. Always pass `-Depth`.
- Write UTF-8 no BOM for files consumed by other tools: `-Encoding utf8NoBOM`.

## Registry, services, tasks

```powershell
Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Run'
Get-Service -Name 'Spooler' | Restart-Service -WhatIf
Get-ScheduledTask -TaskName 'X' | Start-ScheduledTask
```

- Registry writes need elevation; use `-WhatIf` first on destructive calls.
- Prefer `Get-CimInstance` over `Get-WmiObject` (removed in PS7).

## Security

- Execution policy is not a security boundary; code signing is.
- Never build commands by string concatenation from user input — use argument arrays.
- Do not log secrets; pass via `$env:` or `Get-Credential`, never literals.
- `-EncodedCommand` is for transport, not obfuscation.

## Testing

```powershell
# Pester 5
Describe 'Get-Thing' {
  It 'returns expected shape' {
    (Get-Thing -Id 1).Name | Should -Be 'x'
  }
}
Invoke-Pester -Output Detailed
```

## Pitfalls

| Pitfall | Fix |
|---|---|
| `$arr += $x` in loop | `List[T]` / StringBuilder |
| `ConvertTo-Json` depth 2 | `-Depth 50` |
| Wildcard chars in path | `-LiteralPath` |
| Comparing `$null` on left | `$null -eq $x` |
| `Write-Host` in functions | return objects |
| Unbounded `Get-ChildItem -Recurse` | scope path, `-Depth`, filter early |
| PS5 vs PS7 divergence | pin `#Requires -Version 7.0` |
