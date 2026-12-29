//! Approved-OID refspec pinning for Git push operations.

use custos_contracts::DomainError;
use std::path::Path;

pub(super) async fn resolve_push_refspec(
    path: &Path,
    expected_oid: Option<&str>,
) -> Result<String, DomainError> {
    let Some(oid) = expected_oid.map(str::trim).filter(|s| !s.is_empty()) else {
        return Ok("HEAD".to_string());
    };
    if oid.len() < 7 || !oid.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err(DomainError::Validation(
            "Invalid expected_oid format".into(),
        ));
    }
    let head = super::github_hub::text_pub(path, &["rev-parse", "HEAD"]).await?;
    let head = head.trim();
    if oid.len() > head.len() || !head.starts_with(oid) {
        return Err(DomainError::Conflict(
            "HEAD moved since approved_oid; re-review before pushing".into(),
        ));
    }
    let branch = super::github_hub::text_pub(path, &["symbolic-ref", "--short", "HEAD"]).await?;
    Ok(format!("{head}:refs/heads/{}", branch.trim()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::filesystem::workspace::shadow_git::LocalShadowGitAdapter;

    fn temp_repo(label: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "custos-github-refs-{label}-{}",
            uuid::Uuid::new_v4()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        LocalShadowGitAdapter::init_test_repo(&dir).unwrap();
        std::fs::write(dir.join("a.txt"), "hello\n").unwrap();
        for args in [
            vec!["checkout", "-b", "feature/ship"],
            vec!["add", "-A"],
            vec!["commit", "-m", "init"],
        ] {
            std::process::Command::new("git")
                .current_dir(&dir)
                .args(args)
                .output()
                .unwrap();
        }
        dir
    }

    #[tokio::test]
    async fn resolve_push_refspec_pins_matching_oid_and_rejects_mismatch_or_bad_hex() {
        let dir = temp_repo("pin");
        let head = super::super::github_hub::text_pub(&dir, &["rev-parse", "HEAD"])
            .await
            .unwrap()
            .trim()
            .to_string();

        assert_eq!(resolve_push_refspec(&dir, None).await.unwrap(), "HEAD");
        assert_eq!(
            resolve_push_refspec(&dir, Some(&head[..7])).await.unwrap(),
            format!("{head}:refs/heads/feature/ship")
        );
        assert!(resolve_push_refspec(&dir, Some("abc")).await.is_err());
        assert!(resolve_push_refspec(&dir, Some("zzzzzzz")).await.is_err());
        assert!(resolve_push_refspec(&dir, Some(&format!("{head}0")))
            .await
            .is_err());
        assert!(resolve_push_refspec(&dir, Some("deadbeef")).await.is_err());

        let _ = std::fs::remove_dir_all(dir);
    }
}
