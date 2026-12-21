//! Fail-closed normalized POSIX relative path (`SafeRelPath`).

use crate::DomainError;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
pub struct SafeRelPath(String);

impl SafeRelPath {
    pub fn try_new(raw: &str) -> Result<Self, DomainError> {
        if raw.is_empty() || raw.contains('\0') {
            return Err(DomainError::Validation(
                "Path is empty or contains NUL".into(),
            ));
        }
        if raw.starts_with('/') || raw.starts_with('\\') {
            return Err(DomainError::Validation(format!(
                "Absolute path rejected: '{raw}'"
            )));
        }
        let normalized = raw.replace('\\', "/");
        if normalized.len() >= 2 && normalized.as_bytes()[1] == b':' {
            return Err(DomainError::Validation(format!(
                "Windows drive prefix rejected: '{raw}'"
            )));
        }
        let mut clean_parts = Vec::new();
        for part in normalized.split('/') {
            if part.is_empty() || part == "." {
                continue;
            }
            if part == ".." {
                return Err(DomainError::Validation(format!(
                    "Parent traversal '..' rejected: '{raw}'"
                )));
            }
            clean_parts.push(part);
        }
        if clean_parts.is_empty() {
            return Err(DomainError::Validation("Path resolves to empty".into()));
        }
        Ok(Self(clean_parts.join("/")))
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}
