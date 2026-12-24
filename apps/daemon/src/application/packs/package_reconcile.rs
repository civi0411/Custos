//! Single-source-of-truth reconciliation between local disk packages, compiled-in
//! workbench modules, and the SQLite `package_inventory` table.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

use custos_storage::repositories::packages::PackageInventoryRow;
use custos_storage::SqliteTaskStore;

pub(crate) const FIRST_PARTY_WORKBENCHES: [&str; 4] = ["assistant", "coding", "research", "quant"];

pub(crate) fn canonical_component_id(id: &str) -> &str {
    match id {
        "copilot" | "assistant" => "assistant",
        "engineering" | "code" | "coding" => "coding",
        other => other,
    }
}

pub(crate) fn canonical_pack_id(id: &str) -> &str {
    match id {
        "coding" | "code" | "engineering" => "engineering",
        "copilot" | "assistant" => "assistant",
        other => other,
    }
}

pub(crate) fn ensure_no_running_workbench_tasks(
    store: &SqliteTaskStore,
    component_id: &str,
    action: &str,
) -> Result<(), String> {
    let target = canonical_component_id(component_id);
    let tasks = store.tasks().list_tasks().map_err(|e| e.to_string())?;
    for task in tasks {
        if task.status != custos_contracts::TaskStatus::Running {
            continue;
        }
        let task_pack = task
            .contract
            .as_ref()
            .map(|c| c.pack_id.as_str())
            .or_else(|| task.metadata.get("pack_id").and_then(|v| v.as_str()))
            .unwrap_or("assistant");
        if canonical_component_id(task_pack) == target {
            return Err(format!(
                "Cannot {action} '{component_id}' while task '{}' ({}) is running. Complete or cancel it first.",
                task.title, task.id
            ));
        }
    }
    Ok(())
}

pub(crate) fn resolve_packages_dir(store: &SqliteTaskStore) -> PathBuf {
    let home = custos_protocol::profile::custos_home_dir();
    if let Some(db_path) = store.db().database_path() {
        if !db_path.starts_with(&home) {
            return db_path
                .parent()
                .filter(|p| !p.as_os_str().is_empty())
                .unwrap_or_else(|| Path::new("."))
                .join("packages");
        }
    }
    home.join("packages")
}

pub(crate) fn parse_component_id(value: Option<&str>) -> Result<&str, String> {
    match value {
        Some(id)
            if !id.is_empty()
                && id
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-') =>
        {
            Ok(id)
        }
        Some(_) => Err("Invalid 'component_id': must match [A-Za-z0-9_-]+".into()),
        None => Err("Missing 'component_id' parameter".into()),
    }
}

pub(crate) fn parse_package_version(value: Option<&str>) -> Result<&str, String> {
    let version = value.unwrap_or("0.1.0");
    if version.is_empty()
        || version == "."
        || version == ".."
        || version.contains('/')
        || version.contains('\\')
        || !version
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'.' || b == b'-' || b == b'_')
    {
        return Err("Invalid 'version' parameter".into());
    }
    Ok(version)
}

pub(crate) fn is_first_party_specialist(component_id: &str) -> bool {
    matches!(component_id, "coding" | "research" | "quant")
}

// Branches evaluate distinct cfg!(feature = "...") flags when compiled with --features lite.
#[allow(clippy::match_like_matches_macro)]
pub(crate) fn is_workbench_compiled_in(component_id: &str) -> bool {
    match component_id {
        "assistant" | "copilot" => cfg!(feature = "custos-workbench-assistant"),
        "coding" | "engineering" => cfg!(feature = "custos-workbench-coding"),
        "research" => cfg!(feature = "custos-workbench-research"),
        "quant" => cfg!(feature = "custos-workbench-quant"),
        _ => false,
    }
}

