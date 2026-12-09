//! App settings, stored as JSON in the OS config folder
//! (e.g. `~/.config/dev.atlas.app/settings.json`). Missing or unreadable
//! settings fall back to defaults; Atlas never refuses to start over them.

use std::fs;
use std::path::PathBuf;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

use crate::error::Result;

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    /// Absolute path of the vault folder; `None` means the default location.
    pub vault_path: Option<String>,
}

fn file(app: &AppHandle) -> Option<PathBuf> {
    app.path()
        .app_config_dir()
        .ok()
        .map(|dir| dir.join("settings.json"))
}

pub fn load(app: &AppHandle) -> Settings {
    file(app)
        .and_then(|path| fs::read_to_string(path).ok())
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_default()
}

pub fn save(app: &AppHandle, settings: &Settings) -> Result<()> {
    let Some(path) = file(app) else {
        return Ok(());
    };
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir)?;
    }
    let text = serde_json::to_string_pretty(settings)
        .map_err(|err| crate::error::AppError::Io(err.to_string()))?;
    fs::write(path, text)?;
    Ok(())
}

/// Checks a folder the user picked for a vault: absolute, not a drive or
/// filesystem root, and a folder if it already exists.
pub fn checked_vault_dir(path: &str) -> Result<PathBuf> {
    use crate::error::AppError;
    let dir = PathBuf::from(path.trim());
    if !dir.is_absolute() {
        return Err(AppError::InvalidPath(format!(
            "{path} is not an absolute path"
        )));
    }
    if dir.parent().is_none() {
        return Err(AppError::InvalidPath(
            "pick a folder, not a whole drive".into(),
        ));
    }
    if dir.exists() && !dir.is_dir() {
        return Err(AppError::InvalidPath(format!("{path} is a file")));
    }
    Ok(dir)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn vault_dirs_must_be_absolute_folders_below_root() {
        let tmp = tempfile::tempdir().unwrap();
        assert!(checked_vault_dir(&tmp.path().join("Atlas").to_string_lossy()).is_ok());
        assert!(checked_vault_dir("relative/path").is_err());
        let root = if cfg!(windows) { "C:\\" } else { "/" };
        assert!(checked_vault_dir(root).is_err());
        let file = tmp.path().join("note.md");
        fs::write(&file, "x").unwrap();
        assert!(checked_vault_dir(&file.to_string_lossy()).is_err());
    }

    #[test]
    fn settings_round_trip_and_tolerate_unknown_fields() {
        let parsed: Settings = serde_json::from_str(r#"{"vaultPath":"/v","future":1}"#).unwrap();
        assert_eq!(parsed.vault_path.as_deref(), Some("/v"));
        let empty: Settings = serde_json::from_str("{}").unwrap();
        assert_eq!(empty, Settings::default());
    }
}
