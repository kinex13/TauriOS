use rand::RngCore;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use tauri::{AppHandle, Manager};

use crate::crypto::{decrypt_bytes_if_needed, encrypt_bytes_if_enabled};
use crate::oauth::get_valid_google_access_token;

const DRIVE_FILES_API: &str = "https://www.googleapis.com/drive/v3/files";
const DRIVE_UPLOAD_API: &str = "https://www.googleapis.com/upload/drive/v3/files";
const FOLDER_MIME_TYPE: &str = "application/vnd.google-apps.folder";
const ROOT_FOLDER_NAME: &str = "TauriOS";
const MAX_BACKUPS_TO_RETAIN: usize = 7;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DriveStructure {
    pub root_id: String,
    pub sync_id: String,
    pub backups_id: String,
    pub attachments_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DriveFileMetadata {
    pub id: String,
    pub name: String,
    pub mime_type: String,
    pub size: u64,
    pub modified_time: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DriveBackupEntry {
    pub file_id: String,
    pub name: String,
    pub size_bytes: u64,
    pub modified_time: String,
    pub encrypted: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct DriveApiFile {
    id: String,
    name: Option<String>,
    mime_type: Option<String>,
    size: Option<String>,
    modified_time: Option<String>,
}

#[derive(Debug, Deserialize)]
struct DriveApiListResponse {
    files: Option<Vec<DriveApiFile>>,
}

impl From<DriveApiFile> for DriveFileMetadata {
    fn from(f: DriveApiFile) -> Self {
        Self {
            id: f.id,
            name: f.name.unwrap_or_default(),
            mime_type: f
                .mime_type
                .unwrap_or_else(|| "application/octet-stream".to_string()),
            size: f
                .size
                .as_deref()
                .and_then(|s| s.parse::<u64>().ok())
                .unwrap_or(0),
            modified_time: f.modified_time.unwrap_or_default(),
        }
    }
}

fn escape_drive_query_literal(value: &str) -> String {
    value.replace('\\', "\\\\").replace('\'', "\\'")
}

fn parse_folder_segments(folder_path: &str) -> Result<Vec<String>, String> {
    let trimmed = folder_path.trim().trim_matches('/');
    if trimmed.is_empty() {
        return Ok(Vec::new());
    }
    let mut segments = Vec::new();
    for seg in trimmed.split('/') {
        let s = seg.trim();
        if s.is_empty() || s == "." || s == ".." || s.contains('\\') {
            return Err(format!("Invalid Google Drive folder path: {}", folder_path));
        }
        segments.push(s.to_string());
    }
    Ok(segments)
}

async fn find_or_create_folder(
    client: &reqwest::Client,
    token: &str,
    name: &str,
    parent_id: Option<&str>,
) -> Result<String, String> {
    let escaped = escape_drive_query_literal(name);
    let query = match parent_id {
        Some(pid) => format!(
            "name = '{}' and mimeType = '{}' and '{}' in parents and trashed = false",
            escaped,
            FOLDER_MIME_TYPE,
            escape_drive_query_literal(pid)
        ),
        None => format!(
            "name = '{}' and mimeType = '{}' and 'root' in parents and trashed = false",
            escaped, FOLDER_MIME_TYPE
        ),
    };

    let resp = client
        .get(DRIVE_FILES_API)
        .bearer_auth(token)
        .query(&[
            ("q", query.as_str()),
            ("fields", "files(id,name)"),
            ("spaces", "drive"),
            ("pageSize", "1"),
        ])
        .send()
        .await
        .map_err(|e| format!("Drive folder lookup network error: {}", e.without_url()))?;

    let status = resp.status();
    let body = resp
        .text()
        .await
        .map_err(|e| format!("Drive folder lookup read error: {}", e.without_url()))?;
    if let Some(err) = crate::map_http_status_error(status.as_u16(), &body, false) {
        return Err(err);
    }

    let list: DriveApiListResponse = serde_json::from_str(&body)
        .map_err(|e| format!("Drive folder lookup parse error: {}", e))?;
    if let Some(existing) = list.files.and_then(|mut v| v.drain(..).next()) {
        return Ok(existing.id);
    }

    let mut meta = serde_json::json!({
        "name": name,
        "mimeType": FOLDER_MIME_TYPE,
    });
    if let Some(pid) = parent_id {
        meta["parents"] = serde_json::json!([pid]);
    }

    let create_resp = client
        .post(DRIVE_FILES_API)
        .bearer_auth(token)
        .query(&[("fields", "id")])
        .json(&meta)
        .send()
        .await
        .map_err(|e| format!("Drive folder create network error: {}", e.without_url()))?;

    let create_status = create_resp.status();
    let create_body = create_resp
        .text()
        .await
        .map_err(|e| format!("Drive folder create read error: {}", e.without_url()))?;
    if let Some(err) = crate::map_http_status_error(create_status.as_u16(), &create_body, false) {
        return Err(err);
    }

    let created: DriveApiFile = serde_json::from_str(&create_body)
        .map_err(|e| format!("Drive folder create parse error: {}", e))?;
    Ok(created.id)
}

async fn resolve_folder_path(
    client: &reqwest::Client,
    token: &str,
    folder_path: &str,
) -> Result<String, String> {
    let segments = parse_folder_segments(folder_path)?;
    let mut current_id = find_or_create_folder(client, token, ROOT_FOLDER_NAME, None).await?;
    for seg in segments {
        current_id = find_or_create_folder(client, token, &seg, Some(&current_id)).await?;
    }
    Ok(current_id)
}

async fn find_file_in_folder(
    client: &reqwest::Client,
    token: &str,
    folder_id: &str,
    file_name: &str,
) -> Result<Option<String>, String> {
    let query = format!(
        "name = '{}' and '{}' in parents and trashed = false and mimeType != '{}'",
        escape_drive_query_literal(file_name),
        escape_drive_query_literal(folder_id),
        FOLDER_MIME_TYPE
    );

    let resp = client
        .get(DRIVE_FILES_API)
        .bearer_auth(token)
        .query(&[
            ("q", query.as_str()),
            ("fields", "files(id)"),
            ("spaces", "drive"),
            ("pageSize", "1"),
        ])
        .send()
        .await
        .map_err(|e| format!("Drive file lookup network error: {}", e.without_url()))?;

    let status = resp.status();
    let body = resp
        .text()
        .await
        .map_err(|e| format!("Drive file lookup read error: {}", e.without_url()))?;
    if let Some(err) = crate::map_http_status_error(status.as_u16(), &body, false) {
        return Err(err);
    }

    let list: DriveApiListResponse =
        serde_json::from_str(&body).map_err(|e| format!("Drive file lookup parse error: {}", e))?;
    Ok(list
        .files
        .and_then(|mut v| v.drain(..).next())
        .map(|f| f.id))
}

fn build_multipart_related_body(
    boundary: &str,
    metadata_json: &str,
    mime_type: &str,
    payload: &[u8],
) -> Vec<u8> {
    let mut body = Vec::with_capacity(metadata_json.len() + payload.len() + 256);
    body.extend_from_slice(format!("--{}\r\n", boundary).as_bytes());
    body.extend_from_slice(b"Content-Type: application/json; charset=UTF-8\r\n\r\n");
    body.extend_from_slice(metadata_json.as_bytes());
    body.extend_from_slice(format!("\r\n--{}\r\n", boundary).as_bytes());
    body.extend_from_slice(format!("Content-Type: {}\r\n\r\n", mime_type).as_bytes());
    body.extend_from_slice(payload);
    body.extend_from_slice(format!("\r\n--{}--\r\n", boundary).as_bytes());
    body
}

async fn upload_bytes_to_folder(
    client: &reqwest::Client,
    token: &str,
    folder_id: &str,
    file_name: &str,
    mime_type: &str,
    payload: &[u8],
) -> Result<DriveFileMetadata, String> {
    let existing_id = find_file_in_folder(client, token, folder_id, file_name).await?;

    let mut rand_bytes = [0u8; 8];
    rand::thread_rng().fill_bytes(&mut rand_bytes);
    let boundary = format!("taurios_boundary_{}", hex::encode(rand_bytes));

    let (req, metadata_json) = if let Some(file_id) = existing_id {
        let url = format!("{}/{}", DRIVE_UPLOAD_API, file_id);
        let meta = serde_json::json!({
            "name": file_name,
            "mimeType": mime_type,
        })
        .to_string();
        (client.patch(&url), meta)
    } else {
        let meta = serde_json::json!({
            "name": file_name,
            "mimeType": mime_type,
            "parents": [folder_id],
        })
        .to_string();
        (client.post(DRIVE_UPLOAD_API), meta)
    };

    let body = build_multipart_related_body(&boundary, &metadata_json, mime_type, payload);

    let resp = req
        .bearer_auth(token)
        .query(&[
            ("uploadType", "multipart"),
            ("fields", "id,name,mimeType,size,modifiedTime"),
        ])
        .header(
            reqwest::header::CONTENT_TYPE,
            format!("multipart/related; boundary={}", boundary),
        )
        .timeout(std::time::Duration::from_secs(120))
        .body(body)
        .send()
        .await
        .map_err(|e| format!("Drive upload network error: {}", e.without_url()))?;

    let status = resp.status();
    let resp_body = resp
        .text()
        .await
        .map_err(|e| format!("Drive upload read error: {}", e.without_url()))?;
    if let Some(err) = crate::map_http_status_error(status.as_u16(), &resp_body, false) {
        return Err(err);
    }

    let api_file: DriveApiFile =
        serde_json::from_str(&resp_body).map_err(|e| format!("Drive upload parse error: {}", e))?;
    Ok(DriveFileMetadata::from(api_file))
}

async fn download_bytes_by_id(
    client: &reqwest::Client,
    token: &str,
    file_id: &str,
) -> Result<Vec<u8>, String> {
    let trimmed = file_id.trim();
    if trimmed.is_empty() {
        return Err("Google Drive fileId is required".into());
    }
    let url = format!("{}/{}", DRIVE_FILES_API, trimmed);
    let resp = client
        .get(&url)
        .bearer_auth(token)
        .query(&[("alt", "media")])
        .timeout(std::time::Duration::from_secs(120))
        .send()
        .await
        .map_err(|e| format!("Drive download network error: {}", e.without_url()))?;

    let status = resp.status();
    let bytes = resp
        .bytes()
        .await
        .map_err(|e| format!("Drive download read error: {}", e.without_url()))?;
    if !status.is_success() {
        let err_body = String::from_utf8_lossy(&bytes);
        if let Some(err) = crate::map_http_status_error(status.as_u16(), &err_body, false) {
            return Err(err);
        }
        return Err(format!("Drive download HTTP {}", status.as_u16()));
    }
    Ok(bytes.to_vec())
}

async fn list_files_in_folder_id(
    client: &reqwest::Client,
    token: &str,
    folder_id: &str,
) -> Result<Vec<DriveFileMetadata>, String> {
    let query = format!(
        "'{}' in parents and trashed = false and mimeType != '{}'",
        escape_drive_query_literal(folder_id),
        FOLDER_MIME_TYPE
    );
    let resp = client
        .get(DRIVE_FILES_API)
        .bearer_auth(token)
        .query(&[
            ("q", query.as_str()),
            ("fields", "files(id,name,mimeType,size,modifiedTime)"),
            ("orderBy", "modifiedTime desc"),
            ("spaces", "drive"),
            ("pageSize", "200"),
        ])
        .send()
        .await
        .map_err(|e| format!("Drive list network error: {}", e.without_url()))?;

    let status = resp.status();
    let body = resp
        .text()
        .await
        .map_err(|e| format!("Drive list read error: {}", e.without_url()))?;
    if let Some(err) = crate::map_http_status_error(status.as_u16(), &body, false) {
        return Err(err);
    }

    let list: DriveApiListResponse =
        serde_json::from_str(&body).map_err(|e| format!("Drive list parse error: {}", e))?;
    Ok(list
        .files
        .unwrap_or_default()
        .into_iter()
        .map(DriveFileMetadata::from)
        .collect())
}

async fn delete_file_by_id(
    client: &reqwest::Client,
    token: &str,
    file_id: &str,
) -> Result<(), String> {
    let trimmed = file_id.trim();
    if trimmed.is_empty() {
        return Err("Google Drive fileId is required".into());
    }
    let url = format!("{}/{}", DRIVE_FILES_API, trimmed);
    let resp = client
        .delete(&url)
        .bearer_auth(token)
        .send()
        .await
        .map_err(|e| format!("Drive delete network error: {}", e.without_url()))?;

    let status = resp.status();
    let body = resp.text().await.unwrap_or_default();
    if let Some(err) = crate::map_http_status_error(status.as_u16(), &body, false) {
        return Err(err);
    }
    Ok(())
}

#[tauri::command]
pub async fn drive_ensure_structure(app: AppHandle) -> Result<DriveStructure, String> {
    let token = get_valid_google_access_token(&app).await?;
    let client = crate::shared_http_client()?;

    let root_id = find_or_create_folder(client, &token, ROOT_FOLDER_NAME, None).await?;
    let sync_id = find_or_create_folder(client, &token, "sync", Some(&root_id)).await?;
    let backups_id = find_or_create_folder(client, &token, "backups", Some(&root_id)).await?;
    let attachments_id =
        find_or_create_folder(client, &token, "attachments", Some(&root_id)).await?;

    // Ensure attachment sub-folders exist
    let _ = find_or_create_folder(client, &token, "tasks", Some(&attachments_id)).await?;
    let _ = find_or_create_folder(client, &token, "notes", Some(&attachments_id)).await?;
    let _ = find_or_create_folder(client, &token, "transactions", Some(&attachments_id)).await?;

    Ok(DriveStructure {
        root_id,
        sync_id,
        backups_id,
        attachments_id,
    })
}

#[tauri::command]
pub async fn drive_list_files(
    app: AppHandle,
    folder_path: String,
) -> Result<Vec<DriveFileMetadata>, String> {
    let token = get_valid_google_access_token(&app).await?;
    let client = crate::shared_http_client()?;
    let folder_id = resolve_folder_path(client, &token, &folder_path).await?;
    list_files_in_folder_id(client, &token, &folder_id).await
}

#[tauri::command]
pub async fn drive_upload_text(
    app: AppHandle,
    folder_path: String,
    file_name: String,
    content: String,
    encrypt: Option<bool>,
) -> Result<DriveFileMetadata, String> {
    let token = get_valid_google_access_token(&app).await?;
    let client = crate::shared_http_client()?;
    let folder_id = resolve_folder_path(client, &token, &folder_path).await?;

    let (payload, was_encrypted) = encrypt_bytes_if_enabled(&app, content.as_bytes(), encrypt)?;
    let mime = if was_encrypted {
        "application/octet-stream"
    } else if file_name.ends_with(".json") {
        "application/json"
    } else {
        "text/plain"
    };

    upload_bytes_to_folder(client, &token, &folder_id, &file_name, mime, &payload).await
}

#[tauri::command]
pub async fn drive_download_text(
    app: AppHandle,
    file_id: String,
    decrypt: Option<bool>,
) -> Result<String, String> {
    let token = get_valid_google_access_token(&app).await?;
    let client = crate::shared_http_client()?;
    let raw = download_bytes_by_id(client, &token, &file_id).await?;
    let plain = decrypt_bytes_if_needed(&app, &raw, decrypt)?;
    String::from_utf8(plain).map_err(|e| format!("Downloaded text is not valid UTF-8: {}", e))
}

#[tauri::command]
pub async fn drive_upload_file(
    app: AppHandle,
    folder_path: String,
    file_name: String,
    local_path: String,
    mime_type: Option<String>,
    encrypt: Option<bool>,
) -> Result<DriveFileMetadata, String> {
    let root = crate::attachments::attachments_root_dir(&app)?;
    let path =
        crate::attachments::ensure_path_inside_root(&root, std::path::Path::new(&local_path))?;
    let raw =
        std::fs::read(path).map_err(|e| format!("Failed to read local file for upload: {}", e))?;
    let (payload, was_encrypted) = encrypt_bytes_if_enabled(&app, &raw, encrypt)?;
    let effective_mime = if was_encrypted {
        "application/octet-stream".to_string()
    } else {
        mime_type
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| "application/octet-stream".to_string())
    };

    let token = get_valid_google_access_token(&app).await?;
    let client = crate::shared_http_client()?;
    let folder_id = resolve_folder_path(client, &token, &folder_path).await?;

    upload_bytes_to_folder(
        client,
        &token,
        &folder_id,
        &file_name,
        &effective_mime,
        &payload,
    )
    .await
}

#[tauri::command]
pub async fn drive_download_file(
    app: AppHandle,
    file_id: String,
    dest_path: String,
    decrypt: Option<bool>,
) -> Result<String, String> {
    let root = crate::attachments::attachments_root_dir(&app)?;
    let dest = PathBuf::from(&dest_path);
    crate::attachments::check_cache_destination(&root, &dest)?;
    let token = get_valid_google_access_token(&app).await?;
    let client = crate::shared_http_client()?;
    let raw = download_bytes_by_id(client, &token, &file_id).await?;
    let plain = decrypt_bytes_if_needed(&app, &raw, decrypt)?;

    std::fs::write(&dest, &plain).map_err(|e| format!("Failed to write downloaded file: {}", e))?;
    Ok(dest.to_string_lossy().to_string())
}

#[tauri::command]
pub async fn drive_delete_file(app: AppHandle, file_id: String) -> Result<(), String> {
    let token = get_valid_google_access_token(&app).await?;
    let client = crate::shared_http_client()?;
    delete_file_by_id(client, &token, &file_id).await
}

#[tauri::command]
pub async fn drive_create_db_backup(
    app: AppHandle,
    encrypt: Option<bool>,
) -> Result<DriveBackupEntry, String> {
    let config_dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    let db_file = config_dir.join("life_organizer.db");
    let temp_path = std::env::temp_dir().join(format!(
        "tauri_os_drive_backup_{}_{}.db",
        std::process::id(),
        rand::random::<u32>()
    ));

    crate::vacuum_sqlite_backup_to(&db_file, &temp_path).await?;
    let raw_bytes = std::fs::read(&temp_path);
    let _ = std::fs::remove_file(&temp_path);
    let db_bytes = raw_bytes.map_err(|e| format!("Failed to read temporary DB backup: {}", e))?;

    let (payload, was_encrypted) = encrypt_bytes_if_enabled(&app, &db_bytes, encrypt)?;
    let date_str = chrono::Utc::now().format("%Y-%m-%d").to_string();
    let file_name = if was_encrypted {
        format!("tauri-os-backup-{}.db.enc", date_str)
    } else {
        format!("tauri-os-backup-{}.db", date_str)
    };

    let token = get_valid_google_access_token(&app).await?;
    let client = crate::shared_http_client()?;
    let backups_folder_id = resolve_folder_path(client, &token, "backups").await?;

    let uploaded = upload_bytes_to_folder(
        client,
        &token,
        &backups_folder_id,
        &file_name,
        "application/octet-stream",
        &payload,
    )
    .await?;

    // Prune older backups beyond the 7 most recent
    if let Ok(mut existing) = list_files_in_folder_id(client, &token, &backups_folder_id).await {
        existing.retain(|f| f.name.starts_with("tauri-os-backup-"));
        existing.sort_by(|a, b| {
            b.modified_time
                .cmp(&a.modified_time)
                .then_with(|| b.name.cmp(&a.name))
        });
        for stale in existing.into_iter().skip(MAX_BACKUPS_TO_RETAIN) {
            let _ = delete_file_by_id(client, &token, &stale.id).await;
        }
    }

    Ok(DriveBackupEntry {
        file_id: uploaded.id,
        name: uploaded.name,
        size_bytes: if uploaded.size > 0 {
            uploaded.size
        } else {
            payload.len() as u64
        },
        modified_time: uploaded.modified_time,
        encrypted: was_encrypted,
    })
}

#[tauri::command]
pub async fn drive_restore_db_backup(
    app: AppHandle,
    file_id: String,
    encrypted: Option<bool>,
) -> Result<String, String> {
    let token = get_valid_google_access_token(&app).await?;
    let client = crate::shared_http_client()?;
    let raw = download_bytes_by_id(client, &token, &file_id).await?;
    let plain = decrypt_bytes_if_needed(&app, &raw, encrypted)?;

    if !plain.starts_with(b"SQLite format 3\0") {
        return Err(
            "Downloaded backup is not a valid SQLite database (check encryption passphrase)".into(),
        );
    }

    let config_dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    let backups_dir = config_dir.join("restored_backups");
    std::fs::create_dir_all(&backups_dir)
        .map_err(|e| format!("Failed to create restore directory: {}", e))?;

    let ts = chrono::Utc::now().format("%Y%m%d_%H%M%S").to_string();
    let restored_path = backups_dir.join(format!("life_organizer_restored_{}.db", ts));
    std::fs::write(&restored_path, &plain)
        .map_err(|e| format!("Failed to write restored database file: {}", e))?;

    Ok(restored_path.to_string_lossy().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_folder_segments_validates_paths() {
        assert_eq!(parse_folder_segments("sync").unwrap(), vec!["sync"]);
        assert_eq!(
            parse_folder_segments("/attachments/tasks/").unwrap(),
            vec!["attachments", "tasks"]
        );
        assert!(parse_folder_segments("").unwrap().is_empty());
        assert!(parse_folder_segments("../secret").is_err());
        assert!(parse_folder_segments("attachments\\tasks").is_err());
    }

    #[test]
    fn multipart_related_body_formats_boundaries_and_payload() {
        let body = build_multipart_related_body(
            "test_boundary",
            r#"{"name":"tasks.json"}"#,
            "application/json",
            b"[1,2,3]",
        );
        let text = String::from_utf8(body).unwrap();
        assert!(text.starts_with("--test_boundary\r\n"));
        assert!(text.contains(r#"{"name":"tasks.json"}"#));
        assert!(text.contains("Content-Type: application/json\r\n\r\n[1,2,3]"));
        assert!(text.ends_with("--test_boundary--\r\n"));
    }
}
