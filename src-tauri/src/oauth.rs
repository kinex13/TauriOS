use base64::Engine;
use rand::RngCore;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};
use tauri::AppHandle;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

use crate::secure_store::{
    app_vault_dir, delete_secret_in_dir, get_secret_in_dir, set_secret_in_dir,
};

pub const GOOGLE_OAUTH_SECRET_KEY: &str = "google:oauth:bundle";
pub const GMAIL_OAUTH_SECRET_KEY: &str = "messenger:gmail:oauth";

pub const SCOPE_DRIVE_FILE: &str = "https://www.googleapis.com/auth/drive.file";
pub const SCOPE_GMAIL_READONLY: &str = "https://www.googleapis.com/auth/gmail.readonly";
pub const SCOPE_USERINFO_EMAIL: &str = "https://www.googleapis.com/auth/userinfo.email";

pub const UNIFIED_GOOGLE_SCOPES: &str =
    "https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/userinfo.email";

const GOOGLE_AUTH_ENDPOINT: &str = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_ENDPOINT: &str = "https://oauth2.googleapis.com/token";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GoogleOAuthStartResult {
    pub email: String,
    pub expires_at: i64,
    pub scopes: Vec<String>,
}

pub type GmailOAuthResult = GoogleOAuthStartResult;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GoogleOAuthStatus {
    pub connected: bool,
    pub email: Option<String>,
    pub scopes: Vec<String>,
    pub expires_at: Option<i64>,
    pub drive_enabled: bool,
    pub gmail_enabled: bool,
}

