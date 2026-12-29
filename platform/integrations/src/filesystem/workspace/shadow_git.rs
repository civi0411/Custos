//! Local headless Git adapter implementing [`ShadowGitPort`].
//! Uses a private `GIT_INDEX_FILE` for shadow snapshots so `.git/index` and `HEAD` stay untouched.

use custos_contracts::{DomainError, ShadowGitPort, ShadowMergeOutcome};
use std::io::Write;
use std::path::Path;
use std::process::{Command, Output, Stdio};

#[derive(Debug, Clone, Default)]
pub struct LocalShadowGitAdapter;

impl LocalShadowGitAdapter {
    pub fn new() -> Self {
        Self
    }

    pub fn init_test_repo(dir: &Path) -> Result<(), DomainError> {
        for args in [
            vec!["init"],
            vec!["config", "user.email", "test@custos.local"],
            vec!["config", "user.name", "Custos Test"],
        ] {
            Self::run(dir, &args)?;
        }
        Ok(())
    }

    pub fn show_note(repo_dir: &Path, notes_ref: &str, oid: &str) -> Result<String, DomainError> {
        let ref_arg = format!("--ref={notes_ref}");
        Self::run(repo_dir, &["notes", &ref_arg, "show", oid])
    }

    pub fn list_refs_with_prefix(
        repo_dir: &Path,
        prefix: &str,
    ) -> Result<Vec<(String, String)>, DomainError> {
        let raw = Self::run(
            repo_dir,
            &["for-each-ref", "--format=%(refname) %(objectname)", prefix],
        )?;
        Ok(raw
            .lines()
            .filter_map(|l| {
                let mut parts = l.trim().splitn(2, ' ');
                let r = parts.next()?.trim();
                let oid = parts.next()?.trim();
                if r.is_empty() || oid.is_empty() {
                    None
                } else {
                    Some((r.to_string(), oid.to_string()))
                }
            })
            .collect())
    }

    pub fn list_notes(repo_dir: &Path, notes_ref: &str) -> Result<Vec<String>, DomainError> {
        let ref_arg = format!("--ref={notes_ref}");
        let raw = Self::run(repo_dir, &["notes", &ref_arg, "list"])?;
        Ok(raw
            .lines()
            .filter_map(|l| l.split_whitespace().nth(1).map(str::to_string))
            .collect())
    }

    fn git_cmd(cwd: &Path) -> Command {
        let mut cmd = Command::new("git");
        cmd.current_dir(cwd)
            .env("GIT_TERMINAL_PROMPT", "0")
            .env("GIT_SSH_COMMAND", "ssh -o BatchMode=yes");
        cmd
    }

    fn run(cwd: &Path, args: &[&str]) -> Result<String, DomainError> {
        let out = Self::git_cmd(cwd)
            .args(args)
            .output()
            .map_err(|e| DomainError::Validation(format!("Failed to invoke git: {e}")))?;
        Self::checked_stdout(out, args.first().copied().unwrap_or("git"))
    }

    fn run_stdin(cwd: &Path, args: &[&str], stdin_data: &str) -> Result<String, DomainError> {
        let mut child = Self::git_cmd(cwd)
            .args(args)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(|e| DomainError::Validation(format!("Failed to spawn git: {e}")))?;
        if let Some(mut stdin) = child.stdin.take() {
            stdin
                .write_all(stdin_data.as_bytes())
                .map_err(|e| DomainError::Validation(format!("Failed to write git stdin: {e}")))?;
        }
        let out = child
            .wait_with_output()
            .map_err(|e| DomainError::Validation(format!("Failed to wait for git: {e}")))?;
        Self::checked_stdout(out, args.first().copied().unwrap_or("git"))
    }

    fn checked_stdout(out: Output, op: &str) -> Result<String, DomainError> {
        if !out.status.success() {
            let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
            return Err(DomainError::Validation(format!("git {op} failed: {err}")));
        }
        Ok(String::from_utf8_lossy(&out.stdout).to_string())
    }

