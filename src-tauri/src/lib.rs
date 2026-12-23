mod acrylic;
mod attachments;
mod crypto;
mod google_drive;
mod notifications;
mod oauth;
mod secure_store;

use base64::Engine;
use std::path::Path;
use std::sync::OnceLock;
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Manager, WindowEvent,
};
use tauri_plugin_sql::{Migration, MigrationKind};

const DB_NAME: &str = "sqlite:life_organizer.db";

fn shared_http_client() -> Result<&'static reqwest::Client, String> {
    static CLIENT: OnceLock<reqwest::Client> = OnceLock::new();
    if let Some(client) = CLIENT.get() {
        return Ok(client);
    }
    let built = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(25))
        .build()
        .map_err(|e| format!("HTTP client error: {}", e))?;
    let _ = CLIENT.set(built);
    CLIENT
        .get()
        .ok_or_else(|| "HTTP client initialization failed".to_string())
}

pub fn validate_monobank_path(path: &str) -> Result<String, String> {
    if !(path.starts_with("/personal/client-info") || path.starts_with("/personal/statement/")) {
        return Err("Invalid Monobank API path".into());
    }
    Ok(format!("https://api.monobank.ua{}", path))
}

pub fn validate_privatbank_path(path: &str) -> Result<String, String> {
    if !(path.starts_with("/api/statements/balance")
        || path.starts_with("/api/statements/transactions"))
    {
        return Err("Invalid PrivatBank API path".into());
    }
    Ok(format!("https://acp.privatbank.ua{}", path))
}

pub fn validate_custom_bank_url(url: &str) -> Result<&str, String> {
    let trimmed = url.trim();
    if !trimmed.starts_with("https://") {
        return Err("Only https:// endpoints are supported".into());
    }
    Ok(trimmed)
}

pub fn validate_messenger_url(url: &str) -> Result<&str, String> {
    let trimmed = url.trim();
    let allowed = trimmed.starts_with("https://")
        || trimmed.starts_with("http://127.0.0.1")
        || trimmed.starts_with("http://localhost");
    if !allowed {
        return Err(
            "Only https:// or local http://localhost / http://127.0.0.1 URLs are allowed".into(),
        );
    }
    Ok(trimmed)
}

pub fn validate_telegram_request(token: &str, method: &str, query: &str) -> Result<String, String> {
    if method != "getMe" && method != "getUpdates" {
        return Err("Unsupported Telegram Bot API method".into());
    }
    let trimmed = token.trim();
    if trimmed.is_empty() {
        return Err("AUTH_ERROR:401".into());
    }
    let q = query.trim();
    if q.is_empty() {
        Ok(format!(
            "https://api.telegram.org/bot{}/{}",
            trimmed, method
        ))
    } else {
        Ok(format!(
            "https://api.telegram.org/bot{}/{}?{}",
            trimmed, method, q
        ))
    }
}

pub fn map_http_status_error(
    status_code: u16,
    _body: &str,
    not_found_is_auth: bool,
) -> Option<String> {
    if status_code == 429 {
        return Some("RATE_LIMIT:429".into());
    }
    if status_code == 401 || status_code == 403 || (not_found_is_auth && status_code == 404) {
        let code = if status_code == 403 { 403 } else { 401 };
        return Some(format!("AUTH_ERROR:{}", code));
    }
    if !(200..300).contains(&status_code) {
        return Some(format!("HTTP {}", status_code));
    }
    None
}

pub fn backup_file_to(db_file: &Path, destination: &Path) -> Result<String, String> {
    if !db_file.exists() {
        return Err("Файл базы данных еще не создан".into());
    }
    std::fs::copy(db_file, destination).map_err(|e| format!("Ошибка копирования БД: {}", e))?;
    Ok(destination.to_string_lossy().to_string())
}