fn default_legacy_scopes() -> Vec<String> {
    vec![
        SCOPE_GMAIL_READONLY.to_string(),
        SCOPE_USERINFO_EMAIL.to_string(),
    ]
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct StoredGoogleOAuthBundle {
    access_token: String,
    refresh_token: Option<String>,
    expires_at: i64,
    client_id: String,
    client_secret: Option<String>,
    email: String,
    #[serde(default = "default_legacy_scopes")]
    scopes: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GmailSyncedMessage {
    pub id: String,
    pub sender: String,
    pub subject: String,
    pub text: String,
    pub received_at: String,
}

static NEXT_OAUTH_SESSION_ID: AtomicU64 = AtomicU64::new(1);
static ACTIVE_OAUTH_SESSION_ID: AtomicU64 = AtomicU64::new(0);

pub fn generate_pkce_pair() -> (String, String) {
    let mut bytes = [0u8; 32];
    rand::thread_rng().fill_bytes(&mut bytes);
    let verifier = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(bytes);
    let digest = Sha256::digest(verifier.as_bytes());
    let challenge = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(digest);
    (verifier, challenge)
}

pub fn generate_state() -> String {
    let mut bytes = [0u8; 24];
    rand::thread_rng().fill_bytes(&mut bytes);
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(bytes)
}

pub fn build_google_auth_url(
    client_id: &str,
    redirect_uri: &str,
    state: &str,
    code_challenge: &str,
) -> Result<String, String> {
    let trimmed_id = client_id.trim();
    if trimmed_id.is_empty() {
        return Err("Google OAuth Client ID is required".into());
    }
    let mut parsed =
        url::Url::parse(GOOGLE_AUTH_ENDPOINT).map_err(|e| format!("Invalid auth URL: {}", e))?;
    parsed
        .query_pairs_mut()
        .append_pair("client_id", trimmed_id)
        .append_pair("redirect_uri", redirect_uri)
        .append_pair("response_type", "code")
        .append_pair("scope", UNIFIED_GOOGLE_SCOPES)
        .append_pair("state", state)
        .append_pair("code_challenge", code_challenge)
        .append_pair("code_challenge_method", "S256")
        .append_pair("access_type", "offline")
        .append_pair("prompt", "consent");
    Ok(parsed.to_string())
}

pub type OAuthCallback = (Option<String>, Option<String>, Option<String>);
pub fn parse_oauth_callback_request(http_request: &str) -> Result<OAuthCallback, String> {
    let first_line = http_request
        .lines()
        .next()
        .ok_or_else(|| "Empty OAuth callback request".to_string())?;
    let mut parts = first_line.split_whitespace();
    let method = parts.next().unwrap_or("");
    let raw_target = parts.next().unwrap_or("");
    if method != "GET" || raw_target.is_empty() {
        return Err("Unsupported OAuth callback HTTP request".into());
    }
    let full = format!("http://127.0.0.1{}", raw_target);
    let parsed = url::Url::parse(&full).map_err(|e| format!("Malformed callback URL: {}", e))?;
    if parsed.path() != "/oauth/callback" {
        return Err(format!("Unexpected callback path: {}", parsed.path()));
    }
    let mut code = None;
    let mut state = None;
    let mut error = None;
    for (k, v) in parsed.query_pairs() {
        match k.as_ref() {
            "code" => code = Some(v.into_owned()),
            "state" => state = Some(v.into_owned()),
            "error" => error = Some(v.into_owned()),
            _ => {}
        }
    }
    Ok((code, state, error))
}

fn open_system_browser(auth_url: &str) -> Result<(), String> {
    if !auth_url.starts_with(GOOGLE_AUTH_ENDPOINT) {
        return Err("Refusing to open non-Google OAuth URL".into());
    }
    #[cfg(windows)]
    {
        std::process::Command::new("rundll32")
            .args(["url.dll,FileProtocolHandler", auth_url])
            .spawn()
            .map_err(|e| format!("Failed to open browser: {}", e))?;
        Ok(())
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(auth_url)
            .spawn()
            .map_err(|e| format!("Failed to open browser: {}", e))?;
        return Ok(());
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        std::process::Command::new("xdg-open")
            .arg(auth_url)
            .spawn()
            .map_err(|e| format!("Failed to open browser: {}", e))?;
        return Ok(());
    }
}

fn oauth_html_page(ok: bool, message: &str) -> String {
    let badge = if ok { "#10B981" } else { "#EF4444" };
    let title = if ok {
        "Tauri OS Connected"
    } else {
        "Tauri OS Authorization Error"
    };
    format!(
        "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nConnection: close\r\n\r\n\
        <!doctype html><html><head><meta charset='utf-8'><title>{title}</title></head>\
        <body style='margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;\
        background:#0b0d10;color:#eef1f4;font-family:system-ui,-apple-system,sans-serif;'>\
        <div style='max-width:420px;padding:28px;border-radius:18px;background:#13161b;border:1px solid rgba(255,255,255,0.1);text-align:center;'>\
        <div style='width:12px;height:12px;border-radius:99px;background:{badge};margin:0 auto 14px;'></div>\
        <h2 style='margin:0 0 8px;font-size:18px;'>{title}</h2>\
        <p style='margin:0;color:#9ca3af;font-size:13px;line-height:1.5;'>{message}</p>\
        </div></body></html>"
    )
}

#[derive(Deserialize)]
struct TokenExchangeResponse {
    access_token: Option<String>,
    refresh_token: Option<String>,
    expires_in: Option<i64>,
    scope: Option<String>,
    error: Option<String>,
    error_description: Option<String>,
}

#[derive(Deserialize)]
struct UserInfoResponse {
    email: Option<String>,
}

#[derive(Deserialize)]
struct GmailProfileResponse {
    #[serde(rename = "emailAddress")]
    email_address: Option<String>,
}

fn save_google_bundle_in_dir(dir: &Path, bundle: &StoredGoogleOAuthBundle) -> Result<(), String> {
    let serialized =
        serde_json::to_string(bundle).map_err(|e| format!("Serialize OAuth error: {}", e))?;
    set_secret_in_dir(dir, GOOGLE_OAUTH_SECRET_KEY, &serialized)?;
    set_secret_in_dir(dir, GMAIL_OAUTH_SECRET_KEY, &serialized)?;
    Ok(())
}

fn load_google_bundle_in_dir(dir: &Path) -> Result<Option<StoredGoogleOAuthBundle>, String> {
    if let Some(raw) = get_secret_in_dir(dir, GOOGLE_OAUTH_SECRET_KEY)? {
        if !raw.trim().is_empty() {
            let bundle: StoredGoogleOAuthBundle = serde_json::from_str(&raw)
                .map_err(|_| "Corrupted Google OAuth session".to_string())?;
            return Ok(Some(bundle));
        }
    }

    // Fallback migration from legacy Gmail OAuth key
    if let Some(legacy_raw) = get_secret_in_dir(dir, GMAIL_OAUTH_SECRET_KEY)? {
        if !legacy_raw.trim().is_empty() {
            let bundle: StoredGoogleOAuthBundle = serde_json::from_str(&legacy_raw)
                .map_err(|_| "Corrupted legacy Gmail OAuth session".to_string())?;
            let _ = save_google_bundle_in_dir(dir, &bundle);
            return Ok(Some(bundle));
        }
    }

    Ok(None)
}

fn compute_oauth_status(bundle: Option<&StoredGoogleOAuthBundle>) -> GoogleOAuthStatus {
    match bundle {
        Some(b) => {
            let drive_enabled = b
                .scopes
                .iter()
                .any(|s| s == SCOPE_DRIVE_FILE || s == "https://www.googleapis.com/auth/drive");
            let gmail_enabled = b.scopes.iter().any(|s| s == SCOPE_GMAIL_READONLY);
            GoogleOAuthStatus {
                connected: true,
                email: Some(b.email.clone()),
                scopes: b.scopes.clone(),
                expires_at: Some(b.expires_at),
                drive_enabled,
                gmail_enabled,
            }
        }
        None => GoogleOAuthStatus {
            connected: false,
            email: None,
            scopes: Vec::new(),
            expires_at: None,
            drive_enabled: false,
            gmail_enabled: false,
        },
    }
}

#[tauri::command]
pub fn google_oauth_cancel() -> Result<(), String> {
    ACTIVE_OAUTH_SESSION_ID.store(0, Ordering::SeqCst);
    Ok(())
}

#[tauri::command]
pub fn gmail_oauth_cancel() -> Result<(), String> {
    google_oauth_cancel()
}

#[tauri::command]
pub fn google_oauth_status(app: AppHandle) -> Result<GoogleOAuthStatus, String> {
    let dir = app_vault_dir(&app)?;
    let bundle = load_google_bundle_in_dir(&dir)?;
    Ok(compute_oauth_status(bundle.as_ref()))
}

#[tauri::command]
pub fn google_oauth_disconnect(app: AppHandle) -> Result<(), String> {
    let dir = app_vault_dir(&app)?;
    delete_secret_in_dir(&dir, GOOGLE_OAUTH_SECRET_KEY)?;
    delete_secret_in_dir(&dir, GMAIL_OAUTH_SECRET_KEY)?;
    Ok(())
}

#[tauri::command]
pub async fn google_oauth_start(
    app: AppHandle,
    client_id: String,
    client_secret: Option<String>,
) -> Result<GoogleOAuthStartResult, String> {
    let my_session_id = NEXT_OAUTH_SESSION_ID.fetch_add(1, Ordering::SeqCst);
    ACTIVE_OAUTH_SESSION_ID.store(my_session_id, Ordering::SeqCst);

    let (verifier, challenge) = generate_pkce_pair();
    let expected_state = generate_state();

    let listener = TcpListener::bind("127.0.0.1:0")
        .await
        .map_err(|e| format!("Failed to start local OAuth port: {}", e))?;
    let port = listener
        .local_addr()
        .map_err(|e| format!("Failed to read OAuth port: {}", e))?
        .port();
    let redirect_uri = format!("http://127.0.0.1:{}/oauth/callback", port);
    let auth_url = build_google_auth_url(&client_id, &redirect_uri, &expected_state, &challenge)?;

    open_system_browser(&auth_url)?;

    let deadline = tokio::time::Instant::now() + std::time::Duration::from_secs(180);
    let callback_result: Result<String, String> = loop {
        if ACTIVE_OAUTH_SESSION_ID.load(Ordering::SeqCst) != my_session_id {
            break Err("Authorization cancelled".into());
        }
        if tokio::time::Instant::now() >= deadline {
            break Err("Authorization timed out (180s). Please try again.".into());
        }

        let accept_res =
            tokio::time::timeout(std::time::Duration::from_millis(250), listener.accept()).await;

        let (mut stream, _) = match accept_res {
            Ok(Ok(conn)) => conn,
            Ok(Err(e)) => break Err(format!("Callback accept error: {}", e)),
            Err(_) => continue,
        };

        let mut buf = [0u8; 4096];
        let n = match stream.read(&mut buf).await {
            Ok(n) => n,
            Err(e) => break Err(format!("Callback read error: {}", e)),
        };
        let req_str = String::from_utf8_lossy(&buf[..n]).to_string();

        // Ignore browser favicon/preflight requests on loopback port
        if req_str.starts_with("GET /favicon.ico") {
            let _ = stream
                .write_all(b"HTTP/1.1 204 No Content\r\nConnection: close\r\n\r\n")
                .await;
            let _ = stream.flush().await;
            continue;
        }

        match parse_oauth_callback_request(&req_str) {
            Ok((code, state, error)) => {
                if let Some(err) = error {
                    let html = oauth_html_page(false, &format!("Google returned: {}", err));
                    let _ = stream.write_all(html.as_bytes()).await;
                    let _ = stream.flush().await;
                    break Err(format!("OAuth error: {}", err));
                }
                if state.as_deref() != Some(expected_state.as_str()) {
                    let html = oauth_html_page(false, "Invalid OAuth state parameter.");
                    let _ = stream.write_all(html.as_bytes()).await;
                    let _ = stream.flush().await;
                    break Err("OAuth state mismatch".into());
                }
                if let Some(auth_code) = code {
                    let html = oauth_html_page(
                        true,
                        "Google account authorized for Drive Sync and Gmail. You can close this browser tab and return to Tauri OS.",
                    );
                    let _ = stream.write_all(html.as_bytes()).await;
                    let _ = stream.flush().await;
                    break Ok(auth_code);
                }
                let html = oauth_html_page(false, "Missing authorization code.");
                let _ = stream.write_all(html.as_bytes()).await;
                let _ = stream.flush().await;
                break Err("Missing authorization code".into());
            }
            Err(err) => {
                let html = oauth_html_page(false, &err);
                let _ = stream.write_all(html.as_bytes()).await;
                let _ = stream.flush().await;
                break Err(err);
            }
        }
    };

    let _ = ACTIVE_OAUTH_SESSION_ID.compare_exchange(
        my_session_id,
        0,
        Ordering::SeqCst,
        Ordering::SeqCst,
    );

    let code = callback_result?;
    let client = crate::shared_http_client()?;

    let clean_secret = client_secret
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    let mut form: Vec<(&str, String)> = vec![
        ("code", code),
        ("client_id", client_id.trim().to_string()),
        ("redirect_uri", redirect_uri),
        ("grant_type", "authorization_code".to_string()),
        ("code_verifier", verifier),
    ];
    if let Some(ref sec) = clean_secret {
        form.push(("client_secret", sec.clone()));
    }

    let token_resp = client
        .post(GOOGLE_TOKEN_ENDPOINT)
        .form(&form)
        .send()
        .await
        .map_err(|e| format!("Token exchange network error: {}", e))?;

    let token_json: TokenExchangeResponse = token_resp
        .json()
        .await
        .map_err(|e| format!("Token response parse error: {}", e))?;

    if let Some(err) = token_json.error {
        return Err(format!(
            "OAuth token error ({}): {}",
            err,
            token_json.error_description.unwrap_or_default()
        ));
    }

    let access_token = token_json
        .access_token
        .filter(|s| !s.trim().is_empty())
        .ok_or_else(|| "Google did not return an access_token".to_string())?;
    let now_sec = chrono::Utc::now().timestamp();
    let expires_at = now_sec + token_json.expires_in.unwrap_or(3600);

    let scopes: Vec<String> = token_json
        .scope
        .as_deref()
        .map(|s| {
            s.split_whitespace()
                .map(|part| part.to_string())
                .collect::<Vec<_>>()
        })
        .filter(|v| !v.is_empty())
        .unwrap_or_else(|| {
            UNIFIED_GOOGLE_SCOPES
                .split_whitespace()
                .map(|s| s.to_string())
                .collect()
        });

    // Prefer userinfo endpoint (requires userinfo.email), fallback to Gmail profile
    let mut email = None;
    if let Ok(resp) = client
        .get("https://www.googleapis.com/oauth2/v2/userinfo")
        .bearer_auth(&access_token)
        .send()
        .await
    {
        if resp.status().is_success() {
            email = resp
                .json::<UserInfoResponse>()
                .await
                .ok()
                .and_then(|u| u.email);
        }
    }
    if email.is_none() {
        if let Ok(resp) = client
            .get("https://gmail.googleapis.com/gmail/v1/users/me/profile")
            .bearer_auth(&access_token)
            .send()
            .await
        {
            if resp.status().is_success() {
                email = resp
                    .json::<GmailProfileResponse>()
                    .await
                    .ok()
                    .and_then(|p| p.email_address);
            }
        }
    }
    let email = email.unwrap_or_else(|| "Google Account".to_string());

    let bundle = StoredGoogleOAuthBundle {
        access_token,
        refresh_token: token_json.refresh_token,
        expires_at,
        client_id: client_id.trim().to_string(),
        client_secret: clean_secret,
        email: email.clone(),
        scopes: scopes.clone(),
    };

    let dir = app_vault_dir(&app)?;
    save_google_bundle_in_dir(&dir, &bundle)?;

    Ok(GoogleOAuthStartResult {
        email,
        expires_at,
        scopes,
    })
}

#[tauri::command]
pub async fn gmail_oauth_start(
    app: AppHandle,
    client_id: String,
    client_secret: Option<String>,
) -> Result<GmailOAuthResult, String> {
    google_oauth_start(app, client_id, client_secret).await
}

async fn ensure_valid_google_bundle(dir: &Path) -> Result<StoredGoogleOAuthBundle, String> {
    let mut bundle = load_google_bundle_in_dir(dir)?.ok_or_else(|| "AUTH_ERROR:401".to_string())?;

    let now_sec = chrono::Utc::now().timestamp();
    if bundle.expires_at > now_sec + 60 {
        return Ok(bundle);
    }

    let refresh_token = bundle
        .refresh_token
        .clone()
        .filter(|s| !s.trim().is_empty())
        .ok_or_else(|| "AUTH_ERROR:401".to_string())?;

    let client = crate::shared_http_client()?;
    let mut form: Vec<(&str, String)> = vec![
        ("client_id", bundle.client_id.clone()),
        ("refresh_token", refresh_token),
        ("grant_type", "refresh_token".to_string()),
    ];
    if let Some(ref sec) = bundle.client_secret {
        form.push(("client_secret", sec.clone()));
    }

    let resp = client
        .post(GOOGLE_TOKEN_ENDPOINT)
        .form(&form)
        .send()
        .await
        .map_err(|e| format!("OAuth refresh network error: {}", e))?;
    if !resp.status().is_success() {
        return Err("AUTH_ERROR:401".into());
    }
    let parsed: TokenExchangeResponse = resp
        .json()
        .await
        .map_err(|e| format!("OAuth refresh parse error: {}", e))?;
    if let Some(new_access) = parsed.access_token {
        bundle.access_token = new_access;
        bundle.expires_at = chrono::Utc::now().timestamp() + parsed.expires_in.unwrap_or(3600);
        if let Some(scope_str) = parsed.scope {
            let parsed_scopes: Vec<String> = scope_str
                .split_whitespace()
                .map(|s| s.to_string())
                .collect();
            if !parsed_scopes.is_empty() {
                bundle.scopes = parsed_scopes;
            }
        }
        save_google_bundle_in_dir(dir, &bundle)?;
    }
    Ok(bundle)
}

pub async fn get_valid_google_access_token(app: &AppHandle) -> Result<String, String> {
    let dir = app_vault_dir(app)?;
    let bundle = ensure_valid_google_bundle(&dir).await?;
    Ok(bundle.access_token)
}

#[derive(Deserialize)]
struct GmailListResponse {
    messages: Option<Vec<GmailMsgRef>>,
}

#[derive(Deserialize)]
struct GmailMsgRef {
    id: String,
}

#[derive(Deserialize)]
struct GmailMsgDetail {
    id: String,
    snippet: Option<String>,
    #[serde(rename = "internalDate")]
    internal_date: Option<String>,
    payload: Option<GmailPayload>,
}

#[derive(Deserialize)]
struct GmailPayload {
    headers: Option<Vec<GmailHeader>>,
}

#[derive(Deserialize)]
struct GmailHeader {
    name: String,
    value: String,
}

#[tauri::command]
pub async fn gmail_oauth_sync(app: AppHandle) -> Result<Vec<GmailSyncedMessage>, String> {
    let dir = app_vault_dir(&app)?;
    let bundle = ensure_valid_google_bundle(&dir).await?;
    let client = crate::shared_http_client()?;

    let list_resp = client
        .get("https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=10&q=in:inbox")
        .bearer_auth(&bundle.access_token)
        .header("Accept", "application/json")
        .send()
        .await
        .map_err(|e| format!("Network error: {}", e))?;

    let status = list_resp.status();
    let list_body = list_resp
        .text()
        .await
        .map_err(|e| format!("Response read error: {}", e))?;
    if let Some(err) = crate::map_http_status_error(status.as_u16(), &list_body, false) {
        return Err(err);
    }

    let list: GmailListResponse =
        serde_json::from_str(&list_body).map_err(|e| format!("Gmail list parse error: {}", e))?;
    let refs = list.messages.unwrap_or_default();
    let mut results = Vec::new();

    for msg_ref in refs.into_iter().take(10) {
        let url = format!(
            "https://gmail.googleapis.com/gmail/v1/users/me/messages/{}?format=metadata&metadataHeaders=From&metadataHeaders=Subject",
            msg_ref.id
        );
        let detail_resp = match client
            .get(&url)
            .bearer_auth(&bundle.access_token)
            .header("Accept", "application/json")
            .send()
            .await
        {
            Ok(r) if r.status().is_success() => r,
            _ => continue,
        };
        let detail: GmailMsgDetail = match detail_resp.json().await {
            Ok(d) => d,
            Err(_) => continue,
        };
        let headers = detail.payload.and_then(|p| p.headers).unwrap_or_default();
        let sender = headers
            .iter()
            .find(|h| h.name.eq_ignore_ascii_case("From"))
            .map(|h| h.value.clone())
            .unwrap_or_else(|| bundle.email.clone());
        let subject = headers
            .iter()
            .find(|h| h.name.eq_ignore_ascii_case("Subject"))
            .map(|h| h.value.clone())
            .unwrap_or_else(|| "(No subject)".to_string());
        let received_at = detail
            .internal_date
            .as_deref()
            .and_then(|s| s.parse::<i64>().ok())
            .and_then(chrono::DateTime::from_timestamp_millis)
            .map(|dt| dt.to_rfc3339())
            .unwrap_or_else(|| chrono::Utc::now().to_rfc3339());

        results.push(GmailSyncedMessage {
            id: detail.id,
            sender,
            subject,
            text: detail.snippet.unwrap_or_default(),
            received_at,
        });
    }

    Ok(results)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pkce_pair_is_valid_s256() {
        let (verifier, challenge) = generate_pkce_pair();
        assert!(verifier.len() >= 43);
        let digest = Sha256::digest(verifier.as_bytes());
        let expected = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(digest);
        assert_eq!(challenge, expected);
    }

    #[test]
    fn build_google_auth_url_sets_required_pkce_and_unified_scopes() {
        let url_str = build_google_auth_url(
            "123.apps.googleusercontent.com",
            "http://127.0.0.1:51234/oauth/callback",
            "state-abc",
            "challenge-xyz",
        )
        .unwrap();
        let parsed = url::Url::parse(&url_str).unwrap();
        let params: std::collections::HashMap<_, _> = parsed.query_pairs().into_owned().collect();
        assert_eq!(
            params.get("client_id").map(String::as_str),
            Some("123.apps.googleusercontent.com")
        );
        assert_eq!(
            params.get("response_type").map(String::as_str),
            Some("code")
        );
        assert_eq!(
            params.get("code_challenge_method").map(String::as_str),
            Some("S256")
        );
        assert_eq!(params.get("state").map(String::as_str), Some("state-abc"));
        assert_eq!(
            params.get("code_challenge").map(String::as_str),
            Some("challenge-xyz")
        );
        assert_eq!(
            params.get("access_type").map(String::as_str),
            Some("offline")
        );
        assert_eq!(params.get("prompt").map(String::as_str), Some("consent"));

        let scopes = params.get("scope").expect("scope param missing");
        assert!(scopes.contains(SCOPE_DRIVE_FILE));
        assert!(scopes.contains(SCOPE_GMAIL_READONLY));
        assert!(scopes.contains(SCOPE_USERINFO_EMAIL));

        assert!(
            build_google_auth_url("   ", "http://127.0.0.1:1/oauth/callback", "s", "c").is_err()
        );
    }

    #[test]
    fn parse_oauth_callback_request_extracts_code_state_and_errors() {
        let ok_req = "GET /oauth/callback?state=st123&code=auth-code-999&scope=email HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n";
        let (code, state, err) = parse_oauth_callback_request(ok_req).unwrap();
        assert_eq!(code.as_deref(), Some("auth-code-999"));
        assert_eq!(state.as_deref(), Some("st123"));
        assert_eq!(err, None);

        let denied_req = "GET /oauth/callback?error=access_denied&state=st123 HTTP/1.1\r\n";
        let (code2, state2, err2) = parse_oauth_callback_request(denied_req).unwrap();
        assert_eq!(code2, None);
        assert_eq!(state2.as_deref(), Some("st123"));
        assert_eq!(err2.as_deref(), Some("access_denied"));

        assert!(parse_oauth_callback_request("GET /wrong/path?code=1 HTTP/1.1\r\n").is_err());
        assert!(parse_oauth_callback_request("POST /oauth/callback HTTP/1.1\r\n").is_err());
    }

    #[test]
    fn legacy_gmail_bundle_migrates_to_unified_key_and_reports_status() {
        let dir = std::env::temp_dir().join(format!(
            "tauri_os_oauth_test_{}_{}",
            std::process::id(),
            rand::random::<u32>()
        ));
        let _ = std::fs::remove_dir_all(&dir);

        // Simulate legacy bundle without `scopes` field
        let legacy_json = r#"{"access_token":"ya29.legacy","refresh_token":"1//ref","expires_at":9999999999,"client_id":"cid","client_secret":null,"email":"user@gmail.com"}"#;
        set_secret_in_dir(&dir, GMAIL_OAUTH_SECRET_KEY, legacy_json).unwrap();

        let loaded = load_google_bundle_in_dir(&dir).unwrap().unwrap();
        assert_eq!(loaded.email, "user@gmail.com");
        let status = compute_oauth_status(Some(&loaded));
        assert!(status.connected);
        assert!(status.gmail_enabled);
        assert!(!status.drive_enabled);

        // Unified key should now be populated by migration
        assert!(get_secret_in_dir(&dir, GOOGLE_OAUTH_SECRET_KEY)
            .unwrap()
            .is_some());

        // Saving unified bundle enables both Drive and Gmail
        let unified = StoredGoogleOAuthBundle {
            access_token: "ya29.unified".into(),
            refresh_token: Some("1//ref2".into()),
            expires_at: 9999999999,
            client_id: "cid".into(),
            client_secret: None,
            email: "user@gmail.com".into(),
            scopes: vec![
                SCOPE_DRIVE_FILE.into(),
                SCOPE_GMAIL_READONLY.into(),
                SCOPE_USERINFO_EMAIL.into(),
            ],
        };
        save_google_bundle_in_dir(&dir, &unified).unwrap();
        let reloaded = load_google_bundle_in_dir(&dir).unwrap().unwrap();
        let unified_status = compute_oauth_status(Some(&reloaded));
        assert!(unified_status.drive_enabled);
        assert!(unified_status.gmail_enabled);

        let _ = std::fs::remove_dir_all(&dir);
    }
}