pub(crate) fn resolve_local_dist_archive(component_id: &str, version: &str) -> Option<PathBuf> {
    let filename = format!("{component_id}-{version}.tar.gz");
    let cwd_candidate = PathBuf::from("dist/workbenches").join(&filename);
    if cwd_candidate.is_file() {
        return Some(cwd_candidate);
    }
    if let Ok(exe) = std::env::current_exe() {
        for ancestor in exe.ancestors().skip(1).take(4) {
            let candidate = ancestor.join("dist/workbenches").join(&filename);
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }
    None
}

pub(crate) fn has_local_dist_archive(component_id: &str, version: &str) -> bool {
    resolve_local_dist_archive(component_id, version).is_some()
}

pub(crate) fn is_installed_on_disk(packages_dir: &Path, component_id: &str) -> bool {
    let dir = packages_dir.join(component_id);
    if !dir.is_dir() {
        return false;
    }
    let Ok(entries) = std::fs::read_dir(&dir) else {
        return false;
    };
    entries.flatten().any(|entry| {
        let p = entry.path();
        p.is_dir()
            && [
                p.join("package.bundle"),
                p.join("bin").join("custos-worker"),
                p.join("bin").join("custos-worker.exe"),
                p.join("custos-worker"),
                p.join("custos-worker.exe"),
                p.join("manifest").join("manifest.json"),
                p.join("manifest.json"),
            ]
            .iter()
            .any(|f| f.is_file())
    })
}

fn is_explicitly_disabled(existing: &[PackageInventoryRow], component_id: &str) -> bool {
    existing.iter().any(|r| {
        r.component_id == component_id
            && (r.state == "disabled" || r.enabled_in_profile.as_deref() == Some("0"))
    })
}

fn is_explicitly_opted_out(
    store: &SqliteTaskStore,
    existing: &[PackageInventoryRow],
    component_id: &str,
) -> bool {
    if is_explicitly_disabled(existing, component_id) {
        return true;
    }
    matches!(
        store
            .packages()
            .latest_lifecycle_event(component_id)
            .ok()
            .flatten()
            .as_deref(),
        Some("disabled" | "uninstalled")
    )
}

fn is_already_active(existing: &[PackageInventoryRow], component_id: &str) -> bool {
    existing.iter().any(|r| {
        r.component_id == component_id
            && r.state == "installed"
            && r.enabled_in_profile.as_deref() != Some("0")
    })
}

/// Reconciles local packages on disk (`packages/<id>`) and bundled first-party workbenches with
/// real profile usage evidence (`wb_<id>.sqlite` or existing domain tables) into SQLite inventory.
///
/// - Pre-existing / downloaded first-party packages on disk are auto-recognized as `installed` +
///   `enabled` unless explicitly disabled or gated by capability checks.
/// - Bundled workbenches without an external disk package are only auto-admitted when the profile
///   already holds real usage evidence (preserving 0 DB / 0 RAM / 0 tool tokens for unused domains).
/// - Third-party packages found on disk remain `discovered` (never auto-admitted).
pub(crate) fn reconcile_local_disk_packages(store: &SqliteTaskStore) -> Vec<String> {
    reconcile_local_disk_packages_with(store, |_| true)
}

pub(crate) fn reconcile_local_disk_packages_with<F>(
    store: &SqliteTaskStore,
    can_enable: F,
) -> Vec<String>
where
    F: Fn(&str) -> bool,
{
    if store.db().is_memory() {
        return Vec::new();
    }
    let packages_dir = resolve_packages_dir(store);
    let discovered =
        custos_integrations::host::packages::inventory::scan_local_packages(&packages_dir)
            .unwrap_or_default();
    let existing = store.packages().list_inventory().unwrap_or_default();
    let mut newly_admitted = Vec::new();
    let mut admitted_set = HashSet::new();

    for pkg in discovered {
        if is_first_party_specialist(&pkg.component_id) {
            if !can_enable(&pkg.component_id)
                || is_explicitly_disabled(&existing, &pkg.component_id)
                || is_already_active(&existing, &pkg.component_id)
            {
                continue;
            }
            if store
                .packages()
                .commit_installed(
                    &pkg.component_id,
                    &pkg.version,
                    &pkg.platform,
                    Some(&pkg.digest),
                    &pkg.installed_path.to_string_lossy(),
                )
                .is_ok()
                && store.packages().enable(&pkg.component_id).is_ok()
            {
                admitted_set.insert(pkg.component_id.clone());
                newly_admitted.push(pkg.component_id);
            }
        } else {
            let _ = store.packages().register_discovered_candidate(
                &pkg.component_id,
                &pkg.version,
                &pkg.platform,
                &pkg.digest,
                &pkg.installed_path.to_string_lossy(),
            );
        }
    }

    for cid in FIRST_PARTY_WORKBENCHES {
        if !is_first_party_specialist(cid)
            || admitted_set.contains(cid)
            || is_already_active(&existing, cid)
            || is_explicitly_opted_out(store, &existing, cid)
            || !can_enable(cid)
        {
            continue;
        }
        let dist_archive = resolve_local_dist_archive(cid, "0.1.0");
        if !is_workbench_compiled_in(cid) && dist_archive.is_none() {
            continue;
        }
        if !store.packages().has_usage_evidence(cid) {
            continue;
        }
        let installed_path = dist_archive
            .map(|p| p.display().to_string())
            .unwrap_or_else(|| format!("bundled://{cid}/0.1.0"));
        if store
            .packages()
            .commit_installed(cid, "0.1.0", std::env::consts::OS, None, &installed_path)
            .is_ok()
            && store.packages().enable(cid).is_ok()
        {
            admitted_set.insert(cid.to_string());
            newly_admitted.push(cid.to_string());
        }
    }

    newly_admitted
}

pub(crate) fn row_priority(row: &PackageInventoryRow) -> u8 {
    let is_enabled = (row.state == "builtin" || row.state == "installed")
        && row.enabled_in_profile.as_deref() != Some("0");
    if row.component_id == "assistant" && row.state == "builtin" {
        6
    } else if is_enabled {
        5
    } else if row.state == "disabled" {
        4
    } else if row.state == "installed" || row.state == "builtin" {
        3
    } else if row.state == "discovered" {
        2
    } else if row.state == "pending_install" {
        1
    } else {
        0
    }
}

/// Deduplicates `package_inventory` rows by `component_id`, keeping the strongest valid row.
pub(crate) fn deduplicate_inventory(
    rows: Vec<PackageInventoryRow>,
) -> HashMap<String, PackageInventoryRow> {
    let mut best: HashMap<String, PackageInventoryRow> = HashMap::new();
    for row in rows {
        let key = match row.component_id.as_str() {
            "copilot" => "assistant".to_string(),
            "engineering" => "coding".to_string(),
            other => other.to_string(),
        };
        match best.get(&key) {
            Some(prev) if row_priority(prev) >= row_priority(&row) => {}
            _ => {
                best.insert(key, row);
            }
        }
    }
    best
}

pub(crate) fn compute_availability(
    component_id: &str,
    state: &str,
    is_enabled: bool,
    installed_on_disk: bool,
    bundled: bool,
) -> &'static str {
    if component_id == "assistant" {
        "builtin"
    } else if is_enabled {
        "active"
    } else if state == "disabled" || state == "discovered" || installed_on_disk {
        "disabled"
    } else if bundled {
        "bundled_ready"
    } else {
        "not_installed"
    }
}

