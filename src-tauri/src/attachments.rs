use base64::Engine;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

pub const MAX_ATTACHMENT_SIZE_BYTES: usize = 25 * 1024 * 1024; // 25 MB

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalAttachmentSaveResult {
    pub local_path: String,
    pub size_bytes: usize,
    pub sha256: String,
    pub file_name: String,
    pub mime_type: String,
}

pub fn validate_drive_folder(drive_folder: &str) -> Result<&str, String> {
    match drive_folder.trim() {
        "tasks" => Ok("tasks"),
        "notes" => Ok("notes"),
        "transactions" => Ok("transactions"),
        other => Err(format!("Unsupported attachment drive folder: {}", other)),
    }
}

pub fn sanitize_attachment_id(attachment_id: &str) -> Result<String, String> {
    let trimmed = attachment_id.trim();
    if trimmed.is_empty() || trimmed.len() > 128 {
        return Err("Invalid attachment ID".into());
    }
    let clean: String = trimmed
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .collect();
    if clean.is_empty() || clean != trimmed {
        return Err("Attachment ID contains disallowed characters".into());
    }
    Ok(clean)
}

pub fn sanitize_file_name(raw: &str) -> String {
    // Strip any directory components first
    let last_segment = raw.rsplit(['/', '\\']).next().unwrap_or("").trim();

    let mut sanitized = String::with_capacity(last_segment.len());
    for ch in last_segment.chars() {
        let disallowed = ch.is_control()
            || matches!(
                ch,
                '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|' | '\0'
            );
        if disallowed {
            sanitized.push('_');
        } else {
            sanitized.push(ch);
        }
    }

    // Eliminate any path traversal sequences and leading/trailing dots/spaces
    while sanitized.contains("..") {
        sanitized = sanitized.replace("..", "_");
    }
    let trimmed = sanitized.trim_matches(|c: char| c == '.' || c.is_whitespace());
    let mut final_name = if trimmed.is_empty() || trimmed.chars().all(|c| c == '_') {
        "attachment.bin".to_string()
    } else {
        trimmed.to_string()
    };

    // Cap filename length to keep paths well within OS limits
    if final_name.chars().count() > 180 {
        final_name = final_name.chars().take(180).collect();
    }
    final_name
}

pub fn guess_mime_type(file_name: &str) -> String {
    let ext = Path::new(file_name)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();

    match ext.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "svg" => "image/svg+xml",
        "bmp" => "image/bmp",
        "pdf" => "application/pdf",
        "txt" => "text/plain",
        "md" => "text/markdown",
        "csv" => "text/csv",
        "json" => "application/json",
        "xml" => "application/xml",
        "html" | "htm" => "text/html",
        "zip" => "application/zip",
        "doc" => "application/msword",
        "docx" => "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "xls" => "application/vnd.ms-excel",
        "xlsx" => "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "ppt" => "application/vnd.ms-powerpoint",
        "pptx" => "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        "mp3" => "audio/mpeg",
        "wav" => "audio/wav",
        "mp4" => "video/mp4",
        "webm" => "video/webm",
        _ => "application/octet-stream",
    }
    .to_string()
}

pub(crate) fn attachments_root_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let data_dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    Ok(data_dir.join("attachments"))
}

pub(crate) fn ensure_path_inside_root(root: &Path, target: &Path) -> Result<PathBuf, String> {
    std::fs::create_dir_all(root)
        .map_err(|e| format!("Failed to create attachments directory: {}", e))?;
    let canonical_root = std::fs::canonicalize(root)
        .map_err(|e| format!("Failed to resolve attachments root: {}", e))?;
    let canonical_target = std::fs::canonicalize(target)
        .map_err(|e| format!("Attachment file not found or inaccessible: {}", e))?;

    if !canonical_target.starts_with(&canonical_root) {
        return Err("Access denied: path is outside the local attachments cache".into());
    }
    Ok(canonical_target)
}

pub(crate) fn check_cache_destination(root: &Path, dest: &Path) -> Result<(), String> {
    let parent = dest.parent().ok_or("Missing attachment folder")?;
    if parent.parent() != Some(root) || dest.file_name().is_none() {
        return Err("Invalid attachment destination".into());
    }
    validate_drive_folder(parent.file_name().and_then(|p| p.to_str()).unwrap_or(""))?;
    std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    ensure_path_inside_root(root, parent)?;
    if dest.is_symlink() || (dest.exists() && !dest.is_file()) {
        return Err("Invalid attachment file".into());
    }
    Ok(())
}

