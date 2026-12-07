//! Workspace directory creation, entry rename, safe deletion, and bounded text search.

use custos_contracts::{
    DomainError, ExecutionWorkspace, PathSandbox, WorkspaceFileSearchMatch,
    WorkspaceFileSearchResult,
};
use std::path::{Component, Path, PathBuf};

const MAX_SEARCH_FILE_BYTES: u64 = 2 * 1024 * 1024;
const BINARY_SNIFF_BYTES: usize = 4096;
const MAX_LINE_PREVIEW_CHARS: usize = 240;
const SKIPPED_SEARCH_DIRS: &[&str] = &[
    ".git",
    "node_modules",
    "target",
    "dist",
    ".next",
    ".venv",
    "__pycache__",
    ".custos",
];

async fn canonical_root_and_sandbox(
    workspace: &ExecutionWorkspace,
) -> Result<(PathBuf, PathSandbox), DomainError> {
    let canonical_root = tokio::fs::canonicalize(&workspace.path)
        .await
        .map_err(|e| {
            DomainError::Validation(format!(
                "Cannot canonicalize workspace root '{}': {e}",
                workspace.path
            ))
        })?;
    let sandbox = PathSandbox::new(&canonical_root)?;
    Ok((canonical_root, sandbox))
}

fn validate_sandbox_rel_path(
    canonical_root: &Path,
    sandbox: &PathSandbox,
    raw_path: &str,
) -> Result<PathBuf, DomainError> {
    let trimmed = raw_path.trim().replace('\\', "/");
    let clean = trimmed.trim_start_matches('/');
    if clean.is_empty() || clean == "." {
        return Err(DomainError::Validation(
            "Invalid path: workspace root or empty path is not permitted".into(),
        ));
    }
    for comp in Path::new(clean).components() {
        match comp {
            Component::Normal(seg) => {
                if seg.to_string_lossy().eq_ignore_ascii_case(".git") {
                    return Err(DomainError::Validation(
                        "Access denied: '.git' metadata paths are protected".into(),
                    ));
                }
            }
            Component::CurDir => {
                return Err(DomainError::Validation(
                    "Invalid path: '.' path segments are not permitted".into(),
                ));
            }
            Component::ParentDir | Component::Prefix(_) | Component::RootDir => {
                return Err(DomainError::Validation(
                    "Sandbox containment violation: path traversal is prohibited".into(),
                ));
            }
        }
    }

    let resolved = sandbox.resolve_and_contain(clean)?;
    if resolved == canonical_root {
        return Err(DomainError::Validation(
            "Operation on workspace root itself is prohibited".into(),
        ));
    }

    // Walk ancestors from target up to canonical_root to block symlink directory escapes.
    let mut anc_chain = Vec::new();
    let mut cursor = resolved.parent();
    while let Some(p) = cursor {
        anc_chain.push(p.to_path_buf());
        if p == canonical_root {
            break;
        }
        cursor = p.parent();
    }
    for anc in anc_chain.iter().rev() {
        if let Ok(meta) = std::fs::symlink_metadata(anc) {
            let canon_anc = std::fs::canonicalize(anc).map_err(|_| {
                DomainError::Validation(
                    "Access denied: dangling or unresolvable ancestor symlink".into(),
                )
            })?;
            sandbox.validate_with_observations(clean, Some(canon_anc))?;
            if meta.file_type().is_symlink() && !anc.starts_with(canonical_root) {
                return Err(DomainError::Validation(
                    "Access denied: ancestor escapes workspace root".into(),
                ));
            }
        }
    }

    Ok(resolved)
}

fn search_workspace_blocking(
    canonical_root: PathBuf,
    query: String,
    case_sensitive: bool,
    max_results: usize,
) -> WorkspaceFileSearchResult {
    let needle = if case_sensitive {
        query
    } else {
        query.to_lowercase()
    };
    let mut matches = Vec::new();
    let mut truncated = false;
    let mut stack = vec![canonical_root.clone()];

    while let Some(dir) = stack.pop() {
        let Ok(read_dir) = std::fs::read_dir(&dir) else {
            continue;
        };
        let mut entries: Vec<_> = read_dir.flatten().collect();
        entries.sort_by_key(|e| e.file_name());

        let mut subdirs = Vec::new();
        for entry in entries {
            let Ok(ft) = entry.file_type() else {
                continue;
            };
            if ft.is_symlink() {
                continue;
            }
            let name = entry.file_name();
            let name_str = name.to_string_lossy();
            let path = entry.path();
            if ft.is_dir() {
                if !SKIPPED_SEARCH_DIRS.contains(&name_str.as_ref()) {
                    subdirs.push(path);
                }
                continue;
            }
            if !ft.is_file() {
                continue;
            }
            let Ok(meta) = entry.metadata() else {
                continue;
            };
            if meta.len() == 0 || meta.len() > MAX_SEARCH_FILE_BYTES {
                continue;
            }
            let Ok(bytes) = std::fs::read(&path) else {
                continue;
            };
            if bytes[..bytes.len().min(BINARY_SNIFF_BYTES)].contains(&0) {
                continue;
            }
            let Ok(rel) = path.strip_prefix(&canonical_root) else {
                continue;
            };
            let rel_str = rel.to_string_lossy().replace('\\', "/");
            let text = String::from_utf8_lossy(&bytes);
            for (idx, line) in text.lines().enumerate() {
                let hit = if case_sensitive {
                    line.contains(&needle)
                } else {
                    line.to_lowercase().contains(&needle)
                };
                if hit {
                    if matches.len() >= max_results {
                        return WorkspaceFileSearchResult {
                            matches,
                            truncated: true,
                        };
                    }
                    let preview: String = line.chars().take(MAX_LINE_PREVIEW_CHARS).collect();
                    matches.push(WorkspaceFileSearchMatch {
                        path: rel_str.clone(),
                        line: idx + 1,
                        text: preview,
                    });
                }
            }
        }
        for sub in subdirs.into_iter().rev() {
            stack.push(sub);
        }
        if matches.len() > max_results {
            truncated = true;
            break;
        }
    }
    WorkspaceFileSearchResult { matches, truncated }
}

