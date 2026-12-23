# TOS-05 - Desktop trust boundary

The only webview is the local organizer window `main`. The tray and scheduler run in Rust.
OAuth opens the system browser and returns to a Rust loopback listener. Neither that browser
nor a remote page receives a capability. The production policy denies unspecified resources,
forms, base changes and framing. Tauri keeps its generated CSP protections enabled.

| Source | Reason |
| --- | --- |
| self for scripts, CSS, images and fonts | Vite chunks including lazy XLSX, favicon and Urbanist |
| inline styles | React layout, animation, charts and user backdrop styles |
| data images | local previews, QR codes and SVG backgrounds |
| ipc protocol and http://ipc.localhost | Tauri invoke transport including WebView2 |
| dev only inline scripts, self connections and ws://localhost:1420 | Vite React refresh and local HMR |

No renderer network exception for Google, banks, FX or messaging. Rust handles those
requests. Blob export uses an anchor download. It needs no fetch or script permission.

## Local capability

The exhaustive lists are in `src-tauri/capabilities/default.json` and
`src-tauri/permissions/organizer.toml`. Defining an app permission activates Tauri's
application command ACL. Review new commands explicitly.

| Rights | Reason |
| --- | --- |
| window minimize, toggle maximize, close and drag | frameless title bar |
| event listen and unlisten | reminder subscriptions |
| path resolve directory and join | reconstruct local attachment destinations |
| SQL load, execute and select | local SQLite repositories and migrations |
| notification permission query, request and notify | desktop reminders |
| dialog open/save and fs text read/write | selected files and JSON backups |
| runtime probe, reminder failures, DB path and backup | isolated smoke profile, diagnostics and SQLite export |
| bank, exchange rate and messenger requests | existing native connectors |
| vault CRUD and status | connector credentials and status indicators |
| Google/Gmail OAuth and Drive encryption settings | native authentication and DPAPI key management |
| Drive structure, listing, text/file transfer and DB backup/restore | sync and recovery |
| attachment save, preview, open and delete | offline attachment cache |

The dialog plugin grants dynamic file scope shared for the session. Native import and
SQLite export check that scope. It does not distinguish between open and save grants.
Drive file transfer uses the attachment cache. Status is boolean only. Generic vault
reads and writes exclude native OAuth bundles and Drive key material. Gmail disconnect
still needs deletion of its legacy entry. Generic connector credentials remain accessible
to trusted main code for compatibility. HTTP failures omit response bodies and request URLs.
Legacy telegram_api_get, gmail_fetch_feed, messenger_http_get and drive_delete_file
retain their Rust signatures but have no current UI callers and receive no grant.

## Verification

Run `node --test tests/security.test.mjs` alongside the project suites. The isolated
Windows runtime probe checks denial of the app version command and a data URL fetch,
notification permission lookup, event subscription, SQLite, DPAPI, tray and scheduler.
The probe does not request a notification, sign in or contact live services.
Unit tests cover PKCE and callback handling, notification scheduling, reserved vault
entries, file boundaries and attachment round trips. Manual release checks still include
interactive dialogs, a real system toast, Google consent and live sync.