pub(crate) async fn materialize_local_package(
    component_id: &str,
    version: &str,
    root_dir: &Path,
    target_dir: &Path,
) -> Result<(), String> {
    if target_dir.join("package.bundle").exists()
        || target_dir.join("bin").join("custos-worker").exists()
        || target_dir.join("bin").join("custos-worker.exe").exists()
        || target_dir.join("custos-worker").exists()
        || target_dir.join("custos-worker.exe").exists()
        || target_dir.join("manifest").join("manifest.json").exists()
        || target_dir.join("manifest.json").exists()
    {
        return Ok(());
    }
    if !is_workbench_compiled_in(component_id) {
        if let Some(dist_archive) = resolve_local_dist_archive(component_id, version) {
            let bytes = std::fs::read(&dist_archive).map_err(|e| e.to_string())?;
            use sha2::{Digest, Sha256};
            let mut hasher = Sha256::new();
            hasher.update(&bytes);
            let digest = format!("{:x}", hasher.finalize());
            let adapter =
                custos_integrations::host::packages::installer::LocalPackageTransferAdapter::new(
                    root_dir,
                );
            use custos_engine::contracts::packages::PackageTransferPort;
            let url = format!(
                "file://{}",
                std::fs::canonicalize(&dist_archive)
                    .map_err(|e| e.to_string())?
                    .display()
            );
            let staged = adapter
                .download_to_staging(&url, component_id, None)
                .await
                .map_err(|e| e.to_string())?;
            adapter
                .verify_staged(&staged, &digest)
                .await
                .map_err(|e| e.to_string())?;
            adapter
                .promote_staged(staged, component_id, version)
                .await
                .map_err(|e| e.to_string())?;
            return Ok(());
        }
    }
    crate::api::LocalApiDispatcher::ensure_module_registered(component_id);
    let Some(manifest) = custos_engine::get_manifest_for_pack(component_id) else {
        return Err("Module not compiled into current binary".into());
    };
    std::fs::create_dir_all(target_dir).map_err(|e| e.to_string())?;
    let manifest_json = serde_json::to_vec_pretty(&manifest).map_err(|e| e.to_string())?;
    std::fs::write(target_dir.join("manifest.json"), manifest_json).map_err(|e| e.to_string())?;
    // Sibling `custos-worker` next to `custos-daemon` is resolved directly by WorkbenchWorkerSupervisor
    // without copying multi-megabyte binaries into per-workbench directories.
    Ok(())
}

