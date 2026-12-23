use std::collections::{BTreeMap, HashMap};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use tauri::{AppHandle, Manager};

const VAULT_FILE_NAME: &str = "secure_vault.dpapi";
const VAULT_ENTROPY: &[u8] = b"TauriOS.SecureVault.v1";

fn vault_lock() -> &'static Mutex<()> {
    static LOCK: OnceLock<Mutex<()>> = OnceLock::new();
    LOCK.get_or_init(|| Mutex::new(()))
}

#[cfg(windows)]
mod win_dpapi {
    use core::ffi::c_void;
    use std::ptr;

    #[repr(C)]
    struct DataBlob {
        cb_data: u32,
        pb_data: *mut u8,
    }

    const CRYPTPROTECT_UI_FORBIDDEN: u32 = 0x1;

    #[link(name = "crypt32")]
    extern "system" {
        fn CryptProtectData(
            p_data_in: *const DataBlob,
            sz_data_descr: *const u16,
            p_optional_entropy: *const DataBlob,
            pv_reserved: *mut c_void,
            p_prompt_struct: *mut c_void,
            dw_flags: u32,
            p_data_out: *mut DataBlob,
        ) -> i32;

        fn CryptUnprotectData(
            p_data_in: *const DataBlob,
            ppsz_data_descr: *mut *mut u16,
            p_optional_entropy: *const DataBlob,
            pv_reserved: *mut c_void,
            p_prompt_struct: *mut c_void,
            dw_flags: u32,
            p_data_out: *mut DataBlob,
        ) -> i32;
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn LocalFree(hmem: *mut c_void) -> *mut c_void;
    }

    pub fn protect(plaintext: &[u8], entropy: &[u8]) -> Result<Vec<u8>, String> {
        let mut in_buf = plaintext.to_vec();
        let mut entropy_buf = entropy.to_vec();
        let in_blob = DataBlob {
            cb_data: u32::try_from(in_buf.len())
                .map_err(|_| "Secret payload too large".to_string())?,
            pb_data: in_buf.as_mut_ptr(),
        };
        let entropy_blob = DataBlob {
            cb_data: u32::try_from(entropy_buf.len())
                .map_err(|_| "Entropy too large".to_string())?,
            pb_data: entropy_buf.as_mut_ptr(),
        };
        let mut out_blob = DataBlob {
            cb_data: 0,
            pb_data: ptr::null_mut(),
        };

        let ok = unsafe {
            CryptProtectData(
                &in_blob,
                ptr::null(),
                &entropy_blob,
                ptr::null_mut(),
                ptr::null_mut(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut out_blob,
            )
        };
        if ok == 0 || out_blob.pb_data.is_null() {
            return Err(format!(
                "DPAPI protect failed: {}",
                std::io::Error::last_os_error()
            ));
        }
        let result = unsafe {
            let slice = std::slice::from_raw_parts(out_blob.pb_data, out_blob.cb_data as usize);
            let vec = slice.to_vec();
            LocalFree(out_blob.pb_data.cast());
            vec
        };
        Ok(result)
    }

    pub fn unprotect(ciphertext: &[u8], entropy: &[u8]) -> Result<Vec<u8>, String> {
        if ciphertext.is_empty() {
            return Ok(Vec::new());
        }
        let mut in_buf = ciphertext.to_vec();
        let mut entropy_buf = entropy.to_vec();
        let in_blob = DataBlob {
            cb_data: u32::try_from(in_buf.len()).map_err(|_| "Ciphertext too large".to_string())?,
            pb_data: in_buf.as_mut_ptr(),
        };
        let entropy_blob = DataBlob {
            cb_data: u32::try_from(entropy_buf.len())
                .map_err(|_| "Entropy too large".to_string())?,
            pb_data: entropy_buf.as_mut_ptr(),
        };
        let mut out_blob = DataBlob {
            cb_data: 0,
            pb_data: ptr::null_mut(),
        };

        let ok = unsafe {
            CryptUnprotectData(
                &in_blob,
                ptr::null_mut(),
                &entropy_blob,
                ptr::null_mut(),
                ptr::null_mut(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut out_blob,
            )
        };
        if ok == 0 || out_blob.pb_data.is_null() {
            return Err(format!(
                "DPAPI unprotect failed: {}",
                std::io::Error::last_os_error()
            ));
        }
        let result = unsafe {
            let slice = std::slice::from_raw_parts(out_blob.pb_data, out_blob.cb_data as usize);
            let vec = slice.to_vec();
            LocalFree(out_blob.pb_data.cast());
            vec
        };
        Ok(result)
    }
}

fn encrypt_bytes(plaintext: &[u8]) -> Result<Vec<u8>, String> {
    #[cfg(windows)]
    {
        win_dpapi::protect(plaintext, VAULT_ENTROPY)
    }
    #[cfg(not(windows))]
    {
        use base64::Engine;
        let encoded = base64::engine::general_purpose::STANDARD.encode(plaintext);
        Ok(encoded.into_bytes())
    }
}

fn decrypt_bytes(ciphertext: &[u8]) -> Result<Vec<u8>, String> {
    #[cfg(windows)]
    {
        win_dpapi::unprotect(ciphertext, VAULT_ENTROPY)
    }
    #[cfg(not(windows))]
    {
        use base64::Engine;
        base64::engine::general_purpose::STANDARD
            .decode(ciphertext)
            .map_err(|e| format!("Vault decode error: {}", e))
    }
}

fn vault_file_path(dir: &Path) -> PathBuf {
    dir.join(VAULT_FILE_NAME)
}

fn load_map_unlocked(dir: &Path) -> Result<BTreeMap<String, String>, String> {
    let path = vault_file_path(dir);
    if !path.exists() {
        return Ok(BTreeMap::new());
    }
    let encrypted = std::fs::read(&path).map_err(|e| format!("Read vault failed: {}", e))?;
    if encrypted.is_empty() {
        return Ok(BTreeMap::new());
    }
    let plaintext = decrypt_bytes(&encrypted)?;
    if plaintext.is_empty() {
        return Ok(BTreeMap::new());
    }
    serde_json::from_slice(&plaintext).map_err(|e| format!("Parse vault JSON failed: {}", e))
}

fn save_map_unlocked(dir: &Path, map: &BTreeMap<String, String>) -> Result<(), String> {
    std::fs::create_dir_all(dir).map_err(|e| format!("Create vault dir failed: {}", e))?;
    let json = serde_json::to_vec(map).map_err(|e| format!("Serialize vault failed: {}", e))?;
    let encrypted = encrypt_bytes(&json)?;
    let path = vault_file_path(dir);
    std::fs::write(&path, encrypted).map_err(|e| format!("Write vault failed: {}", e))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o600));
    }
    Ok(())
}