    fn create_reviewed_commit(
        &self,
        repo_dir: &Path,
        expected_head_oid: &str,
        expected_tree_oid: &str,
        message_with_trailers: &str,
        intent_id: Option<&str>,
    ) -> Result<String, DomainError> {
        if let Some(intent_id) = intent_id {
            if intent_id.is_empty()
                || intent_id.len() > 128
                || !intent_id
                    .bytes()
                    .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_'))
            {
                return Err(DomainError::Validation(
                    "Git Ship intent ID is not a valid ref component".into(),
                ));
            }
        }
        let current_head = self.rev_parse(repo_dir, "HEAD")?;
        if current_head != expected_head_oid {
            return Err(DomainError::Conflict(format!(
                "Git HEAD changed from reviewed {expected_head_oid} to {current_head}; review again before Ship"
            )));
        }
        let current_tree = self.worktree_tree_oid(repo_dir)?;
        if current_tree != expected_tree_oid {
            return Err(DomainError::Conflict(format!(
                "Git worktree changed from reviewed tree {expected_tree_oid} to {current_tree}; review again before Ship"
            )));
        }

        let signing = Self::git_cmd(repo_dir)
            .args(["config", "--bool", "--get", "commit.gpgsign"])
            .output()
            .map_err(|error| {
                DomainError::Validation(format!(
                    "Cannot inspect Git commit signing policy: {error}"
                ))
            })?;
        let sign_commit = if signing.status.success() {
            String::from_utf8_lossy(&signing.stdout).trim() == "true"
        } else if signing.status.code() == Some(1) {
            false
        } else {
            return Err(DomainError::Validation(format!(
                "Cannot inspect Git commit signing policy: {}",
                String::from_utf8_lossy(&signing.stderr).trim()
            )));
        };
        let mut commit_args = vec!["commit-tree"];
        if sign_commit {
            commit_args.push("-S");
        }
        commit_args.extend([expected_tree_oid, "-p", expected_head_oid, "-F", "-"]);
        let commit_oid = Self::run_stdin(repo_dir, &commit_args, message_with_trailers)?
            .trim()
            .to_string();

        if let Some(intent_id) = intent_id {
            let pin_ref = format!("refs/custos/ship-intents/{intent_id}");
            let transaction = format!(
                "start\nupdate HEAD {commit_oid} {expected_head_oid}\ncreate {pin_ref} {commit_oid}\nprepare\ncommit\n"
            );
            Self::run_stdin(repo_dir, &["update-ref", "--stdin"], &transaction)?;
        } else {
            Self::run(
                repo_dir,
                &["update-ref", "HEAD", &commit_oid, expected_head_oid],
            )?;
        }
        Ok(commit_oid)
    }
}

impl ShadowGitPort for LocalShadowGitAdapter {
    fn rev_parse(&self, repo_dir: &Path, rev: &str) -> Result<String, DomainError> {
        Ok(Self::run(repo_dir, &["rev-parse", rev])?.trim().to_string())
    }

    fn diff_head(&self, repo_dir: &Path) -> Result<String, DomainError> {
        Self::run(repo_dir, &["diff", "HEAD"])
    }

    fn diff_names_head(&self, repo_dir: &Path) -> Result<Vec<String>, DomainError> {
        let mut names = std::collections::BTreeSet::new();
        let tracked = Self::run(repo_dir, &["diff", "--name-only", "HEAD"])?;
        for line in tracked.lines().map(str::trim).filter(|l| !l.is_empty()) {
            names.insert(line.to_string());
        }
        // Include untracked non-ignored files so newly created agent files are never missed.
        let untracked = Self::run(repo_dir, &["ls-files", "--others", "--exclude-standard"])?;
        for line in untracked.lines().map(str::trim).filter(|l| !l.is_empty()) {
            names.insert(line.to_string());
        }
        Ok(names.into_iter().collect())
    }

    fn show_file_at(&self, repo_dir: &Path, rev_and_path: &str) -> Result<String, DomainError> {
        Self::run(repo_dir, &["show", rev_and_path])
    }

    fn worktree_add_detach(
        &self,
        repo_dir: &Path,
        worktree_path: &Path,
        rev: &str,
    ) -> Result<(), DomainError> {
        let p = worktree_path.to_string_lossy();
        Self::run(repo_dir, &["worktree", "add", "--detach", &p, rev])?;
        Ok(())
    }

    fn worktree_remove_force(
        &self,
        repo_dir: &Path,
        worktree_path: &Path,
    ) -> Result<(), DomainError> {
        let p = worktree_path.to_string_lossy();
        Self::run(repo_dir, &["worktree", "remove", "--force", &p])?;
        Ok(())
    }

    fn apply_patch_check_3way(&self, repo_dir: &Path, patch: &str) -> Result<(), DomainError> {
        Self::run_stdin(repo_dir, &["apply", "--check", "--3way", "-"], patch)?;
        Ok(())
    }

    fn apply_patch_3way(&self, repo_dir: &Path, patch: &str) -> Result<(), DomainError> {
        Self::run_stdin(repo_dir, &["apply", "--3way", "-"], patch)?;
        Ok(())
    }

    fn apply_patch_file(
        &self,
        repo_dir: &Path,
        patch_path: &Path,
        check_only: bool,
        three_way: bool,
    ) -> Result<(), DomainError> {
        let p = patch_path.to_string_lossy();
        let mut args = vec!["apply"];
        if check_only {
            args.push("--check");
        }
        if three_way {
            args.push("--3way");
        } else {
            args.push("--whitespace=nowarn");
        }
        args.push(&p);
        Self::run(repo_dir, &args)?;
        Ok(())
    }

