# TauriOS — Project Rules

## Windows Shell & Toolchain Guardrails
- Always invoke `npm.cmd` and `npx.cmd` instead of `npm` / `npx` in Windows PowerShell 5.1 (system execution policy blocks `npm.ps1`).
- Before running `cargo` or `npm.cmd run tauri dev`, ensure Rust is on `PATH`:
  ```powershell
  $env:PATH = "$env:USERPROFILE\.cargo\bin;$env:PATH"
  ```
- `life-organizer.exe` uses frameless windows (`decorations: false`) and minimizes to the Windows system tray on close. Before restarting `npm.cmd run tauri dev`, check for an active `life-organizer` process and stop it (`Stop-Process -Name "life-organizer" -Force -ErrorAction SilentlyContinue`) to avoid port `1420` and Cargo lock conflicts.

## Architecture & Verification
- Preserve the **local-first** model (SQLite + offline attachment cache in `app_data_dir/attachments/`, synced to `TauriOS/{sync,backups,attachments}` in Google Drive).
- Keep secrets (OAuth tokens, bank tokens, Drive AES-256-GCM key) in Rust DPAPI vault (`src-tauri/src/secure_store.rs`), never in plaintext `localStorage`.
- After code changes, run the full verification suite:
  1. `npm.cmd run build` (`tsc && vite build`)
  2. `node --test tests/data-layer.test.mjs tests/finance.test.mjs tests/note-drafts.test.mjs tests/attachments.test.mjs tests/sync.test.mjs`
  3. `$env:PATH = "$env:USERPROFILE\.cargo\bin;$env:PATH"; cargo test --manifest-path src-tauri/Cargo.toml`
