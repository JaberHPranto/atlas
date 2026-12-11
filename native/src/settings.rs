//! App settings, stored as JSON in the OS config folder
//! (e.g. `~/.config/dev.pranto.atlas/settings.json`). Missing or unreadable
//! settings fall back to defaults; Atlas never refuses to start over them.

use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::error::Result;

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    /// Absolute path of the vault folder; `None` means the default location.
    pub vault_path: Option<String>,
    /// Which AI provider and model answer AI requests.
    pub ai: crate::ai::AiSettings,
    /// The GitHub repository the vault syncs with.
    pub sync: crate::sync::SyncSettings,
}

/// Reads `settings.json` from `config_dir`; anything missing or broken gives defaults.
pub fn load(config_dir: &Path) -> Settings {
    fs::read_to_string(config_dir.join("settings.json"))
        .ok()
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_default()
}

pub fn save(config_dir: &Path, settings: &Settings) -> Result<()> {
    fs::create_dir_all(config_dir)?;
    let path = config_dir.join("settings.json");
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
