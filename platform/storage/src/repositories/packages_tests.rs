use super::*;

#[test]
fn test_package_inventory_seed_and_lifecycle() {
    let db = DbConnection::open_in_memory().unwrap();
    let repo = PackageRepository::new(db);

    // 1. Clean Base profile seeds ONLY 'assistant' as builtin; specialist workbenches consume 0 state
    let enabled = repo.list_enabled_components().unwrap();
    assert_eq!(enabled, vec!["assistant".to_string()]);

    // 2. Seeding Developer preset installs assistant + coding while research/quant stay absent
    repo.seed_preset(custos_contracts::packages::DistributionPreset::Developer)
        .unwrap();
    let enabled_dev = repo.list_enabled_components().unwrap();
    assert!(enabled_dev.contains(&"assistant".to_string()));
    assert!(enabled_dev.contains(&"coding".to_string()));
    assert!(!enabled_dev.contains(&"research".to_string()));
    assert!(!enabled_dev.contains(&"quant".to_string()));

    // 2b. Uninstalling coding removes it cleanly; assistant cannot be uninstalled
    assert!(repo.uninstall("assistant").is_err());
    repo.uninstall("coding").unwrap();
    assert_eq!(
        repo.latest_lifecycle_event("coding").unwrap().as_deref(),
        Some("uninstalled")
    );
    assert_eq!(
        repo.list_enabled_components().unwrap(),
        vec!["assistant".to_string()]
    );

    // 3. Record activation intent for custom_bench
    repo.record_activation_intent("custom_bench", "1.0.0", "macos-aarch64", "cmd_install_01")
        .unwrap();

    let inventory = repo.list_inventory().unwrap();
    let custom_row = inventory
        .iter()
        .find(|r| r.component_id == "custom_bench")
        .expect("custom_bench row exists");
    assert_eq!(custom_row.state, "pending_install");
    assert!(custom_row.activation_intent.is_some());

    // 4. Commit installed
    repo.commit_installed(
        "custom_bench",
        "1.0.0",
        "macos-aarch64",
        Some("sha256:abc123"),
        "/path/to/custom_bench",
    )
    .unwrap();

    let enabled_after = repo.list_enabled_components().unwrap();
    assert!(enabled_after.contains(&"custom_bench".to_string()));

    let inventory_after = repo.list_inventory().unwrap();
    let active_custom = inventory_after
        .iter()
        .find(|r| r.component_id == "custom_bench")
        .unwrap();
    assert_eq!(active_custom.state, "installed");
    assert_eq!(
        active_custom.installed_path.as_deref(),
        Some("/path/to/custom_bench")
    );
    assert!(active_custom.activation_intent.is_none());
}

#[test]
fn test_local_discovery_auto_probe_commit() {
    let db = DbConnection::open_in_memory().unwrap();
    let repo = PackageRepository::new(db);

    repo.commit_installed(
        "quant",
        "0.2.0",
        "universal",
        Some("sha256:local_discovered_digest"),
        "/Users/mac/.custos/packages/quant/0.2.0",
    )
    .unwrap();

    let enabled = repo.list_enabled_components().unwrap();
    assert!(enabled.contains(&"quant".to_string()));

    let inventory = repo.list_inventory().unwrap();
    let quant_row = inventory
        .iter()
        .find(|r| r.component_id == "quant")
        .unwrap();
    assert_eq!(quant_row.state, "installed");
    assert_eq!(quant_row.version, "0.2.0");
    assert_eq!(quant_row.platform.as_deref(), Some("universal"));
    assert_eq!(
        quant_row.installed_path.as_deref(),
        Some("/Users/mac/.custos/packages/quant/0.2.0")
    );
}

#[test]
fn test_discovered_candidate_does_not_overwrite_disabled_pack() {
    let db = DbConnection::open_in_memory().unwrap();
    let repo = PackageRepository::new(db);

    repo.commit_installed(
        "quant",
        "0.2.0",
        "universal",
        Some("sha256:abc12345"),
        "/Users/mac/.custos/packages/quant/0.2.0",
    )
    .unwrap();

    assert!(repo
        .list_enabled_components()
        .unwrap()
        .contains(&"quant".to_string()));

    repo.disable("quant").unwrap();
    assert!(!repo
        .list_enabled_components()
        .unwrap()
        .contains(&"quant".to_string()));

    let registered = repo
        .register_discovered_candidate(
            "quant",
            "0.2.0",
            "universal",
            "sha256:abc12345",
            "/Users/mac/.custos/packages/quant/0.2.0",
        )
        .unwrap();

    assert!(!registered);
    assert!(!repo
        .list_enabled_components()
        .unwrap()
        .contains(&"quant".to_string()));

    repo.enable("quant").unwrap();
    assert!(repo
        .list_enabled_components()
        .unwrap()
        .contains(&"quant".to_string()));
}

#[test]
fn test_discovered_candidate_not_auto_admitted_as_installed() {
    let db = DbConnection::open_in_memory().unwrap();
    let repo = PackageRepository::new(db);

    let registered = repo
        .register_discovered_candidate(
            "unverified_plugin",
            "1.0.0",
            "universal",
            "sha256:discovered_hash",
            "/Users/mac/.custos/packages/unverified_plugin/1.0.0",
        )
        .unwrap();
    assert!(registered);

    let enabled = repo.list_enabled_components().unwrap();
    assert!(!enabled.contains(&"unverified_plugin".to_string()));

    let inventory = repo.list_inventory().unwrap();
    let row = inventory
        .iter()
        .find(|r| r.component_id == "unverified_plugin")
        .expect("row exists");
    assert_eq!(row.state, "discovered");
}

#[test]
fn test_has_usage_evidence_checks_workspaces_and_isolated_db() {
    let temp = tempfile::tempdir().unwrap();
    let db_path = temp.path().join("custos.db");
    let db = DbConnection::open(db_path.to_str().unwrap()).unwrap();
    let repo = PackageRepository::new(db.clone());

    assert!(repo.has_usage_evidence("assistant"));
    assert!(!repo.has_usage_evidence("coding"));
    assert!(!repo.has_usage_evidence("research"));
    assert!(!repo.has_usage_evidence("quant"));

    // Creating an isolated wb_research.sqlite serves as real profile usage evidence
    let wb_research = db.workbench_db_path("research").unwrap();
    std::fs::create_dir_all(wb_research.parent().unwrap()).unwrap();
    std::fs::write(&wb_research, b"sqlite").unwrap();
    assert!(repo.has_usage_evidence("research"));
    assert!(!repo.has_usage_evidence("coding"));
    assert!(!repo.has_usage_evidence("quant"));
}
