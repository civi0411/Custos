use super::super::*;

impl TaskRuntime {
    /// Executes an Orca multi-candidate race across isolated model candidates and optional Test Oracle.
    pub async fn execute_candidate_race(
        &self,
        spec: custos_contracts::CandidateRaceSpec,
    ) -> Result<custos_contracts::CandidateRaceResult, DomainError> {
        let race_id = spec.id.clone();
        let task_id = spec.task_id.clone();
        let candidates_count = spec.candidates.len();

        if candidates_count == 0 {
            return Err(DomainError::Validation(
                "Candidate race requires at least one candidate".into(),
            ));
        }
        if candidates_count > 4 {
            return Err(DomainError::Validation(format!(
                "Candidate race concurrency capped at 4 candidates, got {candidates_count}"
            )));
        }

        let coordinator = self.workspace_coordinator.as_ref().ok_or_else(|| {
            DomainError::Validation(
                "Candidate race requires a workspace coordinator and isolated worktrees".into(),
            )
        })?;
        let base_id = custos_contracts::WorkspaceId::new(&spec.base_workspace_id);
        let base_workspace =
            coordinator
                .get_workspace(&base_id)
                .await?
                .ok_or_else(|| DomainError::NotFound {
                    kind: "candidate race base workspace".into(),
                    id: spec.base_workspace_id.clone(),
                })?;
        if !base_workspace.is_ready() {
            return Err(DomainError::Validation(
                "Candidate race base workspace is not ready".into(),
            ));
        }
        let base_path = std::path::Path::new(&base_workspace.path)
            .canonicalize()
            .map_err(|error| {
                DomainError::Validation(format!(
                    "Cannot resolve candidate race base workspace '{}': {error}",
                    base_workspace.path
                ))
            })?;

        let mut seen_candidate_ids = std::collections::HashSet::new();
        let mut seen_worktree_paths = std::collections::HashSet::new();
        let mut prepared_candidates = Vec::with_capacity(candidates_count);
        for candidate in spec.candidates {
            if candidate.candidate_id.trim().is_empty()
                || !seen_candidate_ids.insert(candidate.candidate_id.clone())
            {
                return Err(DomainError::Validation(
                    "Candidate race requires distinct, non-empty candidate IDs".into(),
                ));
            }
            let workspace_id = candidate.workspace_id.as_deref().ok_or_else(|| {
                DomainError::Validation(format!(
                    "Candidate '{}' is missing an isolated workspace binding",
                    candidate.candidate_id
                ))
            })?;
            let ws_id = custos_contracts::WorkspaceId::new(workspace_id);
            let workspace =
                coordinator
                    .get_workspace(&ws_id)
                    .await?
                    .ok_or_else(|| DomainError::NotFound {
                        kind: "candidate workspace".into(),
                        id: workspace_id.into(),
                    })?;
            if !workspace.is_ready() {
                return Err(DomainError::Validation(format!(
                    "Candidate workspace '{}' is not ready",
                    workspace_id
                )));
            }
            let worktree_path = std::path::Path::new(&workspace.path)
                .canonicalize()
                .map_err(|error| {
                    DomainError::Validation(format!(
                        "Cannot resolve candidate workspace '{}': {error}",
                        workspace.path
                    ))
                })?;
            if worktree_path == base_path || !seen_worktree_paths.insert(worktree_path.clone()) {
                return Err(DomainError::Validation(format!(
                    "Candidate workspace '{}' must be physically distinct from the base and other candidates",
                    workspace_id
                )));
            }
            prepared_candidates.push((candidate, workspace.id.to_string(), worktree_path));
        }

        let mut futures = Vec::new();

        for (candidate, workspace_id, worktree_path) in prepared_candidates {
            let runtime = self.clone();
            let task_id = task_id.clone();
            let test_command = spec.test_command.clone();

            futures.push(async move {
                let start_time = std::time::Instant::now();
                let node_id = format!("candidate:{}", candidate.candidate_id);

                // Dispatch only after every candidate workspace passed preflight.
                let cmd = custos_contracts::StartRunCommand::new(&task_id, &candidate.candidate_id)
                    .with_node_id(&node_id)
                    .with_model(&candidate.model_id)
                    .with_harness_id(&candidate.harness_id)
                    .with_workspace_id(&workspace_id);

                let run_result = runtime.dispatch_run(cmd, false).await;
                let can_verify = matches!(&run_result, Ok(run)
                    if candidate_run_can_be_verified(&run.status));
                let ws_id = custos_contracts::WorkspaceId::new(&workspace_id);

                // A failed, cancelled, or suspended candidate cannot supply oracle evidence.
                let mut test_passed = false;
                let mut tests_succeeded = 0;
                let mut tests_failed = 0;
                let mut test_output = match &run_result {
                    Ok(run) if !can_verify => format!("Candidate run ended as {}; test oracle was not run.", run.status),
                    Err(error) => format!("Candidate run failed; test oracle was not run: {error}"),
                    Ok(_) => "Test oracle was not configured; candidate is not eligible to win.".to_string(),
                };

                if let Some(test_cmd) = test_command.as_ref().filter(|_| can_verify) {
                    let test_timeout = std::time::Duration::from_secs(spec.timeout_seconds.max(5));
                    let timeout_ms = test_timeout.as_millis() as u64;
                    let exec_fut = async {
                        let workspace = coordinator.get_workspace(&ws_id).await?;
                        let current_path = workspace.filter(|workspace| workspace.is_ready())
                            .and_then(|workspace| std::path::Path::new(&workspace.path).canonicalize().ok());
                        if current_path.as_ref() != Some(&worktree_path) {
                            return Err(DomainError::Conflict(
                                "Candidate workspace binding changed before the oracle".into(),
                            ));
                        }
                        let dirty_before = coordinator.inspect_dirty(&ws_id).await?;
                        let snapshot_before = candidate_workspace_snapshot_digest(
                            &worktree_path,
                            &dirty_before,
                        )?;
                        let result = if let Some(ref runner) = runtime.command_runner {
                            let res = runner
                                .run_shell(
                                    test_cmd,
                                    std::path::Path::new(&worktree_path),
                                    timeout_ms,
                                )
                                .await?;
                            Ok((res.exit_code == 0, res.stdout, res.stderr))
                        } else if let Ok(harness) =
                            runtime.resolve_harness(Some(&candidate.harness_id))
                        {
                            let res = harness
                                .run_native(test_cmd, std::path::Path::new(&worktree_path))
                                .await?;
                            Ok((res.success, res.stdout, res.stderr))
                        } else {
                            Err(DomainError::Validation(format!(
                                "No CommandRunnerPort or harness '{}' configured for test command execution",
                                candidate.harness_id
                            )))
                        }?;
                        let workspace_after = coordinator.get_workspace(&ws_id).await?;
                        let current_path = workspace_after
                            .filter(|workspace| workspace.is_ready())
                            .and_then(|workspace| {
                                std::path::Path::new(&workspace.path).canonicalize().ok()
                            });
                        if current_path.as_ref() != Some(&worktree_path) {
                            return Err(DomainError::Conflict(
                                "Candidate workspace binding changed while the oracle was running; result rejected".into(),
                            ));
                        }
                        let dirty_after = coordinator.inspect_dirty(&ws_id).await?;
                        let snapshot_after = candidate_workspace_snapshot_digest(
                            &worktree_path,
                            &dirty_after,
                        )?;
                        if snapshot_before != snapshot_after {
                            return Err(DomainError::Conflict(
                                "Candidate workspace changed while the oracle was running; result rejected".into(),
                            ));
                        }
                        Ok(result)
                    };

                    match tokio::time::timeout(test_timeout, exec_fut).await {
                        Ok(Ok((success, stdout, stderr))) => {
                            test_passed = success;
                            test_output = stdout + "\n" + &stderr;
                            let (p, f) = parse_test_counts(&test_output);
                            tests_succeeded = p;
                            tests_failed = f;
                        }
                        Ok(Err(e)) => {
                            test_passed = false;
                            tests_failed = 1;
                            test_output = format!("Failed to run test oracle: {e}");
                        }
                        Err(_) => {
                            test_passed = false;
                            tests_failed = 1;
                            test_output = format!("Test oracle timed out after {}s", spec.timeout_seconds);
                        }
                    }
                }

                // 4. Collect modified files from workspace if workspace_coordinator is available
                let mut modified_files = Vec::new();
                if let Ok(dirty) = coordinator.inspect_dirty(&ws_id).await {
                    modified_files = dirty.modified_files;
                }

                custos_contracts::CandidateExecutionReport {
                    candidate_id: candidate.candidate_id,
                    model_id: candidate.model_id,
                    workspace_id,
                    worktree_path: worktree_path.to_string_lossy().into_owned(),
                    test_passed,
                    tests_succeeded,
                    tests_failed,
                    test_output: test_output.trim().to_string(),
                    modified_files,
                    total_tokens: 0,
                    execution_duration_ms: start_time.elapsed().as_millis() as u64,
                }
            });
        }

        let candidate_reports = futures::future::join_all(futures).await;

        // 5. Select winner: candidate with test_passed == true, highest test count, and lowest execution duration
        let winner_candidate_id = candidate_reports
            .iter()
            .filter(|r| r.test_passed)
            .max_by(|a, b| {
                a.tests_succeeded
                    .cmp(&b.tests_succeeded)
                    .then_with(|| b.execution_duration_ms.cmp(&a.execution_duration_ms))
            })
            .map(|r| r.candidate_id.clone());

        Ok(custos_contracts::CandidateRaceResult {
            race_id,
            task_id,
            winner_candidate_id,
            candidate_reports,
            completed_at: chrono::Utc::now(),
        })
    }
}

