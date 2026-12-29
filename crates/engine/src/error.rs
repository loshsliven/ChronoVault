use serde::{Deserialize, Serialize};
use thiserror::Error;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum ErrorCode {
    IoConflict,
    ReadOnlyVault,
    MissingFile,
    InvalidRule,
    DbBusy,
}

#[derive(Debug, Clone, Serialize, Deserialize, Error)]
#[serde(rename_all = "camelCase")]
#[error("{code:?}: {message}")]
pub struct IpcError {
    pub code: ErrorCode,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rel_path: Option<String>,
    pub recoverable: bool,
}

impl IpcError {
    pub fn new(
        code: ErrorCode,
        message: impl Into<String>,
        rel_path: Option<String>,
        recoverable: bool,
    ) -> Self {
        Self {
            code,
            message: message.into(),
            rel_path,
            recoverable,
        }
    }

    pub fn io_conflict(message: impl Into<String>, rel_path: Option<String>) -> Self {
        Self::new(ErrorCode::IoConflict, message, rel_path, true)
    }

    pub fn read_only(message: impl Into<String>) -> Self {
        Self::new(ErrorCode::ReadOnlyVault, message, None, true)
    }

    pub fn missing_file(message: impl Into<String>, rel_path: Option<String>) -> Self {
        Self::new(ErrorCode::MissingFile, message, rel_path, true)
    }

    pub fn invalid_rule(message: impl Into<String>) -> Self {
        Self::new(ErrorCode::InvalidRule, message, None, true)
    }

    pub fn db_busy(message: impl Into<String>) -> Self {
        Self::new(ErrorCode::DbBusy, message, None, true)
    }
}

impl From<rusqlite::Error> for IpcError {
    fn from(err: rusqlite::Error) -> Self {
        let msg = err.to_string();
        if msg.to_lowercase().contains("readonly") || msg.to_lowercase().contains("read-only") {
            Self::read_only(msg)
        } else {
            Self::db_busy(msg)
        }
    }
}

impl From<std::io::Error> for IpcError {
    fn from(err: std::io::Error) -> Self {
        if err.kind() == std::io::ErrorKind::NotFound {
            Self::missing_file(err.to_string(), None)
        } else if err.kind() == std::io::ErrorKind::PermissionDenied {
            Self::read_only(err.to_string())
        } else {
            Self::io_conflict(err.to_string(), None)
        }
    }
}

impl From<serde_json::Error> for IpcError {
    fn from(err: serde_json::Error) -> Self {
        Self::invalid_rule(format!("JSON error: {err}"))
    }
}

pub type EngineResult<T> = Result<T, IpcError>;
