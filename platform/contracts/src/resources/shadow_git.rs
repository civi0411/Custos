//! Zero-I/O Dual-Track Shadow Git & Projection port contracts.

use crate::DomainError;
use serde::{Deserialize, Serialize};
use std::path::Path;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ShadowMergeOutcome {
    pub clean: bool,
    pub tree_oid: Option<String>,
    pub conflict_files: Vec<String>,
    pub detail: String,
}

pub trait ShadowGitPort: Send + Sync {
    fn rev_parse(&self, repo_dir: &Path, rev: &str) -> Result<String, DomainError>;
    fn diff_head(&self, repo_dir: &Path) -> Result<String, DomainError>;
    fn diff_names_head(&self, repo_dir: &Path) -> Result<Vec<String>, DomainError>;
    fn show_file_at(&self, repo_dir: &Path, rev_and_path: &str) -> Result<String, DomainError>;
    fn worktree_add_detach(
        &self,
        repo_dir: &Path,
        worktree_path: &Path,
        rev: &str,
    ) -> Result<(), DomainError>;
    fn worktree_remove_force(
        &self,
        repo_dir: &Path,
        worktree_path: &Path,
    ) -> Result<(), DomainError>;
    fn apply_patch_check_3way(&self, repo_dir: &Path, patch: &str) -> Result<(), DomainError>;
    fn apply_patch_3way(&self, repo_dir: &Path, patch: &str) -> Result<(), DomainError>;
    fn apply_patch_file(
        &self,
        repo_dir: &Path,
        patch_path: &Path,
        check_only: bool,
        three_way: bool,
    ) -> Result<(), DomainError>;

    /// Commits the current working tree into an isolated shadow ref (`refs/custos/...`)
    /// using a private `GIT_INDEX_FILE` without touching `.git/index` or `HEAD`.
    fn commit_shadow_snapshot(
        &self,
        repo_dir: &Path,
        shadow_ref: &str,
        parent_oids: &[String],
        message: &str,
    ) -> Result<String, DomainError>;

    /// Evaluates a 3-way merge in Git's object database (`git merge-tree --write-tree`)
    /// without mutating the working tree.
    fn merge_tree_3way(
        &self,
        repo_dir: &Path,
        base_oid: &str,
        ours_oid: &str,
        theirs_oid: &str,
    ) -> Result<ShadowMergeOutcome, DomainError>;

    /// Attaches a structured note (e.g. `refs/notes/custos`) to a commit OID.
    fn write_note(
        &self,
        repo_dir: &Path,
        notes_ref: &str,
        target_oid: &str,
        note_body: &str,
    ) -> Result<(), DomainError>;

    /// Creates a clean commit on the active branch with RFC-822 trailers.
    fn create_clean_commit(
        &self,
        repo_dir: &Path,
        message_with_trailers: &str,
    ) -> Result<String, DomainError>;

    /// Creates a clean commit only when the branch head still matches the reviewed OID.
    fn create_clean_commit_expected(
        &self,
        repo_dir: &Path,
        expected_head_oid: &str,
        message_with_trailers: &str,
    ) -> Result<String, DomainError> {
        let current_head = self.rev_parse(repo_dir, "HEAD")?;
        if current_head != expected_head_oid {
            return Err(DomainError::Conflict(format!(
                "Git HEAD changed from reviewed {expected_head_oid} to {current_head}; review again before Ship"
            )));
        }
        let commit_oid = self.create_clean_commit(repo_dir, message_with_trailers)?;
        let parent_oid = self.rev_parse(repo_dir, &format!("{commit_oid}^"))?;
        if parent_oid != expected_head_oid {
            return Err(DomainError::Conflict(format!(
                "Commit {commit_oid} was created against {parent_oid}, not reviewed {expected_head_oid}; reconcile and review again"
            )));
        }
        Ok(commit_oid)
    }

    /// Returns the immutable tree object for the current projected working tree without
    /// changing the user's real Git index. Implementations that cannot snapshot a tree
    /// must fail closed instead of inventing a tree identity.
    fn worktree_tree_oid(&self, _repo_dir: &Path) -> Result<String, DomainError> {
        Err(DomainError::Validation(
            "Git adapter does not support reviewed tree snapshots".into(),
        ))
    }

    /// Publishes the exact reviewed tree as a one-parent commit, only if HEAD and the
    /// projected worktree tree still match the user's reviewed values.
    fn create_clean_commit_expected_tree(
        &self,
        _repo_dir: &Path,
        _expected_head_oid: &str,
        _expected_tree_oid: &str,
        _message_with_trailers: &str,
    ) -> Result<String, DomainError> {
        Err(DomainError::Validation(
            "Git adapter does not support tree-pinned Ship".into(),
        ))
    }

    /// Publishes the reviewed tree and creates a durable intent ref in the same Git ref
    /// transaction. The intent ref keeps the commit reachable if the branch later moves
    /// before Custos can persist its receipt.
    fn create_clean_commit_expected_tree_pinned(
        &self,
        _repo_dir: &Path,
        _expected_head_oid: &str,
        _expected_tree_oid: &str,
        _message_with_trailers: &str,
        _intent_id: &str,
    ) -> Result<String, DomainError> {
        Err(DomainError::Validation(
            "Git adapter does not support atomic tree-pinned Ship intent refs".into(),
        ))
    }

    /// Finds a previously created single-parent ship commit after a crash between
    /// Git ref update and durable receipt recording.
    fn find_clean_commit_by_intent(
        &self,
        _repo_dir: &Path,
        _expected_parent_oid: &str,
        _intent_id: &str,
    ) -> Result<Option<String>, DomainError> {
        Ok(None)
    }
}