    fn commit_shadow_snapshot(
        &self,
        repo_dir: &Path,
        shadow_ref: &str,
        parent_oids: &[String],
        message: &str,
    ) -> Result<String, DomainError> {
        let tmp_idx = repo_dir
            .join(".git")
            .join(format!("custos-shadow-idx-{}", uuid::Uuid::new_v4()));
        let idx_str = tmp_idx.to_string_lossy().to_string();

        let result = (|| {
            let add_out = Self::git_cmd(repo_dir)
                .env("GIT_INDEX_FILE", &idx_str)
                .args(["add", "-A"])
                .output()
                .map_err(|e| DomainError::Validation(format!("shadow git add failed: {e}")))?;
            Self::checked_stdout(add_out, "add")?;

            let tree_out = Self::git_cmd(repo_dir)
                .env("GIT_INDEX_FILE", &idx_str)
                .args(["write-tree"])
                .output()
                .map_err(|e| DomainError::Validation(format!("shadow write-tree failed: {e}")))?;
            let tree_oid = Self::checked_stdout(tree_out, "write-tree")?
                .trim()
                .to_string();

            let mut commit_args = vec!["commit-tree".to_string(), tree_oid];
            for p in parent_oids {
                if !p.trim().is_empty() {
                    commit_args.push("-p".to_string());
                    commit_args.push(p.trim().to_string());
                }
            }
            commit_args.push("-F".to_string());
            commit_args.push("-".to_string());

            let arg_refs: Vec<&str> = commit_args.iter().map(String::as_str).collect();
            let commit_oid = Self::run_stdin(repo_dir, &arg_refs, message)?
                .trim()
                .to_string();
            Self::run(repo_dir, &["update-ref", shadow_ref, &commit_oid])?;
            Ok(commit_oid)
        })();

        let _ = std::fs::remove_file(&tmp_idx);
        result
    }

    fn merge_tree_3way(
        &self,
        repo_dir: &Path,
        base_oid: &str,
        ours_oid: &str,
        theirs_oid: &str,
    ) -> Result<ShadowMergeOutcome, DomainError> {
        let merge_base_arg = format!("--merge-base={base_oid}");
        let out = Self::git_cmd(repo_dir)
            .args([
                "merge-tree",
                "--write-tree",
                &merge_base_arg,
                ours_oid,
                theirs_oid,
            ])
            .output()
            .map_err(|e| DomainError::Validation(format!("git merge-tree failed: {e}")))?;

        let stdout = String::from_utf8_lossy(&out.stdout).to_string();
        let stderr = String::from_utf8_lossy(&out.stderr).to_string();
        if out.status.success() {
            let tree_oid = stdout.lines().next().map(str::trim).map(str::to_string);
            return Ok(ShadowMergeOutcome {
                clean: true,
                tree_oid,
                conflict_files: Vec::new(),
                detail: String::new(),
            });
        }
        let conflict_files: Vec<String> = stdout
            .lines()
            .filter(|l| l.starts_with("CONFLICT"))
            .map(|l| l.trim().to_string())
            .collect();
        Ok(ShadowMergeOutcome {
            clean: false,
            tree_oid: None,
            conflict_files,
            detail: format!("{}\n{}", stdout.trim(), stderr.trim())
                .trim()
                .to_string(),
        })
    }

    fn write_note(
        &self,
        repo_dir: &Path,
        notes_ref: &str,
        target_oid: &str,
        note_body: &str,
    ) -> Result<(), DomainError> {
        let ref_arg = format!("--ref={notes_ref}");
        Self::run_stdin(
            repo_dir,
            &["notes", &ref_arg, "add", "-f", "-F", "-", target_oid],
            note_body,
        )?;
        Ok(())
    }

    fn create_clean_commit(
        &self,
        repo_dir: &Path,
        message_with_trailers: &str,
    ) -> Result<String, DomainError> {
        Self::run(repo_dir, &["add", "-A"])?;
        Self::run_stdin(repo_dir, &["commit", "-F", "-"], message_with_trailers)?;
        self.rev_parse(repo_dir, "HEAD")
    }

    fn worktree_tree_oid(&self, repo_dir: &Path) -> Result<String, DomainError> {
        let index_path =
            std::env::temp_dir().join(format!("custos-review-index-{}", uuid::Uuid::new_v4()));
        let index = index_path.to_string_lossy().into_owned();
        let result = (|| {
            let read_tree = Self::git_cmd(repo_dir)
                .env("GIT_INDEX_FILE", &index)
                .args(["read-tree", "HEAD"])
                .output()
                .map_err(|error| {
                    DomainError::Validation(format!("Cannot initialize reviewed Git tree: {error}"))
                })?;
            Self::checked_stdout(read_tree, "read-tree")?;

            let add = Self::git_cmd(repo_dir)
                .env("GIT_INDEX_FILE", &index)
                .args(["add", "-A"])
                .output()
                .map_err(|error| {
                    DomainError::Validation(format!("Cannot snapshot reviewed Git tree: {error}"))
                })?;
            Self::checked_stdout(add, "add")?;

            let tree = Self::git_cmd(repo_dir)
                .env("GIT_INDEX_FILE", &index)
                .args(["write-tree"])
                .output()
                .map_err(|error| {
                    DomainError::Validation(format!("Cannot write reviewed Git tree: {error}"))
                })?;
            Ok(Self::checked_stdout(tree, "write-tree")?.trim().to_string())
        })();
        let _ = std::fs::remove_file(index_path);
        result
    }