pub(super) fn parse_test_counts(output: &str) -> (u32, u32) {
    let mut passed = 0u32;
    let mut failed = 0u32;
    for line in output.lines() {
        let lower = line.to_ascii_lowercase();
        if lower.contains("passed") || lower.contains("failed") {
            let tokens: Vec<&str> = lower.split_whitespace().collect();
            for i in 0..tokens.len() {
                if tokens[i].starts_with("passed") && i > 0 {
                    if let Ok(n) = tokens[i - 1]
                        .trim_matches(|c: char| !c.is_ascii_digit())
                        .parse::<u32>()
                    {
                        passed = passed.max(n);
                    }
                }
                if tokens[i].starts_with("failed") && i > 0 {
                    if let Ok(n) = tokens[i - 1]
                        .trim_matches(|c: char| !c.is_ascii_digit())
                        .parse::<u32>()
                    {
                        failed = failed.max(n);
                    }
                }
            }
        }
    }
    (passed, failed)
}

fn candidate_run_can_be_verified(status: &custos_contracts::RunStatus) -> bool {
    *status == custos_contracts::RunStatus::Completed
}

fn candidate_workspace_snapshot_digest(
    root: &std::path::Path,
    manifest: &custos_contracts::DirtyManifest,
) -> Result<String, DomainError> {
    let mut paths = std::collections::BTreeSet::new();
    paths.extend(manifest.modified_files.iter().map(String::as_str));
    paths.extend(manifest.untracked_files.iter().map(String::as_str));
    paths.extend(manifest.deleted_files.iter().map(String::as_str));

    let mut snapshot = Vec::new();
    let head = manifest.head_commit.as_deref().unwrap_or_default();
    snapshot.extend_from_slice(&(head.len() as u64).to_be_bytes());
    snapshot.extend_from_slice(head.as_bytes());

    for relative in paths {
        let relative_path = std::path::Path::new(relative);
        let components: Vec<_> = relative_path.components().collect();
        if components.is_empty()
            || components
                .iter()
                .any(|part| !matches!(part, std::path::Component::Normal(_)))
        {
            return Err(DomainError::Validation(format!(
                "Candidate dirty manifest contains an unsafe path: {relative}"
            )));
        }

        let path_bytes = relative.as_bytes();
        snapshot.extend_from_slice(&(path_bytes.len() as u64).to_be_bytes());
        snapshot.extend_from_slice(path_bytes);
        let mut path = root.to_path_buf();
        let mut missing = false;
        for component in components {
            let std::path::Component::Normal(name) = component else {
                unreachable!("candidate paths are validated above")
            };
            path.push(name);
            match std::fs::symlink_metadata(&path) {
                Ok(metadata) if metadata.file_type().is_symlink() => {
                    return Err(DomainError::Validation(format!(
                        "Candidate dirty manifest path traverses a symbolic link: {}",
                        path.display()
                    )));
                }
                Ok(_) => {}
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                    missing = true;
                    break;
                }
                Err(error) => {
                    return Err(DomainError::Validation(format!(
                        "Cannot inspect candidate file '{}': {error}",
                        path.display()
                    )));
                }
            }
        }
        if missing {
            snapshot.push(0);
            continue;
        }
        match std::fs::symlink_metadata(&path) {
            Ok(metadata) if metadata.file_type().is_file() => {
                snapshot.push(1);
                let contents = std::fs::read(&path).map_err(|error| {
                    DomainError::Validation(format!(
                        "Cannot snapshot candidate file '{}': {error}",
                        path.display()
                    ))
                })?;
                let digest = custos_contracts::digest(&contents);
                snapshot.extend_from_slice(digest.as_bytes());
            }
            Ok(_) => {
                return Err(DomainError::Validation(format!(
                    "Candidate dirty manifest path is not a regular file: {}",
                    path.display()
                )));
            }
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => snapshot.push(0),
            Err(error) => {
                return Err(DomainError::Validation(format!(
                    "Cannot inspect candidate file '{}': {error}",
                    path.display()
                )));
            }
        }
    }
    Ok(custos_contracts::digest(&snapshot))
}

