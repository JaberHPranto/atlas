//! One error type for every command. It serialises as `{ kind, message }` so the
//! frontend can branch on `kind` and show `message`.

use serde::Serialize;

#[derive(Debug, thiserror::Error, Serialize, specta::Type)]
#[serde(tag = "kind", content = "message", rename_all = "camelCase")]
pub enum AppError {
    #[error("not found: {0}")]
    NotFound(String),
    #[error("invalid path: {0}")]
    InvalidPath(String),
    #[error("already exists: {0}")]
    AlreadyExists(String),
    #[error("invalid note: {0}")]
    InvalidNote(String),
    #[error("file error: {0}")]
    Io(String),
    #[error("index error: {0}")]
    Index(String),
    #[error("vault is not open")]
    VaultClosed,
    /// The AI provider couldn't answer (not installed, key refused, offline…).
    #[error("{0}")]
    Ai(String),
}

impl From<std::io::Error> for AppError {
    fn from(err: std::io::Error) -> Self {
        if err.kind() == std::io::ErrorKind::NotFound {
            Self::NotFound(err.to_string())
        } else {
            Self::Io(err.to_string())
        }
    }
}

impl From<rusqlite::Error> for AppError {
    fn from(err: rusqlite::Error) -> Self {
        Self::Index(err.to_string())
    }
}

pub type Result<T> = std::result::Result<T, AppError>;