    fn create_clean_commit_expected_tree(
        &self,
        repo_dir: &Path,
        expected_head_oid: &str,
        expected_tree_oid: &str,
        message_with_trailers: &str,
    ) -> Result<String, DomainError> {
        self.create_reviewed_commit(
            repo_dir,
            expected_head_oid,
            expected_tree_oid,
            message_with_trailers,
            None,
        )
    }

    fn create_clean_commit_expected_tree_pinned(
        &self,
        repo_dir: &Path,
        expected_head_oid: &str,
        expected_tree_oid: &str,
        message_with_trailers: &str,
        intent_id: &str,
    ) -> Result<String, DomainError> {
        self.create_reviewed_commit(
            repo_dir,
            expected_head_oid,
            expected_tree_oid,
            message_with_trailers,
            Some(intent_id),
        )
    }

    fn find_clean_commit_by_intent(
        &self,
        repo_dir: &Path,
        expected_parent_oid: &str,
        intent_id: &str,
    ) -> Result<Option<String>, DomainError> {
        let excluded_base = format!("^{expected_parent_oid}");
        let expected_trailer = format!("Custos-Ship-Intent: {intent_id}");
        let output = Self::run(
            repo_dir,
            &[
                "log",
                "--all",
                "--reflog",
                "--format=%H %P",
                "--fixed-strings",
                "--grep",
                &expected_trailer,
                "HEAD",
                &excluded_base,
                "--",
            ],
        )?;
        let mut candidates: Vec<String> = output
            .lines()
            .filter_map(|line| line.split_whitespace().next().map(str::to_string))
            .collect();

        // The durable intent can survive after a crash even if a user moved the branch
        // and Git expired its reflog. Search unreachable commit objects before reporting
        // the effect as missing; this remains bounded by commit objects, not blob data.
        let unreachable = Self::run(
            repo_dir,
            &["fsck", "--unreachable", "--no-reflogs", "--no-progress"],
        )?;
        candidates.extend(unreachable.lines().filter_map(|line| {
            let mut parts = line.split_whitespace();
            matches!(parts.next(), Some("unreachable" | "dangling")).then_some(())?;
            matches!(parts.next(), Some("commit")).then_some(())?;
            parts.next().map(str::to_string)
        }));

        let mut matched = None;
        candidates.sort();
        candidates.dedup();
        for oid in candidates {
            let metadata = Self::run(repo_dir, &["show", "-s", "--format=%H %P%n%B", &oid])?;
            let mut lines = metadata.lines();
            let Some((actual_oid, parents)) = lines.next().and_then(|line| line.split_once(' '))
            else {
                continue;
            };
            if actual_oid != oid || parents != expected_parent_oid {
                continue;
            }
            if lines.any(|line| line.trim() == expected_trailer) {
                if matched
                    .as_deref()
                    .is_some_and(|previous| previous != actual_oid)
                {
                    return Err(DomainError::Conflict(format!(
                        "Multiple Git commits match Ship intent {intent_id}"
                    )));
                }
                matched = Some(actual_oid.to_string());
            }
        }
        Ok(matched)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn diff_names_head_includes_untracked_and_excludes_ignored() {
        let dir =
            std::env::temp_dir().join(format!("custos-shadow-git-names-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        LocalShadowGitAdapter::init_test_repo(&dir).unwrap();
        std::fs::write(dir.join(".gitignore"), "ignored.log\n").unwrap();
        std::fs::write(dir.join("tracked.txt"), "v1\n").unwrap();
        LocalShadowGitAdapter::run(&dir, &["add", "-A"]).unwrap();
        LocalShadowGitAdapter::run(&dir, &["commit", "-m", "init"]).unwrap();

        std::fs::write(dir.join("tracked.txt"), "v2\n").unwrap();
        std::fs::write(dir.join("new.txt"), "fresh\n").unwrap();
        std::fs::write(dir.join("ignored.log"), "skip\n").unwrap();

        let names = LocalShadowGitAdapter::new().diff_names_head(&dir).unwrap();
        assert_eq!(names, vec!["new.txt", "tracked.txt"]);

        let _ = std::fs::remove_dir_all(dir);
    }
}