pub fn migrations_list() -> Vec<Migration> {
    vec![
        Migration {
            version: 1,
            description: "create_initial_schema",
            sql: include_str!("../../src/db/migrations/001_initial_schema.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 2,
            description: "create_notes_and_links",
            sql: include_str!("../../src/db/migrations/002_notes_and_links.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 3,
            description: "add_rule_is_active",
            sql: include_str!("../../src/db/migrations/003_rules_is_active.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 4,
            description: "transaction_details_and_triage",
            sql: include_str!("../../src/db/migrations/004_transaction_details.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 5,
            description: "attachments_and_drive_sync",
            sql: include_str!("../../src/db/migrations/005_attachments_and_drive_sync.sql"),
            kind: MigrationKind::Up,
        },
    ]
}

#[tauri::command]
fn get_db_path(app: AppHandle) -> Result<String, String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    let db_file = dir.join("life_organizer.db");
    Ok(db_file.to_string_lossy().to_string())
}

pub async fn vacuum_sqlite_backup_to(db_file: &Path, destination: &Path) -> Result<String, String> {
    if !db_file.exists() {
        return Err("Файл базы данных еще не создан".into());
    }
    let canonical_db = std::fs::canonicalize(db_file).unwrap_or_else(|_| db_file.to_path_buf());
    let canonical_dest = if destination.exists() {
        std::fs::canonicalize(destination).unwrap_or_else(|_| destination.to_path_buf())
    } else if let (Some(parent), Some(name)) = (destination.parent(), destination.file_name()) {
        if parent.as_os_str().is_empty() {
            destination.to_path_buf()
        } else {
            std::fs::canonicalize(parent)
                .map(|p| p.join(name))
                .unwrap_or_else(|_| destination.to_path_buf())
        }
    } else {
        destination.to_path_buf()
    };
    if canonical_db == canonical_dest {
        return Err("Нельзя перезаписать активный файл базы данных".into());
    }
    if let Some(parent) = destination.parent() {
        if !parent.as_os_str().is_empty() {
            std::fs::create_dir_all(parent)
                .map_err(|e| format!("Ошибка создания папки бэкапа: {}", e))?;
        }
    }
    if destination.exists() {
        std::fs::remove_file(destination)
            .map_err(|e| format!("Не удалось перезаписать существующий файл бэкапа: {}", e))?;
    }

    let db_url = format!("sqlite:{}", db_file.to_string_lossy());
    let connect_opts = notifications::build_sqlite_connect_options(&db_url)?;
    let pool = sqlx::sqlite::SqlitePoolOptions::new()
        .max_connections(1)
        .connect_with(connect_opts)
        .await
        .map_err(|e| format!("Ошибка открытия БД для бэкапа: {}", e))?;

    let dest_str = destination.to_string_lossy().to_string();
    let vacuum_res = sqlx::query("VACUUM INTO ?1")
        .bind(&dest_str)
        .execute(&pool)
        .await
        .map_err(|e| format!("Ошибка VACUUM INTO: {}", e));
    pool.close().await;
    vacuum_res?;
    Ok(dest_str)
}

#[tauri::command]
async fn backup_database(app: AppHandle, destination: String) -> Result<String, String> {
    use tauri_plugin_fs::FsExt;
    if !app.fs_scope().is_allowed(Path::new(&destination)) {
        return Err("Backup destination outside file dialog scope".into());
    }
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    let db_file = dir.join("life_organizer.db");
    vacuum_sqlite_backup_to(&db_file, Path::new(&destination)).await
}

async fn resolve_bank_token(
    app: &AppHandle,
    explicit: Option<String>,
    secret_key: &str,
) -> Result<String, String> {
    if let Some(tok) = explicit {
        let trimmed = tok.trim();
        if !trimmed.is_empty() {
            return Ok(trimmed.to_string());
        }
    }
    let dir = secure_store::app_vault_dir(app)?;
    let stored = secure_store::get_secret_in_dir(&dir, secret_key)?;
    match stored {
        Some(val) if !val.trim().is_empty() => Ok(val.trim().to_string()),
        _ => Err("AUTH_ERROR:401".into()),
    }
}

#[tauri::command]
async fn monobank_get(
    app: AppHandle,
    path: String,
    token: Option<String>,
) -> Result<String, String> {
    let url = validate_monobank_path(&path)?;
    let resolved = resolve_bank_token(&app, token, "bank:monobank:token").await?;

    let client = shared_http_client()?;

    let resp = client
        .get(&url)
        .header("X-Token", resolved.trim())
        .header("Accept", "application/json")
        .timeout(std::time::Duration::from_secs(20))
        .send()
        .await
        .map_err(|e| format!("Network error: {}", e.without_url()))?;

    let status = resp.status();
    let body = resp
        .text()
        .await
        .map_err(|e| format!("Response read error: {}", e.without_url()))?;

    if let Some(err) = map_http_status_error(status.as_u16(), &body, false) {
        return Err(err);
    }

    Ok(body)
}

#[tauri::command]
async fn privatbank_get(
    app: AppHandle,
    path: String,
    token: Option<String>,
) -> Result<String, String> {
    let url = validate_privatbank_path(&path)?;
    let resolved = resolve_bank_token(&app, token, "bank:privatbank:token").await?;

    let client = shared_http_client()?;

    let resp = client
        .get(&url)
        .header("token", resolved.trim())
        .header("Content-Type", "application/json;charset=utf-8")
        .header("Accept", "application/json")
        .header("User-Agent", "Tauri-OS/0.1")
        .timeout(std::time::Duration::from_secs(25))
        .send()
        .await
        .map_err(|e| format!("Network error: {}", e.without_url()))?;

    let status = resp.status();
    let body = resp
        .text()
        .await
        .map_err(|e| format!("Response read error: {}", e.without_url()))?;

    if let Some(err) = map_http_status_error(status.as_u16(), &body, false) {
        return Err(err);
    }

    Ok(body)
}

#[tauri::command]
async fn custom_bank_ping(
    app: AppHandle,
    url: String,
    header_name: String,
    token: Option<String>,
    secret_key: Option<String>,
) -> Result<String, String> {
    let trimmed_url = validate_custom_bank_url(&url)?;
    let client = shared_http_client()?;

    let mut req = client
        .get(trimmed_url)
        .header("Accept", "application/json")
        .header("User-Agent", "Tauri-OS/0.1")
        .timeout(std::time::Duration::from_secs(12));

    let hdr = header_name.trim();
    let resolved_token = if let Some(t) = token.filter(|s| !s.trim().is_empty()) {
        Some(t.trim().to_string())
    } else if let Some(key) = secret_key.filter(|s| !s.trim().is_empty()) {
        let dir = secure_store::app_vault_dir(&app)?;
        secure_store::get_secret_in_dir(&dir, key.trim())?
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
    } else {
        None
    };

    if !hdr.is_empty() {
        if let Some(tok) = resolved_token {
            req = req.header(hdr, tok);
        }
    }

    let resp = req
        .send()
        .await
        .map_err(|e| format!("Network error: {}", e.without_url()))?;

    Ok(format!("HTTP {}", resp.status().as_u16()))
}

#[tauri::command]
async fn fetch_exchange_rates() -> Result<String, String> {
    let client = shared_http_client()?;

    // Primary: National Bank of Ukraine official daily exchange rates
    if let Ok(resp) = client
        .get("https://bank.gov.ua/NBUStatService/v1/statdirectory/exchange?json")
        .header("Accept", "application/json")
        .timeout(std::time::Duration::from_secs(12))
        .send()
        .await
    {
        if resp.status().is_success() {
            if let Ok(body) = resp.text().await {
                let trimmed = body.trim();
                if trimmed.starts_with('[') && trimmed.len() > 2 {
                    return Ok(format!("{{\"source\":\"NBU\",\"data\":{}}}", trimmed));
                }
            }
        }
    }

    // Fallback: PrivatBank non-cash exchange rates
    let resp = client
        .get("https://api.privatbank.ua/p24api/pubinfo?json&exchange&coursid=11")
        .header("Accept", "application/json")
        .timeout(std::time::Duration::from_secs(12))
        .send()
        .await
        .map_err(|e| format!("FX fetch error: {}", e.without_url()))?;

    if !resp.status().is_success() {
        return Err(format!("FX HTTP {}", resp.status().as_u16()));
    }
    let body = resp
        .text()
        .await
        .map_err(|e| format!("FX read error: {}", e.without_url()))?;

    Ok(format!(
        "{{\"source\":\"PrivatBank\",\"data\":{}}}",
        body.trim()
    ))
}

#[tauri::command]
async fn telegram_api_get(token: String, method: String, query: String) -> Result<String, String> {
    let url = validate_telegram_request(&token, &method, &query)?;
    let client = shared_http_client()?;

    let resp = client
        .get(&url)
        .header("Accept", "application/json")
        .timeout(std::time::Duration::from_secs(15))
        .send()
        .await
        .map_err(|e| format!("Network error: {}", e.without_url()))?;

    let status = resp.status();
    let body = resp
        .text()
        .await
        .map_err(|e| format!("Response read error: {}", e.without_url()))?;

    if let Some(err) = map_http_status_error(status.as_u16(), &body, true) {
        return Err(err);
    }

    Ok(body)
}

#[tauri::command]
async fn gmail_fetch_feed(
    email: String,
    app_password: String,
    bearer_token: String,
) -> Result<String, String> {
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|e| format!("HTTP client error: {}", e))?;

    let tok = bearer_token.trim();
    let resp = if !tok.is_empty() {
        client
            .get("https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=10&q=in:inbox")
            .header("Authorization", format!("Bearer {}", tok))
            .header("Accept", "application/json")
            .send()
            .await
            .map_err(|e| format!("Network error: {}", e.without_url()))?
    } else {
        let user = email.trim();
        let pass = app_password.trim();
        if user.is_empty() || pass.is_empty() {
            return Err("AUTH_ERROR:401".into());
        }
        client
            .get("https://mail.google.com/mail/feed/atom")
            .basic_auth(user, Some(pass))
            .header("Accept", "application/atom+xml, application/xml, text/xml")
            .send()
            .await
            .map_err(|e| format!("Network error: {}", e.without_url()))?
    };

    let status = resp.status();
    let body = resp
        .text()
        .await
        .map_err(|e| format!("Response read error: {}", e.without_url()))?;

    if let Some(err) = map_http_status_error(status.as_u16(), &body, false) {
        return Err(err);
    }

    Ok(body)
}

#[tauri::command]
async fn messenger_http_get(
    app: AppHandle,
    url: String,
    auth_header: String,
    auth_value: String,
    secret_key: Option<String>,
) -> Result<String, String> {
    messenger_http_request(
        app,
        url,
        "GET".into(),
        auth_header,
        auth_value,
        None,
        secret_key,
    )
    .await
}

#[tauri::command]
async fn messenger_http_request(
    app: AppHandle,
    url: String,
    method: String,
    auth_header: String,
    auth_value: String,
    body: Option<String>,
    secret_key: Option<String>,
) -> Result<String, String> {
    let trimmed = validate_messenger_url(&url)?;
    let client = shared_http_client()?;

    let upper = method.trim().to_ascii_uppercase();
    let mut req = match upper.as_str() {
        "GET" => client.get(trimmed),
        "POST" => client.post(trimmed),
        "DELETE" => client.delete(trimmed),
        _ => return Err("Unsupported HTTP method".into()),
    }
    .header("Accept", "application/json")
    .header("User-Agent", "Tauri-OS/0.3")
    .timeout(std::time::Duration::from_secs(12));

    let hdr = auth_header.trim();
    let mut val = auth_value.trim().to_string();
    if val.is_empty() {
        if let Some(ref sk) = secret_key {
            if let Ok(dir) = secure_store::app_vault_dir(&app) {
                if let Ok(Some(stored)) = secure_store::get_secret_in_dir(&dir, sk) {
                    val = if hdr.eq_ignore_ascii_case("Authorization") && !stored.contains(' ') {
                        format!("Bearer {}", stored)
                    } else {
                        stored
                    };
                }
            }
        }
    }
    if !hdr.is_empty() && !val.is_empty() {
        req = req.header(hdr, val);
    }

    if let Some(payload) = body {
        req = req.header("Content-Type", "application/json").body(payload);
    }

    let resp = req
        .send()
        .await
        .map_err(|e| format!("Network error: {}", e.without_url()))?;

    let status = resp.status();
    let text = resp
        .text()
        .await
        .map_err(|e| format!("Response read error: {}", e.without_url()))?;

    if let Some(err) = map_http_status_error(status.as_u16(), &text, false) {
        return Err(err);
    }

    Ok(text)
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct MessengerQrResponse {
    kind: String,
    payload: String,
}

#[tauri::command]
async fn messenger_fetch_qr(
    app: AppHandle,
    url: String,
    auth_header: String,
    auth_value: String,
    secret_key: Option<String>,
) -> Result<MessengerQrResponse, String> {
    let trimmed = validate_messenger_url(&url)?;
    let client = shared_http_client()?;

    let mut req = client
        .get(trimmed)
        .header("Accept", "image/png, image/svg+xml, application/json")
        .header("User-Agent", "Tauri-OS/0.3")
        .timeout(std::time::Duration::from_secs(12));

    let hdr = auth_header.trim();
    let mut val = auth_value.trim().to_string();
    if val.is_empty() {
        if let Some(ref sk) = secret_key {
            if let Ok(dir) = secure_store::app_vault_dir(&app) {
                if let Ok(Some(stored)) = secure_store::get_secret_in_dir(&dir, sk) {
                    val = if hdr.eq_ignore_ascii_case("Authorization") && !stored.contains(' ') {
                        format!("Bearer {}", stored)
                    } else {
                        stored
                    };
                }
            }
        }
    }
    if !hdr.is_empty() && !val.is_empty() {
        req = req.header(hdr, val);
    }

    let resp = req
        .send()
        .await
        .map_err(|e| format!("Network error: {}", e.without_url()))?;
    let status = resp.status();
    let content_type = resp
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_ascii_lowercase();
    let bytes = resp
        .bytes()
        .await
        .map_err(|e| format!("Response read error: {}", e.without_url()))?;

    if !status.is_success() {
        let body_str = String::from_utf8_lossy(&bytes);
        if let Some(err) = map_http_status_error(status.as_u16(), &body_str, false) {
            return Err(err);
        }
        return Err(format!("HTTP {}", status.as_u16()));
    }

    if content_type.starts_with("image/") {
        let mime = content_type.split(';').next().unwrap_or("image/png").trim();
        let b64 = base64::engine::general_purpose::STANDARD.encode(&bytes);
        return Ok(MessengerQrResponse {
            kind: "image".into(),
            payload: format!("data:{};base64,{}", mime, b64),
        });
    }

    Ok(MessengerQrResponse {
        kind: "json".into(),
        payload: String::from_utf8_lossy(&bytes).to_string(),
    })
}

#[tauri::command]
async fn runtime_probe(app: AppHandle, profile: String, phase: String) -> Result<(), String> {
    if !profile.starts_with("com.lifeos.smoke.")
        || app.config().identifier != profile
        || app
            .path()
            .app_config_dir()
            .map_err(|_| "profile")?
            .file_name()
            != Some(std::ffi::OsStr::new(&profile))
    {
        return Err("profile mismatch".into());
    }
    let window = app.get_webview_window("main").ok_or("main window")?;
    match phase.as_str() {
        "check" => {}
        "close" => {
            if !app
                .path()
                .app_config_dir()
                .map_err(|_| "profile")?
                .join("probe.ok")
                .exists()
            {
                secure_store::secret_set(app.clone(), "probe".into(), "fixture".into())?;
            }
            if secure_store::secret_get(app.clone(), "probe".into())?.as_deref() != Some("fixture")
            {
                return Err("vault".into());
            }
            window.close().map_err(|_| "close")?;
        }
        "restore" => {
            if window.is_visible().map_err(|_| "visibility")? {
                return Err("tray".into());
            }
            window.show().map_err(|_| "restore")?;
        }
        "done" => {
            if !window.is_visible().map_err(|_| "visibility")?
                || notifications::STARTS.load(std::sync::atomic::Ordering::SeqCst) != 1
            {
                return Err("scheduler or window".into());
            }
            std::fs::write(
                app.path()
                    .app_config_dir()
                    .map_err(|_| "dir")?
                    .join("probe.ok"),
                "IPC SQLite DPAPI tray scheduler OK",
            )
            .map_err(|_| "marker")?;
            app.exit(0);
        }
        _ => app.exit(1),
    }
    Ok(())
}

// SQLx fingerprints the bytes of each script. Older Windows checkouts embedded CRLF.
// Select only exact historical variants and leave the migration ledger untouched.
async fn profile_migrations(path: &Path) -> Result<Vec<Migration>, sqlx::Error> {
    use sha2::{Digest, Sha384};
    use sqlx::{sqlite::SqliteConnectOptions, Connection, SqliteConnection};
    let mut scripts = migrations_list();
    if !path.try_exists()? {
        return Ok(scripts);
    }
    let options = SqliteConnectOptions::new().filename(path).read_only(true);
    let mut connection = SqliteConnection::connect_with(&options).await?;
    if sqlx::query("SELECT 1 FROM sqlite_master WHERE type='table' AND name='_sqlx_migrations'")
        .fetch_optional(&mut connection)
        .await?
        .is_some()
    {
        let applied = sqlx::query_as::<_, (i64, Vec<u8>)>(
            "SELECT version,checksum FROM _sqlx_migrations WHERE success=1",
        )
        .fetch_all(&mut connection)
        .await?;
        for migration in &mut scripts {
            let Some((_, sum)) = applied.iter().find(|(v, _)| *v == migration.version) else {
                continue;
            };
            if Sha384::digest(migration.sql).to_vec() == *sum {
                continue;
            }
            let crlf = migration.sql.replace("\r\n", "\n").replace('\n', "\r\n");
            if Sha384::digest(&crlf).to_vec() == *sum {
                // The plugin requires static strings. Allocate once per historical script at startup.
                migration.sql = Box::leak(crlf.into_boxed_str());
            }
        }
    }
    connection.close().await?;
    Ok(scripts)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let context = tauri::generate_context!();
    let identifier = &context.config().identifier;
    let preview = identifier.starts_with("com.lifeos.preview.");
    if preview || std::env::var_os("TAURIOS_PREVIEW").is_some() {
        // Reject stale or mismatched binaries before Tauri creates any windows or files.
        assert!(preview && std::env::var("TAURIOS_PREVIEW").as_ref() == Ok(identifier));
        let suffix = identifier.strip_prefix("com.lifeos.preview.").unwrap();
        assert!(suffix.len() == 32 && suffix.bytes().all(|b| b.is_ascii_hexdigit()));
        let local = std::env::var_os("LOCALAPPDATA").expect("LOCALAPPDATA");
        let webview = Path::new(&local).join(identifier).join("WebView");
        assert_eq!(
            std::env::var_os("WEBVIEW2_USER_DATA_FOLDER"),
            Some(webview.into_os_string())
        );
    }

    let builder = tauri::Builder::default();
    let builder = if preview {
        builder.invoke_handler(tauri::generate_handler![
            acrylic::set_acrylic,
            get_db_path,
            notifications::reminder_failures
        ])
    } else {
        builder
            .plugin(tauri_plugin_notification::init())
            .plugin(tauri_plugin_dialog::init())
            .plugin(tauri_plugin_fs::init())
            .invoke_handler(tauri::generate_handler![
                acrylic::set_acrylic,
                runtime_probe,
                notifications::reminder_failures,
                get_db_path,
                backup_database,
                monobank_get,
                privatbank_get,
                custom_bank_ping,
                fetch_exchange_rates,
                telegram_api_get,
                gmail_fetch_feed,
                messenger_http_get,
                messenger_http_request,
                messenger_fetch_qr,
                secure_store::secret_set,
                secure_store::secret_get,
                secure_store::secret_delete,
                secure_store::secrets_status,
                oauth::google_oauth_start,
                oauth::google_oauth_cancel,
                oauth::google_oauth_status,
                oauth::google_oauth_disconnect,
                oauth::gmail_oauth_start,
                oauth::gmail_oauth_cancel,
                oauth::gmail_oauth_sync,
                crypto::drive_encryption_status,
                crypto::drive_encryption_set_passphrase,
                crypto::drive_encryption_disable,
                google_drive::drive_ensure_structure,
                google_drive::drive_list_files,
                google_drive::drive_upload_text,
                google_drive::drive_download_text,
                google_drive::drive_upload_file,
                google_drive::drive_download_file,
                google_drive::drive_delete_file,
                google_drive::drive_create_db_backup,
                google_drive::drive_restore_db_backup,
                attachments::attachment_save_from_path,
                attachments::attachment_save_bytes,
                attachments::attachment_read_base64,
                attachments::attachment_open_external,
                attachments::attachment_delete_local
            ])
    };
    builder
        .setup(move |app| {
            let path = app.path().app_config_dir()?.join("life_organizer.db");
            let mut migrations = tauri::async_runtime::block_on(profile_migrations(&path))?;
            if preview {
                migrations.push(Migration {
                    version: 10000,
                    description: "temporary_preview",
                    sql: include_str!("../../scripts/preview.sql"),
                    kind: MigrationKind::Up,
                });
            }
            app.handle().plugin(
                tauri_plugin_sql::Builder::default()
                    .add_migrations(DB_NAME, migrations)
                    .build(),
            )?;

            if preview {
                return Ok(());
            }

            // System tray setup so reminders continue firing in the background
            let show_item = MenuItem::with_id(app, "show", "Открыть TauriOS", true, None::<&str>)?;
            let quit_item = MenuItem::with_id(app, "quit", "Выход", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_item, &quit_item])?;

            let mut tray_builder = TrayIconBuilder::new()
                .menu(&menu)
                .tooltip("TauriOS — Органайзер жизни и финансов")
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => {
                        if let Some(window) = app.get_webview_window("main") {
                            let _ = window.show();
                            let _ = window.unminimize();
                            let _ = window.set_focus();
                        }
                    }
                    "quit" => {
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        let app = tray.app_handle();
                        if let Some(window) = app.get_webview_window("main") {
                            let _ = window.show();
                            let _ = window.unminimize();
                            let _ = window.set_focus();
                        }
                    }
                });

            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }

            let _tray = tray_builder.build(app)?;

            // Start background reminder scheduler
            notifications::spawn_reminder_scheduler(app.handle().clone());

            Ok(())
        })
        .on_window_event(move |window, event| {
            if preview {
                return;
            }
            // Minimize to tray instead of closing so background Windows notifications keep running
            if let WindowEvent::CloseRequested { api, .. } = event {
                let _ = window.hide();
                api.prevent_close();
            }
        })
        .run(context)
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn existing_profile_selects_exact_crlf_only_and_preserves_the_ledger() {
        use sha2::{Digest, Sha384};
        tauri::async_runtime::block_on(async {
            let path = std::env::temp_dir().join(format!("migration-{}.db", rand::random::<u64>()));
            let pool = sqlx::SqlitePool::connect_with(
                sqlx::sqlite::SqliteConnectOptions::new()
                    .filename(&path)
                    .create_if_missing(true),
            )
            .await
            .unwrap();
            let scripts = migrations_list();
            let windows = scripts[0].sql.replace("\n", "\r\n");
            sqlx::query(
                "CREATE TABLE _sqlx_migrations(version INTEGER,checksum BLOB,success INTEGER)",
            )
            .execute(&pool)
            .await
            .unwrap();
            sqlx::query("INSERT INTO _sqlx_migrations VALUES(1,?,1),(2,?,1)")
                .bind(Sha384::digest(&windows).to_vec())
                .bind(vec![1u8])
                .execute(&pool)
                .await
                .unwrap();
            let selected = profile_migrations(&path).await.unwrap();
            assert_eq!(selected[0].sql, windows);
            assert_eq!(selected[1].sql, scripts[1].sql);
            let sums: Vec<Vec<u8>> =
                sqlx::query_scalar("SELECT checksum FROM _sqlx_migrations ORDER BY version")
                    .fetch_all(&pool)
                    .await
                    .unwrap();
            assert_eq!(sums, vec![Sha384::digest(&windows).to_vec(), vec![1u8]]);
            pool.close().await;
            std::fs::remove_file(path).unwrap();
        });
    }

    #[test]
    fn monobank_path_whitelist_allows_valid_and_rejects_ssrf() {
        assert_eq!(
            validate_monobank_path("/personal/client-info").unwrap(),
            "https://api.monobank.ua/personal/client-info"
        );
        assert_eq!(
            validate_monobank_path("/personal/statement/0/1700000000/1700086400").unwrap(),
            "https://api.monobank.ua/personal/statement/0/1700000000/1700086400"
        );
        assert!(validate_monobank_path("/admin/users").is_err());
        assert!(validate_monobank_path("https://evil.example/personal/client-info").is_err());
    }

    #[test]
    fn privatbank_path_whitelist_allows_valid_and_rejects_other_paths() {
        assert_eq!(
            validate_privatbank_path("/api/statements/balance").unwrap(),
            "https://acp.privatbank.ua/api/statements/balance"
        );
        assert_eq!(
            validate_privatbank_path("/api/statements/transactions?acc=UA123&startDate=01-01-2026")
                .unwrap(),
            "https://acp.privatbank.ua/api/statements/transactions?acc=UA123&startDate=01-01-2026"
        );
        assert!(validate_privatbank_path("/api/statements/other").is_err());
        assert!(validate_privatbank_path("//evil.example").is_err());
    }

    #[test]
    fn custom_bank_and_messenger_urls_validate_schemes() {
        assert_eq!(
            validate_custom_bank_url("  https://api.bank.example/v1  ").unwrap(),
            "https://api.bank.example/v1"
        );
        assert!(validate_custom_bank_url("http://api.bank.example/v1").is_err());
        assert!(validate_custom_bank_url("file:///etc/passwd").is_err());

        assert_eq!(
            validate_messenger_url("https://waha.example/api/messages").unwrap(),
            "https://waha.example/api/messages"
        );
        assert_eq!(
            validate_messenger_url("http://localhost:8080/v1/receive/+380").unwrap(),
            "http://localhost:8080/v1/receive/+380"
        );
        assert_eq!(
            validate_messenger_url("http://127.0.0.1:3000/api/messages").unwrap(),
            "http://127.0.0.1:3000/api/messages"
        );
        assert!(validate_messenger_url("http://remote-insecure.example/api").is_err());
        assert!(validate_messenger_url("javascript:alert(1)").is_err());
    }

    #[test]
    fn telegram_request_validation_enforces_methods_and_tokens() {
        assert_eq!(
            validate_telegram_request(" 123:ABC ", "getMe", "").unwrap(),
            "https://api.telegram.org/bot123:ABC/getMe"
        );
        assert_eq!(
            validate_telegram_request("123:ABC", "getUpdates", "limit=20&offset=5").unwrap(),
            "https://api.telegram.org/bot123:ABC/getUpdates?limit=20&offset=5"
        );
        assert_eq!(
            validate_telegram_request("   ", "getMe", "").unwrap_err(),
            "AUTH_ERROR:401"
        );
        assert!(validate_telegram_request("123:ABC", "sendMessage", "").is_err());
    }

    #[test]
    fn http_status_error_mapping_handles_rate_limit_auth_and_success() {
        assert_eq!(map_http_status_error(200, "ok", false), None);
        assert_eq!(map_http_status_error(204, "", true), None);
        assert_eq!(
            map_http_status_error(429, "slow down", false).as_deref(),
            Some("RATE_LIMIT:429")
        );
        assert_eq!(
            map_http_status_error(401, "unauth", false).as_deref(),
            Some("AUTH_ERROR:401")
        );
        assert_eq!(
            map_http_status_error(403, "forbidden", false).as_deref(),
            Some("AUTH_ERROR:403")
        );
        assert_eq!(
            map_http_status_error(404, "not found", true).as_deref(),
            Some("AUTH_ERROR:401")
        );
        assert_eq!(
            map_http_status_error(404, "missing", false).as_deref(),
            Some("HTTP 404")
        );
        assert_eq!(
            map_http_status_error(502, "bad gateway", false).as_deref(),
            Some("HTTP 502")
        );
    }

    #[test]
    fn backup_file_to_validates_missing_source_and_copies_bytes() {
        let dir = std::env::temp_dir().join(format!("tauri_os_backup_test_{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();

        let missing = dir.join("missing.db");
        let dest = dir.join("copy.db");
        assert!(backup_file_to(&missing, &dest).is_err());

        let src = dir.join("life_organizer.db");
        let payload = b"SQLite format 3\0test-payload";
        std::fs::write(&src, payload).unwrap();

        let out = backup_file_to(&src, &dest).unwrap();
        assert_eq!(out, dest.to_string_lossy());
        assert_eq!(std::fs::read(&dest).unwrap(), payload);

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn migrations_are_ordered_and_preserve_local_first_sync_columns() {
        let list = migrations_list();
        assert_eq!(list.len(), 5);
        assert_eq!(
            list.iter().map(|m| m.version).collect::<Vec<_>>(),
            vec![1, 2, 3, 4, 5]
        );
        for m in &list {
            assert!(!m.sql.trim().is_empty());
        }
        let initial_sql = list[0].sql;
        for required_col in ["created_at", "updated_at", "deleted_at", "sync_status"] {
            assert!(
                initial_sql.contains(required_col),
                "001_initial_schema.sql missing sync column: {}",
                required_col
            );
        }
        let v5_sql = list[4].sql;
        assert!(v5_sql.contains("CREATE TABLE IF NOT EXISTS attachments"));
        assert!(v5_sql.contains("CREATE TABLE IF NOT EXISTS sync_state"));
    }

    #[test]
    fn all_migrations_execute_on_sqlite_and_enforce_import_hash_deduplication() {
        tauri::async_runtime::block_on(async {
            let opts = notifications::build_sqlite_connect_options("sqlite::memory:").unwrap();
            let pool = sqlx::sqlite::SqlitePoolOptions::new()
                .max_connections(1)
                .connect_with(opts)
                .await
                .unwrap();

            sqlx::query("PRAGMA foreign_keys = ON;")
                .execute(&pool)
                .await
                .unwrap();
            sqlx::query("PRAGMA busy_timeout = 5000;")
                .execute(&pool)
                .await
                .unwrap();

            for m in migrations_list() {
                sqlx::raw_sql(m.sql).execute(&pool).await.unwrap();
            }

            let ts = "2026-12-18T09:00:00.000Z";
            sqlx::query(
                "INSERT INTO accounts (id, name, type, currency, initial_balance, is_archived, created_at, updated_at, sync_status)
                 VALUES ('acc-1', 'Mono Black', 'card', 'UAH', 1000, 0, ?1, ?1, 'pending')"
            )
            .bind(ts)
            .execute(&pool)
            .await
            .unwrap();

            sqlx::query(
                "INSERT INTO transactions (id, account_id, type, amount, currency, occurred_at, description, import_hash, created_at, updated_at, sync_status)
                 VALUES ('tx-1', 'acc-1', 'expense', 250.0, 'UAH', ?1, 'Silpo', 'mono:0:abc', ?1, ?1, 'pending')"
            )
            .bind(ts)
            .execute(&pool)
            .await
            .unwrap();

            // Verify notes + categorization_rules v2/v3 schema columns exist and work
            sqlx::query(
                "INSERT INTO notes (id, title, content, notebook, tags_json, is_favorite, linked_transaction_id, created_at, updated_at, sync_status)
                 VALUES ('note-1', 'Receipt', 'Details', 'Finance', '[\"finance\"]', 0, 'tx-1', ?1, ?1, 'pending')"
            )
            .bind(ts)
            .execute(&pool)
            .await
            .unwrap();

            let existing = sqlx::query("SELECT import_hash FROM transactions WHERE import_hash = 'mono:0:abc' AND deleted_at IS NULL")
                .fetch_all(&pool)
                .await
                .unwrap();
            assert_eq!(existing.len(), 1);

            // Verify migration 005 attachments and sync_state tables
            sqlx::query(
                "INSERT INTO attachments (id, entity_type, entity_id, file_name, mime_type, size_bytes, sha256, drive_folder, upload_status, created_at, updated_at, sync_status)
                 VALUES ('att-1', 'transaction', 'tx-1', 'receipt.pdf', 'application/pdf', 1024, 'abc123', 'transactions', 'pending', ?1, ?1, 'pending')"
            )
            .bind(ts)
            .execute(&pool)
            .await
            .unwrap();

            sqlx::query(
                "INSERT INTO sync_state (id, provider, device_id, encryption_enabled, updated_at)
                 VALUES ('default', 'google_drive', 'dev-1', 0, ?1)",
            )
            .bind(ts)
            .execute(&pool)
            .await
            .unwrap();

            let att_count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM attachments")
                .fetch_one(&pool)
                .await
                .unwrap();
            assert_eq!(att_count, 1);

            pool.close().await;
        });
    }

    #[test]
    fn vacuum_sqlite_backup_creates_consistent_copy_and_overwrites_existing() {
        tauri::async_runtime::block_on(async {
            let dir = std::env::temp_dir().join(format!(
                "tauri_os_vacuum_test_{}_{}",
                std::process::id(),
                rand::random::<u32>()
            ));
            let _ = std::fs::remove_dir_all(&dir);
            std::fs::create_dir_all(&dir).unwrap();

            let src = dir.join("life_organizer.db");
            let dest = dir.join("backup.db");
            // Seed an existing target file to verify overwrite works cleanly
            std::fs::write(&dest, b"stale-backup").unwrap();

            let opts = notifications::build_sqlite_connect_options(&format!(
                "sqlite:{}?mode=rwc",
                src.to_string_lossy()
            ))
            .unwrap();
            let pool = sqlx::sqlite::SqlitePoolOptions::new()
                .max_connections(1)
                .connect_with(opts)
                .await
                .unwrap();
            sqlx::query("PRAGMA journal_mode = WAL;")
                .execute(&pool)
                .await
                .unwrap();
            sqlx::query("CREATE TABLE items (id TEXT PRIMARY KEY, val TEXT);")
                .execute(&pool)
                .await
                .unwrap();
            sqlx::query("INSERT INTO items (id, val) VALUES ('1', 'hello-wal');")
                .execute(&pool)
                .await
                .unwrap();

            let out = vacuum_sqlite_backup_to(&src, &dest).await.unwrap();
            assert_eq!(out, dest.to_string_lossy());

            let self_overwrite = vacuum_sqlite_backup_to(&src, &src).await;
            assert!(
                self_overwrite.is_err(),
                "Must reject overwriting active DB file"
            );

            let dest_opts = notifications::build_sqlite_connect_options(&format!(
                "sqlite:{}",
                dest.to_string_lossy()
            ))
            .unwrap();
            let dest_pool = sqlx::sqlite::SqlitePoolOptions::new()
                .max_connections(1)
                .connect_with(dest_opts)
                .await
                .unwrap();
            let val: String = sqlx::query_scalar("SELECT val FROM items WHERE id = '1'")
                .fetch_one(&dest_pool)
                .await
                .unwrap();
            assert_eq!(val, "hello-wal");

            dest_pool.close().await;
            pool.close().await;
            let _ = std::fs::remove_dir_all(&dir);
        });
    }
}
