//! Path rules for the vault. Every path that crosses the IPC boundary is a
//! vault-relative string with `/` separators; nothing outside the vault root
//! can ever be addressed.

use std::path::{Component, Path, PathBuf};

use crate::error::{AppError, Result};

/// Folders that belong to Atlas itself and never show up as user folders.
pub const RESERVED_DIRS: [&str; 3] = ["_attachments", "_clips", ".atlas"];

/// Resolves a vault-relative path to an absolute one, rejecting anything that
/// could escape the root (`..`, absolute paths, drive prefixes).
pub fn resolve(root: &Path, relative: &str) -> Result<PathBuf> {
    let rel = Path::new(relative);
    if relative.is_empty() {
        return Ok(root.to_path_buf());
    }
    for component in rel.components() {
        match component {
            Component::Normal(_) => {}
            _ => return Err(AppError::InvalidPath(relative.to_owned())),
        }
    }
    Ok(root.join(rel))
}

/// Same as [`resolve`], but the path must point at a Markdown note.
pub fn resolve_note(root: &Path, relative: &str) -> Result<PathBuf> {
    if !relative.ends_with(".md") {
        return Err(AppError::InvalidPath(relative.to_owned()));
    }
    resolve(root, relative)
}

/// Converts an absolute path inside the vault back to its relative form.
pub fn to_relative(root: &Path, absolute: &Path) -> Option<String> {
    let rel = absolute.strip_prefix(root).ok()?;
    let parts: Vec<String> = rel
        .components()
        .map(|c| c.as_os_str().to_string_lossy().into_owned())
        .collect();
    Some(parts.join("/"))
}

/// Turns a title into a safe file stem: replaces characters that are unsafe in
/// file names on any OS with spaces, collapses whitespace, caps the length and
/// falls back to "Untitled". Letters of any script (and their marks) are kept.
pub fn file_stem_for(title: &str) -> String {
    const UNSAFE: [char; 10] = ['/', '\\', ':', '*', '?', '"', '<', '>', '|', '#'];
    let cleaned: String = title
        .chars()
        .map(|c| {
            if UNSAFE.contains(&c) || c.is_control() {
                ' '
            } else {
                c
            }
        })
        .collect();
    let collapsed = cleaned
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .trim_matches('.')
        .to_owned();
    let trimmed: String = collapsed.chars().take(80).collect();
    if trimmed.is_empty() {
        "Untitled".to_owned()
    } else if is_windows_reserved(&trimmed) {
        // Windows refuses files named like devices ("CON", "nul.md"), on any drive.
        format!("{trimmed} note")
    } else {
        trimmed
    }
}

/// Device names Windows reserves regardless of extension.
fn is_windows_reserved(stem: &str) -> bool {
    const RESERVED: [&str; 22] = [
        "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8",
        "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
    ];
    RESERVED.contains(&stem.to_uppercase().as_str())
}

/// True for hidden files and Atlas's own folders, which the tree and index skip.
pub fn is_ignored(name: &str) -> bool {
    name.starts_with('.') || RESERVED_DIRS.contains(&name)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_escaping_paths() {
        let root = Path::new("/vault");
        assert!(resolve(root, "../etc/passwd").is_err());
        assert!(resolve(root, "/etc/passwd").is_err());
        assert!(resolve(root, "a/../../b").is_err());
        assert_eq!(
            resolve(root, "System Design/URL.md").unwrap(),
            PathBuf::from("/vault/System Design/URL.md")
        );
    }

    #[test]
    fn notes_must_be_markdown() {
        assert!(resolve_note(Path::new("/vault"), "a.txt").is_err());
        assert!(resolve_note(Path::new("/vault"), "a.md").is_ok());
    }

    #[test]
    fn file_stems_are_safe() {
        assert_eq!(
            file_stem_for("URL shortener: part 2/3"),
            "URL shortener part 2 3"
        );
        assert_eq!(file_stem_for("   "), "Untitled");
        assert_eq!(file_stem_for("con"), "con note");
        assert_eq!(file_stem_for("Console"), "Console");
        assert_eq!(file_stem_for("ক্যাশিং"), "ক্যাশিং");
    }
}