#[cfg(test)]
mod tests {
    #[test]
    fn active_candidate_run_is_not_eligible_for_oracle_verification() {
        assert!(!super::candidate_run_can_be_verified(
            &custos_contracts::RunStatus::Active
        ));
        assert!(!super::candidate_run_can_be_verified(
            &custos_contracts::RunStatus::Failed
        ));
        assert!(!super::candidate_run_can_be_verified(
            &custos_contracts::RunStatus::Cancelled
        ));
        assert!(super::candidate_run_can_be_verified(
            &custos_contracts::RunStatus::Completed
        ));
    }

    #[test]
    fn candidate_oracle_snapshot_rejects_changed_candidate_files() {
        let root = tempfile::tempdir().unwrap();
        let file = root.path().join("src/lib.rs");
        std::fs::create_dir_all(file.parent().unwrap()).unwrap();
        std::fs::write(&file, "candidate version one").unwrap();
        let manifest = custos_contracts::DirtyManifest {
            is_dirty: true,
            modified_files: vec!["src/lib.rs".into()],
            untracked_files: vec![],
            deleted_files: vec![],
            head_commit: Some("base-head".into()),
            checked_at: 1,
        };
        let before = super::candidate_workspace_snapshot_digest(root.path(), &manifest).unwrap();
        assert_eq!(
            before,
            super::candidate_workspace_snapshot_digest(root.path(), &manifest).unwrap()
        );
        std::fs::write(&file, "candidate version two").unwrap();
        let after = super::candidate_workspace_snapshot_digest(root.path(), &manifest).unwrap();
        assert_ne!(before, after);
    }

    #[cfg(unix)]
    #[test]
    fn candidate_oracle_snapshot_rejects_symlinked_parent_directories() {
        use std::os::unix::fs::symlink;

        let root = tempfile::tempdir().unwrap();
        let outside = tempfile::tempdir().unwrap();
        std::fs::write(outside.path().join("secret.rs"), "outside worktree").unwrap();
        symlink(outside.path(), root.path().join("linked")).unwrap();
        let manifest = custos_contracts::DirtyManifest {
            is_dirty: true,
            modified_files: vec!["linked/secret.rs".into()],
            untracked_files: vec![],
            deleted_files: vec![],
            head_commit: Some("base-head".into()),
            checked_at: 1,
        };

        let error = super::candidate_workspace_snapshot_digest(root.path(), &manifest)
            .expect_err("candidate snapshot must not read through a parent symlink");
        assert!(error.to_string().contains("symbolic link"), "{error}");
    }
}
