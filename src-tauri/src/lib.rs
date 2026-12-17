mod notifications;

use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Manager, WindowEvent,
};
use tauri_plugin_sql::{Migration, MigrationKind};

const DB_NAME: &str = "sqlite:life_organizer.db";

#[tauri::command]
fn get_db_path(app: AppHandle) -> Result<String, String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    let db_file = dir.join("life_organizer.db");
    Ok(db_file.to_string_lossy().to_string())
}

#[tauri::command]
fn backup_database(app: AppHandle, destination: String) -> Result<String, String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    let db_file = dir.join("life_organizer.db");
    if !db_file.exists() {
        return Err("Файл базы данных еще не создан".into());
    }
    std::fs::copy(&db_file, &destination).map_err(|e| format!("Ошибка копирования БД: {}", e))?;
    Ok(destination)
}

#[tauri::command]
async fn monobank_get(path: String, token: String) -> Result<String, String> {
    if !(path.starts_with("/personal/client-info") || path.starts_with("/personal/statement/")) {
        return Err("Invalid Monobank API path".into());
    }
    let trimmed = token.trim();
    if trimmed.is_empty() {
        return Err("AUTH_ERROR:401".into());
    }

    let url = format!("https://api.monobank.ua{}", path);
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(20))
        .build()
        .map_err(|e| format!("HTTP client error: {}", e))?;

    let resp = client
        .get(&url)
        .header("X-Token", trimmed)
        .header("Accept", "application/json")
        .send()
        .await
        .map_err(|e| format!("Network error: {}", e))?;

    let status = resp.status();
    let body = resp
        .text()
        .await
        .map_err(|e| format!("Response read error: {}", e))?;

    if status.as_u16() == 429 {
        return Err("RATE_LIMIT:429".into());
    }
    if status.as_u16() == 401 || status.as_u16() == 403 {
        return Err("AUTH_ERROR:403".into());
    }
    if !status.is_success() {
        return Err(format!("HTTP {}: {}", status.as_u16(), body));
    }

    Ok(body)
}

#[tauri::command]
async fn privatbank_get(path: String, token: String) -> Result<String, String> {
    if !(path.starts_with("/api/statements/balance")
        || path.starts_with("/api/statements/transactions"))
    {
        return Err("Invalid PrivatBank API path".into());
    }
    let trimmed = token.trim();
    if trimmed.is_empty() {
        return Err("AUTH_ERROR:401".into());
    }

    let url = format!("https://acp.privatbank.ua{}", path);
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(25))
        .build()
        .map_err(|e| format!("HTTP client error: {}", e))?;

    let resp = client
        .get(&url)
        .header("token", trimmed)
        .header("Content-Type", "application/json;charset=utf-8")
        .header("Accept", "application/json")
        .header("User-Agent", "Tauri-OS/0.1")
        .send()
        .await
        .map_err(|e| format!("Network error: {}", e))?;

    let status = resp.status();
    let body = resp
        .text()
        .await
        .map_err(|e| format!("Response read error: {}", e))?;

    if status.as_u16() == 429 {
        return Err("RATE_LIMIT:429".into());
    }
    if status.as_u16() == 401 || status.as_u16() == 403 {
        return Err("AUTH_ERROR:403".into());
    }
    if !status.is_success() {
        return Err(format!("HTTP {}: {}", status.as_u16(), body));
    }

    Ok(body)
}

#[tauri::command]
async fn custom_bank_ping(
    url: String,
    header_name: String,
    token: String,
) -> Result<String, String> {
    let trimmed_url = url.trim();
    if !trimmed_url.starts_with("https://") {
        return Err("Only https:// endpoints are supported".into());
    }

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(12))
        .build()
        .map_err(|e| format!("HTTP client error: {}", e))?;

    let mut req = client
        .get(trimmed_url)
        .header("Accept", "application/json")
        .header("User-Agent", "Tauri-OS/0.1");

    let hdr = header_name.trim();
    let tok = token.trim();
    if !hdr.is_empty() && !tok.is_empty() {
        req = req.header(hdr, tok);
    }

    let resp = req
        .send()
        .await
        .map_err(|e| format!("Network error: {}", e))?;

    Ok(format!("HTTP {}", resp.status().as_u16()))
}