pub async fn create_dir(
    workspace: &ExecutionWorkspace,
    relative_path: &str,
) -> Result<String, DomainError> {
    let (canonical_root, sandbox) = canonical_root_and_sandbox(workspace).await?;
    let resolved = validate_sandbox_rel_path(&canonical_root, &sandbox, relative_path)?;
    if let Ok(meta) = tokio::fs::symlink_metadata(&resolved).await {
        if meta.file_type().is_symlink() {
            let Ok(target) = tokio::fs::canonicalize(&resolved).await else {
                return Err(DomainError::Validation(
                    "Dangling symlink at target path".into(),
                ));
            };
            if !target.starts_with(&canonical_root) {
                return Err(DomainError::Validation(
                    "Access denied: symlink target escapes workspace boundary".into(),
                ));
            }
        }
    }
    tokio::fs::create_dir_all(&resolved)
        .await
        .map_err(|e| DomainError::Validation(format!("Failed to create directory: {e}")))?;
    Ok(relative_path.to_string())
}

pub async fn rename_entry(
    workspace: &ExecutionWorkspace,
    from_path: &str,
    to_path: &str,
) -> Result<(String, String), DomainError> {
    let (canonical_root, sandbox) = canonical_root_and_sandbox(workspace).await?;
    let src = validate_sandbox_rel_path(&canonical_root, &sandbox, from_path)?;
    let dst = validate_sandbox_rel_path(&canonical_root, &sandbox, to_path)?;
    let src_meta = tokio::fs::symlink_metadata(&src)
        .await
        .map_err(|e| DomainError::NotFound {
            kind: "WorkspaceEntry".into(),
            id: format!("{from_path} ({e})"),
        })?;
    if src_meta.file_type().is_symlink() {
        if let Ok(canon_src) = tokio::fs::canonicalize(&src).await {
            if !canon_src.starts_with(&canonical_root) {
                return Err(DomainError::Validation(
                    "Access denied: cannot rename symlink pointing outside workspace".into(),
                ));
            }
        }
    }
    if let Some(parent) = dst.parent() {
        tokio::fs::create_dir_all(parent).await.map_err(|e| {
            DomainError::Validation(format!(
                "Failed to create destination parent directory: {e}"
            ))
        })?;
        match tokio::fs::canonicalize(parent).await {
            Ok(cp) if cp.starts_with(&canonical_root) => {}
            _ => {
                return Err(DomainError::Validation(
                    "Access denied: destination parent escapes workspace boundary".into(),
                ));
            }
        }
    }
    tokio::fs::rename(&src, &dst)
        .await
        .map_err(|e| DomainError::Validation(format!("Failed to rename path: {e}")))?;
    Ok((from_path.to_string(), to_path.to_string()))
}

pub async fn delete_entry(
    workspace: &ExecutionWorkspace,
    relative_path: &str,
) -> Result<String, DomainError> {
    let (canonical_root, sandbox) = canonical_root_and_sandbox(workspace).await?;
    let resolved = validate_sandbox_rel_path(&canonical_root, &sandbox, relative_path)?;
    if resolved == canonical_root {
        return Err(DomainError::Validation(
            "Refusing to delete workspace root".into(),
        ));
    }
    let meta = tokio::fs::symlink_metadata(&resolved)
        .await
        .map_err(|e| DomainError::NotFound {
            kind: "WorkspaceEntry".into(),
            id: format!("{relative_path} ({e})"),
        })?;
    let del_res = if meta.file_type().is_symlink() || meta.is_file() {
        tokio::fs::remove_file(&resolved).await
    } else if meta.is_dir() {
        match tokio::fs::canonicalize(&resolved).await {
            Ok(cd) if cd != canonical_root && cd.starts_with(&canonical_root) => {
                tokio::fs::remove_dir_all(&resolved).await
            }
            _ => {
                return Err(DomainError::Validation(
                    "Refusing to delete directory outside workspace boundary".into(),
                ));
            }
        }
    } else {
        return Err(DomainError::Validation(
            "Unsupported filesystem entry type".into(),
        ));
    };
    del_res
        .map_err(|e| DomainError::Validation(format!("Failed to delete '{relative_path}': {e}")))?;
    Ok(relative_path.to_string())
}

pub async fn search_files(
    workspace: &ExecutionWorkspace,
    query: &str,
    case_sensitive: bool,
    max_results: usize,
) -> Result<WorkspaceFileSearchResult, DomainError> {
    if query.trim().is_empty() {
        return Err(DomainError::Validation(
            "Search query cannot be empty".into(),
        ));
    }
    let (canonical_root, _sandbox) = canonical_root_and_sandbox(workspace).await?;
    let bounded_max = max_results.clamp(1, 300);
    let owned_query = query.to_string();
    tokio::task::spawn_blocking(move || {
        search_workspace_blocking(canonical_root, owned_query, case_sensitive, bounded_max)
    })
    .await
    .map_err(|e| DomainError::Validation(format!("Workspace search failed: {e}")))
}
