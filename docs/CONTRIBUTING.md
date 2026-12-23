# Desktop contributions

Use the SHA-256 checkout named TauriOS. Leave older SHA-1 directories and their pending edits intact. To recover a compatible checkout, clone https://github.com/kinex13/TauriOS.git into a new directory with current Git for Windows. Compare the full origin/main ID with GitHub using the doctor below. Review any local-only changes separately before porting them.

## Ownership

- The coordinator records scope in GitHub Issues, verifies the base and assigns non-overlapping files. The coordinator integrates changes and owns PR publication.
- The UI designer owns visual intent, CSS order and design review. Keep the imports in src/index.css in cascade order. Later overrides are deliberate.
- QA runs the isolated preview and verification suite, records reproduction steps and supplies screenshots and diffs. Never use personal data, real credentials or live services.
- An independent reviewer checks the diff, isolation, regressions, baseline changes and CI evidence. Return blocking findings to the coordinator before merge.

## Protected main in Windows PowerShell

Use Node 26.15.1, Rust 1.100.1 with rustfmt and clippy, MSVC build tools, WebView2 and Edge. Authenticate with gh auth login. Run each step only after the preceding step succeeds.

```powershell
$env:PATH = "$env:USERPROFILE\.cargo\bin;$env:PATH"
git fetch origin
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/doctor.ps1
git switch -c feature/example origin/main
npm.cmd ci
# Edit, then verify and stage only reviewed paths.
npm.cmd run verify
git diff --cached --check
git commit -m 'Describe the change'
git push -u origin HEAD
gh pr create --base main --fill
gh pr checks --required --watch
gh pr checks
gh pr merge --squash --match-head-commit (git rev-parse HEAD)
git fetch origin
gh pr view --json state,mergeCommit
```

Inspect all results and obtain required reviews before merge. Never bypass protection or force-push main. If the head changes, repeat verification and review. After merge switch to main and fast-forward only.

The [runtime spec](CI-AND-RUNTIME-SPEC.md) describes the intended checks. The [PR matrix](../.github/workflows/pr.yml) defines the active gates. After npm.cmd ci, verify runs metadata, types, Node tests, formatting, production build and dist check, Playwright, Rust formatting, locked tests, Clippy with warnings denied and two Windows runtime launches. The manual live workflow is separate. Doctor contacts GitHub and is separate from verification.

Use npm.cmd run preview:desktop for disposable demo data. Close the preview to discard changes, even if the button mentions the tray. A startup sync warning is expected because preview disables external service commands. Run npm.cmd run preview:desktop -- --check for a SQLite and WebView profile check. Keep production data out of test fixtures.

After a build, npm.cmd run test:ui compares screenshots to tests/baselines. Inspect artifacts/ui-check and the frontend CI artifact on failure. Only refresh intentionally with node scripts/ui.mjs --update-snapshots after reviewing design changes. Inspect and commit the PNG changes with the code.

## Cloudflare investigation

Both [PR 2](https://github.com/kinex13/TauriOS/pull/2) and [PR 3](https://github.com/kinex13/TauriOS/pull/3) merged despite a failed Workers Builds check for taurios.

| PR | GitHub check | Cloudflare build ID |
| --- | --- | --- |
| 2 | [158387025708](https://github.com/kinex13/TauriOS/runs/158387025708) | 2f203b87-b187-4d46-85ec-a792ced0ad5a |
| 3 | [158660239788](https://github.com/kinex13/TauriOS/runs/158660239788) | c6638fc8-7607-480f-b9c9-cd07a5f0b81f |

Inspect with `gh api repos/kinex13/TauriOS/check-runs/158387025708 --jq .output` and repeat for the second ID. Both summaries link to the dashboard with no log text and zero annotations. The failure occurs in an external integration. Authenticated Cloudflare build logs were unavailable, so the failed command and cause remain unknown. A project owner can open the linked builds and compare the first failing step, build root and deploy command against any intended web deployment.

Tauri packages local dist assets via src-tauri/tauri.conf.json. Neither the desktop build nor the PR matrix requires a Worker. There is no tracked Wrangler configuration. GitHub branch protection requires the aggregate required check. Confirm whether a separate web deployment is intended before changing the project integration. No account settings were changed.