pub(crate) fn save_bytes_in_root(
    root: &Path,
    file_name: &str,
    mime_type: &str,
    bytes: &[u8],
    attachment_id: &str,
    drive_folder: &str,
) -> Result<LocalAttachmentSaveResult, String> {
    if bytes.len() > MAX_ATTACHMENT_SIZE_BYTES {
        return Err(format!(
            "Attachment exceeds maximum allowed size of 25 MB ({} bytes)",
            bytes.len()
        ));
    }

    let folder = validate_drive_folder(drive_folder)?;
    let clean_id = sanitize_attachment_id(attachment_id)?;
    let clean_name = sanitize_file_name(file_name);

    let folder_dir = root.join(folder);
    std::fs::create_dir_all(&folder_dir)
        .map_err(|e| format!("Failed to create attachment folder: {}", e))?;

    let dest_path = folder_dir.join(format!("{}_{}", clean_id, clean_name));
    check_cache_destination(root, &dest_path)?;
    std::fs::write(&dest_path, bytes)
        .map_err(|e| format!("Failed to write attachment file: {}", e))?;

    let digest = Sha256::digest(bytes);
    let sha256 = hex::encode(digest);
    let effective_mime = if mime_type.trim().is_empty() {
        guess_mime_type(&clean_name)
    } else {
        mime_type.trim().to_string()
    };

    Ok(LocalAttachmentSaveResult {
        local_path: dest_path.to_string_lossy().to_string(),
        size_bytes: bytes.len(),
        sha256,
        file_name: clean_name,
        mime_type: effective_mime,
    })
}

pub(crate) fn save_from_path_in_root(
    root: &Path,
    source_path: &Path,
    attachment_id: &str,
    drive_folder: &str,
) -> Result<LocalAttachmentSaveResult, String> {
    let metadata = std::fs::metadata(source_path)
        .map_err(|e| format!("Cannot read source attachment: {}", e))?;
    if !metadata.is_file() {
        return Err("Source attachment path is not a regular file".into());
    }
    if metadata.len() > MAX_ATTACHMENT_SIZE_BYTES as u64 {
        return Err(format!(
            "Attachment exceeds maximum allowed size of 25 MB ({} bytes)",
            metadata.len()
        ));
    }

    let bytes = std::fs::read(source_path)
        .map_err(|e| format!("Failed to read source attachment: {}", e))?;
    let raw_name = source_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("attachment.bin");
    let mime = guess_mime_type(raw_name);

    save_bytes_in_root(root, raw_name, &mime, &bytes, attachment_id, drive_folder)
}

pub(crate) fn read_base64_in_root(root: &Path, local_path: &Path) -> Result<String, String> {
    let safe_path = ensure_path_inside_root(root, local_path)?;
    let meta =
        std::fs::metadata(&safe_path).map_err(|e| format!("Failed to stat attachment: {}", e))?;
    if meta.len() > MAX_ATTACHMENT_SIZE_BYTES as u64 {
        return Err("Attachment exceeds 25 MB read limit".into());
    }
    let bytes =
        std::fs::read(&safe_path).map_err(|e| format!("Failed to read attachment: {}", e))?;
    Ok(base64::engine::general_purpose::STANDARD.encode(bytes))
}

pub(crate) fn delete_local_in_root(root: &Path, local_path: &Path) -> Result<(), String> {
    if !local_path.exists() {
        return Ok(());
    }
    let safe_path = ensure_path_inside_root(root, local_path)?;
    std::fs::remove_file(&safe_path)
        .map_err(|e| format!("Failed to delete local attachment: {}", e))?;
    Ok(())
}

#[tauri::command]
pub fn attachment_save_from_path(
    app: AppHandle,
    source_path: String,
    attachment_id: String,
    drive_folder: String,
) -> Result<LocalAttachmentSaveResult, String> {
    let root = attachments_root_dir(&app)?;
    use tauri_plugin_fs::FsExt;
    if !app.fs_scope().is_allowed(Path::new(&source_path)) {
        return Err("Attachment outside file dialog scope".into());
    }
    save_from_path_in_root(
        &root,
        Path::new(&source_path),
        &attachment_id,
        &drive_folder,
    )
}

#[tauri::command]
pub fn attachment_save_bytes(
    app: AppHandle,
    file_name: String,
    mime_type: String,
    bytes_base64: String,
    attachment_id: String,
    drive_folder: String,
) -> Result<LocalAttachmentSaveResult, String> {
    let stripped = match bytes_base64.split_once(";base64,") {
        Some((_, b64)) => b64,
        None => bytes_base64.as_str(),
    };
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(stripped.trim())
        .map_err(|e| format!("Invalid base64 attachment payload: {}", e))?;

    let root = attachments_root_dir(&app)?;
    save_bytes_in_root(
        &root,
        &file_name,
        &mime_type,
        &bytes,
        &attachment_id,
        &drive_folder,
    )
}

