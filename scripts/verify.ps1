$ErrorActionPreference = 'Stop'
$env:PATH = "$env:USERPROFILE\.cargo\bin;$env:PATH"
Set-Location (Split-Path $PSScriptRoot)

function Invoke-VerificationStep {
    param([string]$Command, [Parameter(ValueFromRemainingArguments)] [string[]]$Arguments)
    Write-Host ">>> $Command $Arguments"
    & $Command @Arguments
    if ($LASTEXITCODE) { throw "$Command $Arguments failed ($LASTEXITCODE)" }
}

Invoke-VerificationStep npm.cmd run check:metadata
Invoke-VerificationStep npm.cmd run typecheck
Invoke-VerificationStep npm.cmd test
Invoke-VerificationStep npm.cmd run format:check
Invoke-VerificationStep npm.cmd run build
if (!(Test-Path dist/index.html -PathType Leaf)) { throw 'Missing dist/index.html' }
Invoke-VerificationStep npm.cmd run test:ui
$manifest = 'src-tauri/Cargo.toml'
Invoke-VerificationStep cargo fmt '--manifest-path' $manifest '--all' '--' '--check'
Invoke-VerificationStep cargo test '--locked' '--manifest-path' $manifest
Invoke-VerificationStep cargo clippy '--locked' '--manifest-path' $manifest '--all-targets' '--' '-D' warnings
Invoke-VerificationStep npm.cmd run test:windows
