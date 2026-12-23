$ErrorActionPreference = 'Stop'
$env:PATH = "$env:USERPROFILE\.cargo\bin;$env:PATH"
Set-Location (Split-Path $PSScriptRoot)
foreach ($tool in 'git','gh','node','npm.cmd','rustup','cargo','rustc','rustfmt','cargo-clippy') {
    Get-Command $tool -ErrorAction Stop | Out-Null
    & $tool --version
    if ($LASTEXITCODE) { throw "$tool unavailable" }
}
if ((git rev-parse --show-toplevel) -ne ($PWD.Path.Replace('\','/'))) { throw 'Expected repository root' }
if ((git rev-parse --show-object-format) -ne 'sha256') { throw 'Clone a fresh SHA256 checkout' }
foreach ($url in @((git remote get-url origin),(git remote get-url --push origin))) {
    if ($url -notmatch '^(https://github\.com/|git@github\.com:)kinex13/TauriOS(\.git)?$') { throw 'Unexpected origin' }
}
$branch = git branch --show-current
if (!$branch) { throw 'Detached HEAD' }
if ($branch -eq 'main') { Write-Warning 'Create a feature branch before editing' }
git status --short --branch
gh auth status --hostname github.com *> $null
if ($LASTEXITCODE) { throw 'Run gh auth login' }
$main = gh api repos/kinex13/TauriOS/branches/main --jq .commit.sha
if ($LASTEXITCODE -or $main -notmatch '^[0-9a-f]{64}$' -or (git ls-remote origin refs/heads/main) -ne ($main + [char]9 + 'refs/heads/main')) { throw 'Cannot verify remote main' }
if ((git rev-parse origin/main) -ne $main) { throw 'Run git fetch origin and review changes' }
git merge-base HEAD origin/main | Out-Null
if ($LASTEXITCODE) { throw 'Unrelated history' }
if ((node -v) -ne 'v26.15.1' -or (rustc -V) -notlike 'rustc 1.100.1 *') { Write-Warning 'CI uses Node 26.15.1 and Rust 1.100.1' }
Write-Output "Verified origin/main $main"