#[tauri::command]
async fn fetch_exchange_rates() -> Result<String, String> {
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(12))
        .build()
        .map_err(|e| format!("HTTP client error: {}", e))?;

    // Primary: National Bank of Ukraine official daily exchange rates
    if let Ok(resp) = client
        .get("https://bank.gov.ua/NBUStatService/v1/statdirectory/exchange?json")
        .header("Accept", "application/json")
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
        .send()
        .await
        .map_err(|e| format!("FX fetch error: {}", e))?;

    if !resp.status().is_success() {
        return Err(format!("FX HTTP {}", resp.status().as_u16()));
    }
    let body = resp
        .text()
        .await
        .map_err(|e| format!("FX read error: {}", e))?;

    Ok(format!("{{\"source\":\"PrivatBank\",\"data\":{}}}", body.trim()))
}

#[tauri::command]
async fn telegram_api_get(token: String, method: String, query: String) -> Result<String, String> {
    if method != "getMe" && method != "getUpdates" {
        return Err("Unsupported Telegram Bot API method".into());
    }
    let trimmed = token.trim();
    if trimmed.is_empty() {
        return Err("AUTH_ERROR:401".into());
    }

    let q = query.trim();
    let url = if q.is_empty() {
        format!("https://api.telegram.org/bot{}/{}", trimmed, method)
    } else {
        format!("https://api.telegram.org/bot{}/{}?{}", trimmed, method, q)
    };

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|e| format!("HTTP client error: {}", e))?;

    let resp = client
        .get(&url)
        .header("Accept", "application/json")
        .send()
        .await
        .map_err(|e| format!("Network error: {}", e))?;

    let status = resp.status();
    let body = resp
        .text()
        .await
        .map_err(|e| format!("Response read error: {}", e))?;

    if status.as_u16() == 401 || status.as_u16() == 403 || status.as_u16() == 404 {
        return Err("AUTH_ERROR:401".into());
    }
    if !status.is_success() {
        return Err(format!("HTTP {}: {}", status.as_u16(), body));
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
            .map_err(|e| format!("Network error: {}", e))?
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
            .map_err(|e| format!("Network error: {}", e))?
    };

    let status = resp.status();
    let body = resp
        .text()
        .await
        .map_err(|e| format!("Response read error: {}", e))?;

    if status.as_u16() == 401 || status.as_u16() == 403 {
        return Err("AUTH_ERROR:401".into());
    }
    if !status.is_success() {
        return Err(format!("HTTP {}: {}", status.as_u16(), body));
    }

    Ok(body)
}

#[tauri::command]
async fn messenger_http_get(
    url: String,
    auth_header: String,
    auth_value: String,
) -> Result<String, String> {
    let trimmed = url.trim();
    let allowed = trimmed.starts_with("https://")
        || trimmed.starts_with("http://127.0.0.1")
        || trimmed.starts_with("http://localhost");
    if !allowed {
        return Err("Only https:// or local http://localhost / http://127.0.0.1 URLs are allowed".into());
    }

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(12))
        .build()
        .map_err(|e| format!("HTTP client error: {}", e))?;

    let mut req = client
        .get(trimmed)
        .header("Accept", "application/json")
        .header("User-Agent", "Tauri-OS/0.1");

    let hdr = auth_header.trim();
    let val = auth_value.trim();
    if !hdr.is_empty() && !val.is_empty() {
        req = req.header(hdr, val);
    }

    let resp = req
        .send()
        .await
        .map_err(|e| format!("Network error: {}", e))?;

    let status = resp.status();
    let body = resp
        .text()
        .await
        .map_err(|e| format!("Response read error: {}", e))?;

    if status.as_u16() == 401 || status.as_u16() == 403 {
        return Err("AUTH_ERROR:401".into());
    }
    if !status.is_success() {
        return Err(format!("HTTP {}: {}", status.as_u16(), body));
    }

    Ok(body)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let migrations = vec![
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
    ];

    tauri::Builder::default()
        .plugin(
            tauri_plugin_sql::Builder::default()
                .add_migrations(DB_NAME, migrations)
                .build(),
        )
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .invoke_handler(tauri::generate_handler![
            get_db_path,
            backup_database,
            monobank_get,
            privatbank_get,
            custom_bank_ping,
            fetch_exchange_rates,
            telegram_api_get,
            gmail_fetch_feed,
            messenger_http_get
        ])
        .setup(|app| {
            // System tray setup so reminders continue firing in the background
            let show_item = MenuItem::with_id(app, "show", "Открыть Tauri OS", true, None::<&str>)?;
            let quit_item = MenuItem::with_id(app, "quit", "Выход", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_item, &quit_item])?;

            let mut tray_builder = TrayIconBuilder::new()
                .menu(&menu)
                .tooltip("Tauri OS — Органайзер жизни и финансов")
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
        .on_window_event(|window, event| {
            // Minimize to tray instead of closing so background Windows notifications keep running
            if let WindowEvent::CloseRequested { api, .. } = event {
                let _ = window.hide();
                api.prevent_close();
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
