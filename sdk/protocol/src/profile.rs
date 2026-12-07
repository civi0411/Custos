//! Profile path resolution and daemon lifecycle state shared by daemon and clients.

use std::path::{Path, PathBuf};

/// Client-visible daemon connectivity and attach lifecycle state (Phase D3 / F07).
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DaemonLifecycleState {
    Connecting,
    Ready,
    Incompatible,
    Degraded,
    Recovering,
}

/// Resolves standard directory and file paths for a given Custos profile.
#[derive(Debug, Clone)]
pub struct ProfileResolver {
    profile_id: String,
    profile_dir: PathBuf,
}

fn sanitize_profile_id(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty()
        || trimmed == "."
        || trimmed.contains("..")
        || !trimmed
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'))
    {
        "default".to_string()
    } else {
        trimmed.to_string()
    }
}

fn resolve_custos_home(
    env_home: Option<&str>,
    user_home: Option<PathBuf>,
    temp_dir: PathBuf,
) -> PathBuf {
    if let Some(custom_home) = env_home.filter(|s| !s.trim().is_empty()) {
        return PathBuf::from(custom_home);
    }
    if let Some(home) = user_home {
        return home.join(".custos");
    }
    temp_dir.join("custos")
}

/// Resolve the canonical Custos runtime home directory (`$CUSTOS_HOME`, `~/.custos`, or `<temp>/custos`).
pub fn custos_home_dir() -> PathBuf {
    resolve_custos_home(
        std::env::var("CUSTOS_HOME").ok().as_deref(),
        dirs::home_dir(),
        std::env::temp_dir(),
    )
}

impl ProfileResolver {
    /// Resolve profile configuration based on environment variables or defaults.
    pub fn from_env() -> Self {
        let raw_id = std::env::var("CUSTOS_PROFILE").unwrap_or_else(|_| "default".to_string());
        let profile_id = sanitize_profile_id(&raw_id);

        let profile_dir = if let Ok(custom_dir) = std::env::var("CUSTOS_PROFILE_DIR") {
            PathBuf::from(custom_dir)
        } else {
            custos_home_dir().join("profiles").join(&profile_id)
        };

        Self::with_dir(profile_id, profile_dir)
    }

    /// Resolve paths for a specific profile ID using standard home root.
    pub fn for_profile(profile_id: impl Into<String>) -> Self {
        let profile_id = sanitize_profile_id(&profile_id.into());
        let profile_dir = custos_home_dir().join("profiles").join(&profile_id);
        Self::with_dir(profile_id, profile_dir)
    }

    /// Construct with an explicit directory (pure; does not perform filesystem writes).
    pub fn with_dir(profile_id: impl Into<String>, profile_dir: PathBuf) -> Self {
        Self {
            profile_id: sanitize_profile_id(&profile_id.into()),
            profile_dir,
        }
    }

    /// Ensure the profile directory exists before creating lock/port/database artifacts.
    pub fn ensure_dir(&self) -> std::io::Result<()> {
        std::fs::create_dir_all(&self.profile_dir)
    }

    pub fn profile_id(&self) -> &str {
        &self.profile_id
    }

    pub fn profile_dir(&self) -> &Path {
        &self.profile_dir
    }

    pub fn database_path(&self) -> PathBuf {
        if let Ok(path) = std::env::var("CUSTOS_DATABASE") {
            return PathBuf::from(path);
        }
        if let Ok(path) = std::env::var("CUSTOS_DB_PATH") {
            return PathBuf::from(path);
        }
        self.profile_dir.join("custos.db")
    }

    pub fn lock_path(&self) -> PathBuf {
        self.profile_dir.join("daemon.lock")
    }

    pub fn port_path(&self) -> PathBuf {
        self.profile_dir.join("daemon.port")
    }

    pub fn http_port_path(&self) -> PathBuf {
        self.profile_dir.join("daemon.http_port")
    }

    pub fn read_port(&self) -> Option<u16> {
        let path = self.port_path();
        if !path.exists() {
            return None;
        }
        let content = std::fs::read_to_string(path).ok()?;
        content.trim().parse::<u16>().ok()
    }

    pub fn read_http_port(&self) -> Option<u16> {
        let path = self.http_port_path();
        if !path.exists() {
            return None;
        }
        let content = std::fs::read_to_string(path).ok()?;
        content.trim().parse::<u16>().ok()
    }

    pub fn write_port(&self, port: u16) -> std::io::Result<()> {
        self.ensure_dir()?;
        std::fs::write(self.port_path(), port.to_string())
    }

    pub fn write_http_port(&self, port: u16) -> std::io::Result<()> {
        self.ensure_dir()?;
        std::fs::write(self.http_port_path(), port.to_string())
    }

    pub fn remove_port(&self) -> std::io::Result<()> {
        let path = self.port_path();
        if path.exists() {
            let _ = std::fs::remove_file(path);
        }
        let http_path = self.http_port_path();
        if http_path.exists() {
            let _ = std::fs::remove_file(http_path);
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_profile_resolver_paths() {
        let temp_dir = tempfile::tempdir().unwrap();
        let profile_dir = temp_dir.path().join("test_profile");

        let resolver = ProfileResolver::with_dir("test", profile_dir.clone());
        assert!(!profile_dir.exists(), "constructor must remain pure");
        assert_eq!(resolver.profile_id(), "test");
        assert_eq!(resolver.profile_dir(), profile_dir.as_path());
        assert_eq!(resolver.database_path(), profile_dir.join("custos.db"));
        assert_eq!(resolver.lock_path(), profile_dir.join("daemon.lock"));
        assert_eq!(resolver.port_path(), profile_dir.join("daemon.port"));

        resolver.write_port(4242).unwrap();
        assert!(profile_dir.exists());
        assert_eq!(resolver.read_port(), Some(4242));
        resolver.remove_port().unwrap();
        assert_eq!(resolver.read_port(), None);
    }

    #[test]
    fn test_profile_id_traversal_sanitized() {
        for bad in [
            "", ".", "..", "../etc", "a/b", "a\\b", "bad\0id", "..hidden",
        ] {
            let r = ProfileResolver::for_profile(bad);
            assert_eq!(r.profile_id(), "default", "failed to sanitize {bad:?}");
        }
        let valid = ProfileResolver::for_profile("work-profile_1.2");
        assert_eq!(valid.profile_id(), "work-profile_1.2");
    }

    #[test]
    fn test_resolve_custos_home_precedence_and_zero_cwd_pollution() {
        let tmp = PathBuf::from("/tmp/os_tmp");
        let home = PathBuf::from("/Users/alice");
        assert_eq!(
            resolve_custos_home(Some("/custom/custos"), Some(home.clone()), tmp.clone()),
            PathBuf::from("/custom/custos")
        );
        assert_eq!(
            resolve_custos_home(Some("   "), Some(home), tmp.clone()),
            PathBuf::from("/Users/alice/.custos")
        );
        assert_eq!(
            resolve_custos_home(None, None, tmp),
            PathBuf::from("/tmp/os_tmp/custos")
        );
    }
}
