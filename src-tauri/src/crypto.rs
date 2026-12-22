use aes_gcm::{
    aead::{Aead, KeyInit},
    Aes256Gcm, Nonce,
};
use base64::Engine;
use pbkdf2::pbkdf2_hmac;
use rand::RngCore;
use serde::{Deserialize, Serialize};
use sha2::Sha256;
use std::path::Path;
use tauri::AppHandle;

use crate::secure_store::{app_vault_dir, get_secret_in_dir, set_secret_in_dir};

pub const DRIVE_ENCRYPTION_SECRET_KEY: &str = "drive:encryption:key";
pub const ENC_WIRE_PREFIX: &str = "TAURIOS_ENC_V1:";
const PBKDF2_ITERATIONS: u32 = 100_000;
const SALT_LEN: usize = 16;
const NONCE_LEN: usize = 12;
const KEY_LEN: usize = 32;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DriveEncryptionStatus {
    pub enabled: bool,
    pub has_key_stored: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct StoredEncryptionConfig {
    enabled: bool,
    key_b64: String,
    salt_b64: String,
}

pub fn derive_key_from_passphrase(passphrase: &str, salt: &[u8]) -> [u8; KEY_LEN] {
    let mut key = [0u8; KEY_LEN];
    pbkdf2_hmac::<Sha256>(passphrase.as_bytes(), salt, PBKDF2_ITERATIONS, &mut key);
    key
}

pub fn is_encrypted_payload(data: &[u8]) -> bool {
    data.starts_with(ENC_WIRE_PREFIX.as_bytes())
}

pub fn encrypt_bytes_with_key(plaintext: &[u8], key: &[u8; KEY_LEN]) -> Result<Vec<u8>, String> {
    let cipher =
        Aes256Gcm::new_from_slice(key).map_err(|e| format!("AES-256-GCM init error: {}", e))?;

    let mut nonce_bytes = [0u8; NONCE_LEN];
    rand::thread_rng().fill_bytes(&mut nonce_bytes);
    let nonce = Nonce::from_slice(&nonce_bytes);

    let ciphertext = cipher
        .encrypt(nonce, plaintext)
        .map_err(|e| format!("Encryption failed: {}", e))?;

    let mut combined = Vec::with_capacity(NONCE_LEN + ciphertext.len());
    combined.extend_from_slice(&nonce_bytes);
    combined.extend_from_slice(&ciphertext);

    let encoded = base64::engine::general_purpose::STANDARD.encode(combined);
    let mut out = Vec::with_capacity(ENC_WIRE_PREFIX.len() + encoded.len());
    out.extend_from_slice(ENC_WIRE_PREFIX.as_bytes());
    out.extend_from_slice(encoded.as_bytes());
    Ok(out)
}

pub fn decrypt_bytes_with_key(payload: &[u8], key: &[u8; KEY_LEN]) -> Result<Vec<u8>, String> {
    let prefix = ENC_WIRE_PREFIX.as_bytes();
    if !payload.starts_with(prefix) {
        return Err("Invalid encrypted payload prefix".into());
    }
    let b64_slice = &payload[prefix.len()..];
    let b64_str = std::str::from_utf8(b64_slice)
        .map_err(|_| "Encrypted payload is not valid UTF-8 base64".to_string())?
        .trim();

    let combined = base64::engine::general_purpose::STANDARD
        .decode(b64_str)
        .map_err(|e| format!("Encrypted payload base64 decode failed: {}", e))?;

    if combined.len() <= NONCE_LEN {
        return Err("Encrypted payload is truncated".into());
    }

    let (nonce_bytes, ciphertext) = combined.split_at(NONCE_LEN);
    let cipher =
        Aes256Gcm::new_from_slice(key).map_err(|e| format!("AES-256-GCM init error: {}", e))?;
    let nonce = Nonce::from_slice(nonce_bytes);

    cipher
        .decrypt(nonce, ciphertext)
        .map_err(|_| "Decryption failed: wrong key or corrupted data".to_string())
}

fn load_stored_config_in_dir(dir: &Path) -> Result<Option<StoredEncryptionConfig>, String> {
    let raw = get_secret_in_dir(dir, DRIVE_ENCRYPTION_SECRET_KEY)?;
    match raw {
        Some(text) if !text.trim().is_empty() => {
            let cfg: StoredEncryptionConfig = serde_json::from_str(&text)
                .map_err(|e| format!("Corrupted encryption config: {}", e))?;
            Ok(Some(cfg))
        }
        _ => Ok(None),
    }
}

fn decode_key_from_config(cfg: &StoredEncryptionConfig) -> Result<[u8; KEY_LEN], String> {
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(&cfg.key_b64)
        .map_err(|e| format!("Invalid stored encryption key: {}", e))?;
    if bytes.len() != KEY_LEN {
        return Err("Stored encryption key has invalid length".into());
    }
    let mut key = [0u8; KEY_LEN];
    key.copy_from_slice(&bytes);
    Ok(key)
}

pub(crate) fn encryption_status_in_dir(dir: &Path) -> Result<DriveEncryptionStatus, String> {
    match load_stored_config_in_dir(dir)? {
        Some(cfg) => Ok(DriveEncryptionStatus {
            enabled: cfg.enabled,
            has_key_stored: !cfg.key_b64.is_empty(),
        }),
        None => Ok(DriveEncryptionStatus {
            enabled: false,
            has_key_stored: false,
        }),
    }
}

pub(crate) fn set_passphrase_in_dir(
    dir: &Path,
    passphrase: &str,
    enabled: bool,
) -> Result<DriveEncryptionStatus, String> {
    if passphrase.is_empty() {
        return Err("Encryption passphrase cannot be empty".into());
    }
    let mut salt = [0u8; SALT_LEN];
    rand::thread_rng().fill_bytes(&mut salt);
    let key = derive_key_from_passphrase(passphrase, &salt);

    let cfg = StoredEncryptionConfig {
        enabled,
        key_b64: base64::engine::general_purpose::STANDARD.encode(key),
        salt_b64: base64::engine::general_purpose::STANDARD.encode(salt),
    };
    let serialized = serde_json::to_string(&cfg)
        .map_err(|e| format!("Serialize encryption config error: {}", e))?;
    set_secret_in_dir(dir, DRIVE_ENCRYPTION_SECRET_KEY, &serialized)?;

    Ok(DriveEncryptionStatus {
        enabled,
        has_key_stored: true,
    })
}

pub(crate) fn disable_encryption_in_dir(dir: &Path) -> Result<DriveEncryptionStatus, String> {
    if let Some(mut cfg) = load_stored_config_in_dir(dir)? {
        cfg.enabled = false;
        let serialized = serde_json::to_string(&cfg)
            .map_err(|e| format!("Serialize encryption config error: {}", e))?;
        set_secret_in_dir(dir, DRIVE_ENCRYPTION_SECRET_KEY, &serialized)?;
        Ok(DriveEncryptionStatus {
            enabled: false,
            has_key_stored: !cfg.key_b64.is_empty(),
        })
    } else {
        Ok(DriveEncryptionStatus {
            enabled: false,
            has_key_stored: false,
        })
    }
}

pub(crate) fn encrypt_bytes_if_enabled_in_dir(
    dir: &Path,
    plaintext: &[u8],
    encrypt_override: Option<bool>,
) -> Result<(Vec<u8>, bool), String> {
    if encrypt_override == Some(false) {
        return Ok((plaintext.to_vec(), false));
    }

    let cfg = load_stored_config_in_dir(dir)?;
    let should_encrypt = match encrypt_override {
        Some(true) => true,
        Some(false) => false,
        None => cfg.as_ref().map(|c| c.enabled).unwrap_or(false),
    };

    if !should_encrypt {
        return Ok((plaintext.to_vec(), false));
    }

    let stored = cfg.ok_or_else(|| "Encryption passphrase is not configured".to_string())?;
    let key = decode_key_from_config(&stored)?;
    let encrypted = encrypt_bytes_with_key(plaintext, &key)?;
    Ok((encrypted, true))
}

pub(crate) fn decrypt_bytes_if_needed_in_dir(
    dir: &Path,
    data: &[u8],
    decrypt_override: Option<bool>,
) -> Result<Vec<u8>, String> {
    if decrypt_override == Some(false) {
        return Ok(data.to_vec());
    }
    if !is_encrypted_payload(data) {
        return Ok(data.to_vec());
    }
    let stored = load_stored_config_in_dir(dir)?.ok_or_else(|| {
        "Encrypted payload requires a configured decryption passphrase".to_string()
    })?;
    let key = decode_key_from_config(&stored)?;
    decrypt_bytes_with_key(data, &key)
}

pub fn encrypt_bytes_if_enabled(
    app: &AppHandle,
    plaintext: &[u8],
    encrypt_override: Option<bool>,
) -> Result<(Vec<u8>, bool), String> {
    let dir = app_vault_dir(app)?;
    encrypt_bytes_if_enabled_in_dir(&dir, plaintext, encrypt_override)
}

pub fn decrypt_bytes_if_needed(
    app: &AppHandle,
    data: &[u8],
    decrypt_override: Option<bool>,
) -> Result<Vec<u8>, String> {
    let dir = app_vault_dir(app)?;
    decrypt_bytes_if_needed_in_dir(&dir, data, decrypt_override)
}

#[tauri::command]
pub fn drive_encryption_status(app: AppHandle) -> Result<DriveEncryptionStatus, String> {
    let dir = app_vault_dir(&app)?;
    encryption_status_in_dir(&dir)
}

#[tauri::command]
pub fn drive_encryption_set_passphrase(
    app: AppHandle,
    passphrase: String,
    enabled: bool,
) -> Result<DriveEncryptionStatus, String> {
    let dir = app_vault_dir(&app)?;
    set_passphrase_in_dir(&dir, &passphrase, enabled)
}

#[tauri::command]
pub fn drive_encryption_disable(app: AppHandle) -> Result<DriveEncryptionStatus, String> {
    let dir = app_vault_dir(&app)?;
    disable_encryption_in_dir(&dir)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn aes_gcm_round_trip_and_wire_format() {
        let salt = [7u8; SALT_LEN];
        let key = derive_key_from_passphrase("correct-horse-battery-staple", &salt);
        let plaintext = b"{\"tasks\":[{\"id\":\"t1\",\"title\":\"Pay rent\"}]}";

        let encrypted = encrypt_bytes_with_key(plaintext, &key).unwrap();
        assert!(is_encrypted_payload(&encrypted));
        assert!(encrypted.starts_with(b"TAURIOS_ENC_V1:"));
        assert_ne!(encrypted.as_slice(), plaintext.as_slice());

        let decrypted = decrypt_bytes_with_key(&encrypted, &key).unwrap();
        assert_eq!(decrypted, plaintext);
    }

    #[test]
    fn aes_gcm_wrong_key_and_tampered_payload_fail() {
        let salt = [3u8; SALT_LEN];
        let key1 = derive_key_from_passphrase("passphrase-one", &salt);
        let key2 = derive_key_from_passphrase("passphrase-two", &salt);

        let encrypted = encrypt_bytes_with_key(b"sensitive-backup-bytes", &key1).unwrap();
        assert!(decrypt_bytes_with_key(&encrypted, &key2).is_err());

        let mut tampered = encrypted.clone();
        let last = tampered.len() - 1;
        tampered[last] = if tampered[last] == b'A' { b'B' } else { b'A' };
        assert!(decrypt_bytes_with_key(&tampered, &key1).is_err());
    }

    #[test]
    fn vault_encryption_lifecycle_and_helpers() {
        let dir = std::env::temp_dir().join(format!(
            "tauri_os_crypto_test_{}_{}",
            std::process::id(),
            rand::random::<u32>()
        ));
        let _ = std::fs::remove_dir_all(&dir);

        let initial = encryption_status_in_dir(&dir).unwrap();
        assert!(!initial.enabled);
        assert!(!initial.has_key_stored);

        assert!(set_passphrase_in_dir(&dir, "", true).is_err());

        let active = set_passphrase_in_dir(&dir, "my-secret-pass", true).unwrap();
        assert!(active.enabled);
        assert!(active.has_key_stored);

        let payload = b"hello drive sync";
        let (enc, was_encrypted) = encrypt_bytes_if_enabled_in_dir(&dir, payload, None).unwrap();
        assert!(was_encrypted);
        assert!(is_encrypted_payload(&enc));

        let dec = decrypt_bytes_if_needed_in_dir(&dir, &enc, None).unwrap();
        assert_eq!(dec, payload);

        // Plaintext passes through untouched when not encrypted
        let passthrough = decrypt_bytes_if_needed_in_dir(&dir, payload, None).unwrap();
        assert_eq!(passthrough, payload);

        // Disable keeps stored key so old encrypted files still decrypt
        let disabled = disable_encryption_in_dir(&dir).unwrap();
        assert!(!disabled.enabled);
        assert!(disabled.has_key_stored);

        let (plain_out, was_encrypted_after_disable) =
            encrypt_bytes_if_enabled_in_dir(&dir, payload, None).unwrap();
        assert!(!was_encrypted_after_disable);
        assert_eq!(plain_out, payload);

        let dec_after_disable = decrypt_bytes_if_needed_in_dir(&dir, &enc, None).unwrap();
        assert_eq!(dec_after_disable, payload);

        let _ = std::fs::remove_dir_all(&dir);
    }
}