pub(super) async fn reclaim_uninstalled_package_bytes(
    store: &custos_storage::SqliteTaskStore,
    component_id: &str,
    purge_data: bool,
) -> (u64, u64) {
    let root_dir = custos_protocol::profile::custos_home_dir();
    let adapter =
        custos_integrations::host::packages::installer::LocalPackageTransferAdapter::new(&root_dir);
    let pkg_bytes = adapter.remove_component(component_id).await.unwrap_or(0);
    let db_bytes = if purge_data {
        super::workbench_storage::purge_workbench_sqlite(store, component_id).unwrap_or(0)
    } else {
        0
    };
    (pkg_bytes, db_bytes)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compute_availability_distinguishes_bundled_disabled_active_and_missing() {
        assert_eq!(
            compute_availability("assistant", "builtin", true, false, true),
            "builtin"
        );
        assert_eq!(
            compute_availability("coding", "installed", true, true, true),
            "active"
        );
        assert_eq!(
            compute_availability("coding", "disabled", false, true, true),
            "disabled"
        );
        assert_eq!(
            compute_availability("coding", "not_installed", false, true, false),
            "disabled"
        );
        assert_eq!(
            compute_availability("coding", "not_installed", false, false, true),
            "bundled_ready"
        );
        assert_eq!(
            compute_availability("quant", "not_installed", false, false, false),
            "not_installed"
        );
    }

    #[test]
    fn deduplicate_inventory_prefers_valid_state_over_failed_rows() {
        let failed = PackageInventoryRow {
            component_id: "research".into(),
            version: "0.1.0".into(),
            channel: "stable".into(),
            state: "failed".into(),
            platform: Some("macos".into()),
            artifact_digest: None,
            installed_path: None,
            activation_intent: None,
            enabled_in_profile: None,
            installed_at: None,
            updated_at: "2026-12-08T00:00:00Z".into(),
        };
        let installed = PackageInventoryRow {
            state: "installed".into(),
            enabled_in_profile: Some("1".into()),
            ..failed.clone()
        };
        let deduped = deduplicate_inventory(vec![failed, installed]);
        assert_eq!(deduped.get("research").unwrap().state, "installed");
    }

    #[test]
    fn reconcile_is_evidence_gated_and_respects_disable_and_uninstall() {
        let mem = SqliteTaskStore::new_in_memory().unwrap();
        assert!(reconcile_local_disk_packages(&mem).is_empty());

        let temp = tempfile::tempdir().unwrap();
        let db_path = temp.path().join("custos.db");
        let store = SqliteTaskStore::new(db_path.to_str().unwrap()).unwrap();

        // 1. Fresh DB with zero usage evidence must keep unused bundled workbenches inactive (0 DB / 0 RAM)
        assert!(reconcile_local_disk_packages(&store).is_empty());
        assert_eq!(
            store.packages().list_enabled_components().unwrap(),
            vec!["assistant".to_string()]
        );

        // 2. Simulate existing profile usage evidence (isolated wb_quant.sqlite + coding failed recovery)
        if is_workbench_compiled_in("quant") {
            let wb_quant = store.db().workbench_db_path("quant").unwrap();
            std::fs::create_dir_all(wb_quant.parent().unwrap()).unwrap();
            std::fs::write(&wb_quant, b"sqlite").unwrap();
        }
        if is_workbench_compiled_in("coding") {
            let wb_coding = store.db().workbench_db_path("coding").unwrap();
            std::fs::create_dir_all(wb_coding.parent().unwrap()).unwrap();
            std::fs::write(&wb_coding, b"sqlite").unwrap();
            store
                .packages()
                .mark_failed("coding", "0.1.0", "macos", "prior transient failure")
                .unwrap();
        }

        let admitted = reconcile_local_disk_packages(&store);
        let enabled = store.packages().list_enabled_components().unwrap();
        if is_workbench_compiled_in("coding") {
            assert!(admitted.contains(&"coding".to_string()));
            assert!(enabled.contains(&"coding".to_string()));
        }
        if is_workbench_compiled_in("quant") {
            assert!(admitted.contains(&"quant".to_string()));
            assert!(enabled.contains(&"quant".to_string()));
        }
        assert!(!enabled.contains(&"research".to_string()));

        // Second pass is idempotent
        assert!(reconcile_local_disk_packages(&store).is_empty());

        // Explicit disable & uninstall must NOT be overridden by subsequent reconciliation
        if is_workbench_compiled_in("coding") {
            store.packages().disable("coding").unwrap();
        }
        if is_workbench_compiled_in("quant") {
            store.packages().uninstall("quant").unwrap();
        }
        assert!(reconcile_local_disk_packages(&store).is_empty());
        let enabled_after = store.packages().list_enabled_components().unwrap();
        assert!(!enabled_after.contains(&"coding".to_string()));
        assert!(!enabled_after.contains(&"quant".to_string()));
    }

    #[tokio::test]
    async fn materialize_compiled_in_does_not_copy_custos_worker_binary() {
        let temp = tempfile::tempdir().unwrap();
        let target = temp.path().join("packages/quant/0.1.0");
        if is_workbench_compiled_in("quant") {
            materialize_local_package("quant", "0.1.0", temp.path(), &target)
                .await
                .unwrap();
            assert!(target.join("manifest.json").is_file());
            assert!(!target.join("custos-worker").exists());
            assert!(!target.join("bin/custos-worker").exists());
        }
    }
}