fn validate_secret_key(key: &str) -> Result<&str, String> {
    let trimmed = key.trim();
    if trimmed.is_empty() || trimmed.len() > 128 {
        return Err("Invalid secret key".into());
    }
    Ok(trimmed)
}

pub(crate) fn set_secret_in_dir(dir: &Path, key: &str, value: &str) -> Result<(), String> {
    let k = validate_secret_key(key)?;
    let _guard = vault_lock()
        .lock()
        .map_err(|_| "Secure vault lock poisoned".to_string())?;
    let mut map = load_map_unlocked(dir)?;
    if value.is_empty() {
        map.remove(k);
    } else {
        map.insert(k.to_string(), value.to_string());
    }
    save_map_unlocked(dir, &map)
}

pub(crate) fn get_secret_in_dir(dir: &Path, key: &str) -> Result<Option<String>, String> {
    let k = validate_secret_key(key)?;
    let _guard = vault_lock()
        .lock()
        .map_err(|_| "Secure vault lock poisoned".to_string())?;
    let map = load_map_unlocked(dir)?;
    Ok(map.get(k).cloned())
}

pub(crate) fn delete_secret_in_dir(dir: &Path, key: &str) -> Result<(), String> {
    let k = validate_secret_key(key)?;
    let _guard = vault_lock()
        .lock()
        .map_err(|_| "Secure vault lock poisoned".to_string())?;
    let mut map = load_map_unlocked(dir)?;
    if map.remove(k).is_some() {
        save_map_unlocked(dir, &map)?;
    }
    Ok(())
}