#[tauri::command]
pub fn attachment_read_base64(app: AppHandle, local_path: String) -> Result<String, String> {
    let root = attachments_root_dir(&app)?;
    read_base64_in_root(&root, Path::new(&local_path))
}

#[tauri::command]
pub fn attachment_open_external(app: AppHandle, local_path: String) -> Result<(), String> {
    let root = attachments_root_dir(&app)?;
    let safe_path = ensure_path_inside_root(&root, Path::new(&local_path))?;
    let path_str = safe_path.to_string_lossy().to_string();

    #[cfg(windows)]
    {
        std::process::Command::new("cmd")
            .args(["/C", "start", "", &path_str])
            .spawn()
            .map_err(|e| format!("Failed to open attachment: {}", e))?;
        Ok(())
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(&path_str)
            .spawn()
            .map_err(|e| format!("Failed to open attachment: {}", e))?;
        return Ok(());
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        std::process::Command::new("xdg-open")
            .arg(&path_str)
            .spawn()
            .map_err(|e| format!("Failed to open attachment: {}", e))?;
        return Ok(());
    }
}

#[tauri::command]
pub fn attachment_delete_local(app: AppHandle, local_path: String) -> Result<(), String> {
    let root = attachments_root_dir(&app)?;
    delete_local_in_root(&root, Path::new(&local_path))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cache_destination_requires_a_known_direct_subfolder() {
        let root = Path::new("fixture-cache");
        assert!(check_cache_destination(root, Path::new("elsewhere/tasks/item")).is_err());
        assert!(check_cache_destination(root, &root.join("unknown/item")).is_err());
        assert!(check_cache_destination(root, &root.join("tasks/sub/item")).is_err());
    }

    #[test]
    fn sanitize_file_name_blocks_path_traversal_and_invalid_chars() {
        assert_eq!(sanitize_file_name("../../etc/passwd"), "passwd");
        assert_eq!(
            sanitize_file_name(r"..\..\Windows\System32\cmd.exe"),
            "cmd.exe"
        );
        assert_eq!(sanitize_file_name(".."), "attachment.bin");
        assert_eq!(sanitize_file_name("   "), "attachment.bin");
        assert_eq!(
            sanitize_file_name("receipt:2026*01?.pdf"),
            "receipt_2026_01_.pdf"
        );
        assert_eq!(
            sanitize_file_name("invoice..final.pdf"),
            "invoice_final.pdf"
        );
        assert_eq!(sanitize_file_name("Квартира 2026.pdf"), "Квартира 2026.pdf");
    }

    #[test]
    fn attachment_save_enforces_25mb_limit_and_round_trips() {
        let dir = std::env::temp_dir().join(format!(
            "tauri_os_attachments_test_{}_{}",
            std::process::id(),
            rand::random::<u32>()
        ));
        let _ = std::fs::remove_dir_all(&dir);

        // Exceeding 25 MB must fail
        let oversized = vec![0u8; MAX_ATTACHMENT_SIZE_BYTES + 1];
        assert!(save_bytes_in_root(
            &dir,
            "huge.bin",
            "application/octet-stream",
            &oversized,
            "att-1",
            "tasks"
        )
        .is_err());

        // Invalid folder must fail
        assert!(save_bytes_in_root(
            &dir,
            "doc.pdf",
            "application/pdf",
            b"hello",
            "att-1",
            "../escape"
        )
        .is_err());

        // Valid save + read + sha256 + delete
        let payload = b"Receipt #42 - 150 UAH";
        let saved = save_bytes_in_root(
            &dir,
            "../nested/receipt.txt",
            "text/plain",
            payload,
            "att_42",
            "transactions",
        )
        .unwrap();

        assert_eq!(saved.file_name, "receipt.txt");
        assert_eq!(saved.size_bytes, payload.len());
        assert_eq!(saved.sha256, hex::encode(Sha256::digest(payload)));
        assert!(Path::new(&saved.local_path).exists());

        let b64 = read_base64_in_root(&dir, Path::new(&saved.local_path)).unwrap();
        let decoded = base64::engine::general_purpose::STANDARD
            .decode(b64)
            .unwrap();
        assert_eq!(decoded, payload);

        // Path outside root must be rejected
        let outside = std::env::temp_dir().join("outside_secret.txt");
        std::fs::write(&outside, b"nope").unwrap();
        assert!(read_base64_in_root(&dir, &outside).is_err());
        let _ = std::fs::remove_file(&outside);

        delete_local_in_root(&dir, Path::new(&saved.local_path)).unwrap();
        assert!(!Path::new(&saved.local_path).exists());

        let _ = std::fs::remove_dir_all(&dir);
    }
}
