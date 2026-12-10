//! Secrets (the OpenRouter key) live in the OS keychain: the Secret Service
//! (GNOME Keyring, KWallet) on Linux, the Credential Manager on Windows.
//!
//! Some Linux desktops run no Secret Service. There the key goes to a file only
//! this user can read (`<data>/secrets/<name>`, mode 0600) instead of being
//! refused, and the UI says where it went. `ATLAS_SECRET_STORE=file` forces the
//! file store (tests, headless runs).
//!
//! Secrets never leave Rust: the UI only learns whether one is set.

use std::fs;
use std::path::{Path, PathBuf};

use serde::Serialize;

use crate::error::{AppError, Result};

const SERVICE: &str = "dev.pranto.atlas";

/// Where a secret is kept.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum SecretPlace {
    Keychain,
    File,
}

#[derive(Clone)]
pub struct Secrets {
    dir: PathBuf,
    use_keychain: bool,
}

impl Secrets {
    /// `dir` is where file-stored secrets go.
    pub fn new(dir: PathBuf) -> Self {
        // Tests never touch the real keychain.
        let use_keychain =
            !cfg!(test) && std::env::var("ATLAS_SECRET_STORE").as_deref() != Ok("file");
        Self { dir, use_keychain }
    }

    /// The secret and where it was found, if it is set.
    pub fn get(&self, name: &str) -> Result<Option<(String, SecretPlace)>> {
        if self.use_keychain {
            if let Some(value) = keychain_entry(name).and_then(|e| e.get_password().ok()) {
                return Ok(Some((value, SecretPlace::Keychain)));
            }
        }
        match fs::read_to_string(self.file(name)?) {
            Ok(value) if !value.trim().is_empty() => {
                Ok(Some((value.trim().to_string(), SecretPlace::File)))
            }
            Ok(_) => Ok(None),
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(None),
            Err(err) => Err(err.into()),
        }
    }

    /// Stores the secret: the keychain if it works, else the private file.
    pub fn set(&self, name: &str, value: &str) -> Result<SecretPlace> {
        let file = self.file(name)?;
        if self.use_keychain {
            if let Some(entry) = keychain_entry(name) {
                match entry.set_password(value) {
                    Ok(()) => {
                        // A key saved to the file earlier must not linger there.
                        remove_if_present(&file)?;
                        return Ok(SecretPlace::Keychain);
                    }
                    Err(err) => {
                        eprintln!("atlas: keychain unavailable ({err}); using a private file")
                    }
                }
            }
        }
        write_private(&file, value)?;
        Ok(SecretPlace::File)
    }

    /// Forgets the secret wherever it is.
    pub fn delete(&self, name: &str) -> Result<()> {
        if self.use_keychain {
            if let Some(entry) = keychain_entry(name) {
                match entry.delete_credential() {
                    Ok(()) | Err(keyring::Error::NoEntry) => {}
                    Err(err) => eprintln!("atlas: could not clear the keychain entry: {err}"),
                }
            }
        }
        remove_if_present(&self.file(name)?)
    }

    fn file(&self, name: &str) -> Result<PathBuf> {
        let plain = !name.is_empty()
            && name
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_');
        if !plain {
            return Err(AppError::InvalidPath(format!("secret name {name}")));
        }
        Ok(self.dir.join(name))
    }
}

fn keychain_entry(name: &str) -> Option<keyring::Entry> {
    keyring::Entry::new(SERVICE, name).ok()
}

fn remove_if_present(path: &Path) -> Result<()> {
    match fs::remove_file(path) {
        Err(err) if err.kind() != std::io::ErrorKind::NotFound => Err(err.into()),
        _ => Ok(()),
    }
}

/// Writes `value` to `path` so only this user can read it (0600 on Unix; on
/// Windows the file sits in the user's own AppData).
fn write_private(path: &Path, value: &str) -> Result<()> {
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir)?;
    }
    let tmp = path.with_extension("tmp");
    {
        use std::io::Write;
        let mut options = fs::OpenOptions::new();
        options.write(true).create(true).truncate(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        let mut file = options.open(&tmp)?;
        file.write_all(value.as_bytes())?;
        file.sync_all()?;
    }
    fs::rename(&tmp, path)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn file_secrets_round_trip_privately() {
        let tmp = tempfile::tempdir().unwrap();
        let secrets = Secrets::new(tmp.path().join("secrets"));
        assert_eq!(secrets.get("openrouter").unwrap(), None);
        assert_eq!(
            secrets.set("openrouter", "sk-or-1").unwrap(),
            SecretPlace::File
        );
        assert_eq!(
            secrets.get("openrouter").unwrap(),
            Some(("sk-or-1".to_string(), SecretPlace::File))
        );
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = fs::metadata(tmp.path().join("secrets/openrouter"))
                .unwrap()
                .permissions()
                .mode();
            assert_eq!(mode & 0o777, 0o600);
        }
        secrets.delete("openrouter").unwrap();
        secrets.delete("openrouter").unwrap();
        assert_eq!(secrets.get("openrouter").unwrap(), None);
    }

    #[test]
    fn secret_names_cannot_escape_the_folder() {
        let tmp = tempfile::tempdir().unwrap();
        let secrets = Secrets::new(tmp.path().to_path_buf());
        assert!(secrets.set("../x", "v").is_err());
        assert!(secrets.get("").is_err());
    }
}