pub(crate) fn secrets_status_in_dir(
    dir: &Path,
    keys: &[String],
) -> Result<HashMap<String, bool>, String> {
    let _guard = vault_lock()
        .lock()
        .map_err(|_| "Secure vault lock poisoned".to_string())?;
    let map = load_map_unlocked(dir)?;
    let mut out = HashMap::with_capacity(keys.len());
    for key in keys {
        let present = map
            .get(key.trim())
            .map(|v| !v.trim().is_empty())
            .unwrap_or(false);
        out.insert(key.clone(), present);
    }
    Ok(out)
}

pub(crate) fn app_vault_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app.path().app_config_dir().map_err(|e| e.to_string())
}

fn check_webview_key(key: &str, deleting: bool) -> Result<(), String> {
    let key = validate_secret_key(key)?;
    if key == crate::crypto::DRIVE_ENCRYPTION_SECRET_KEY
        || key == crate::oauth::GOOGLE_OAUTH_SECRET_KEY
        || (!deleting && key == crate::oauth::GMAIL_OAUTH_SECRET_KEY)
    {
        return Err("Reserved vault entry".into());
    }
    Ok(())
}

#[tauri::command]
pub fn secret_set(app: AppHandle, key: String, value: String) -> Result<(), String> {
    check_webview_key(&key, false)?;
    let dir = app_vault_dir(&app)?;
    set_secret_in_dir(&dir, &key, &value)
}

#[tauri::command]
pub fn secret_get(app: AppHandle, key: String) -> Result<Option<String>, String> {
    check_webview_key(&key, false)?;
    let dir = app_vault_dir(&app)?;
    get_secret_in_dir(&dir, &key)
}

#[tauri::command]
pub fn secret_delete(app: AppHandle, key: String) -> Result<(), String> {
    check_webview_key(&key, true)?;
    let dir = app_vault_dir(&app)?;
    delete_secret_in_dir(&dir, &key)
}

#[tauri::command]
pub fn secrets_status(app: AppHandle, keys: Vec<String>) -> Result<HashMap<String, bool>, String> {
    let dir = app_vault_dir(&app)?;
    secrets_status_in_dir(&dir, &keys)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn webview_cannot_read_or_replace_native_secrets() {
        for key in [
            crate::crypto::DRIVE_ENCRYPTION_SECRET_KEY,
            crate::oauth::GOOGLE_OAUTH_SECRET_KEY,
            crate::oauth::GMAIL_OAUTH_SECRET_KEY,
        ] {
            assert!(check_webview_key(key, false).is_err());
        }
        assert!(check_webview_key(crate::oauth::GMAIL_OAUTH_SECRET_KEY, true).is_ok());
        assert!(check_webview_key("probe", false).is_ok());
    }

    #[test]
    fn dpapi_vault_encrypts_at_rest_and_supports_crud() {
        let dir = std::env::temp_dir().join(format!(
            "tauri_os_vault_test_{}_{}",
            std::process::id(),
            rand::random::<u32>()
        ));
        let _ = std::fs::remove_dir_all(&dir);

        let token = "secret-token-value-12345";
        set_secret_in_dir(&dir, "messenger:telegram:session", token).unwrap();
        set_secret_in_dir(
            &dir,
            "messenger:gmail:oauth",
            "{\"access_token\":\"ya29.test\"}",
        )
        .unwrap();

        let vault_bytes = std::fs::read(vault_file_path(&dir)).unwrap();
        assert!(!vault_bytes.is_empty());
        assert!(
            !vault_bytes
                .windows(token.len())
                .any(|w| w == token.as_bytes()),
            "vault file on disk must not contain plaintext secrets"
        );

        assert_eq!(
            get_secret_in_dir(&dir, "messenger:telegram:session")
                .unwrap()
                .as_deref(),
            Some(token)
        );
        let status = secrets_status_in_dir(
            &dir,
            &[
                "messenger:telegram:session".to_string(),
                "messenger:gmail:oauth".to_string(),
                "messenger:signal:session".to_string(),
            ],
        )
        .unwrap();
        assert_eq!(status.get("messenger:telegram:session"), Some(&true));
        assert_eq!(status.get("messenger:gmail:oauth"), Some(&true));
        assert_eq!(status.get("messenger:signal:session"), Some(&false));

        delete_secret_in_dir(&dir, "messenger:telegram:session").unwrap();
        assert_eq!(
            get_secret_in_dir(&dir, "messenger:telegram:session").unwrap(),
            None
        );

        let _ = std::fs::remove_dir_all(&dir);
    }
}
