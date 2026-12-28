use rusqlite::{Connection, Result};

pub const CURRENT_SCHEMA_VERSION: i32 = 78;

pub fn run_migrations(conn: &Connection) -> Result<()> {
    let user_version: i32 = conn.query_row("PRAGMA user_version;", [], |row| row.get(0))?;
    if user_version == CURRENT_SCHEMA_VERSION {
        let sanity_tables: i64 = conn.query_row(
            "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name IN ('tasks', 'persona_rooms', 'blackboard_artifacts', 'artifact_versions', 'artifact_kv_state', 'git_ship_intents', 'artifact_publication_receipts', 'artifact_version_high_watermarks')",
            [],
            |row| row.get(0),
        )?;
        if sanity_tables == 8 {
            return Ok(());
        }
    }

    let schema_core = include_str!("../../migrations/0001_core.sql");
    conn.execute_batch(schema_core)?;

    let schema_runtime = include_str!("../../migrations/0002_runtime.sql");
    conn.execute_batch(schema_runtime)?;

    let schema_authority = include_str!("../../migrations/0003_authority.sql");
    conn.execute_batch(schema_authority)?;

    let schema_usage = include_str!("../../migrations/0004_usage.sql");
    conn.execute_batch(schema_usage)?;

    let schema_evidence = include_str!("../../migrations/0005_evidence.sql");
    conn.execute_batch(schema_evidence)?;

    let schema_session = include_str!("../../migrations/0006_session_and_bridge.sql");
    conn.execute_batch(schema_session)?;

    let has_contract_column = conn
        .prepare("PRAGMA table_info(tasks)")?
        .query_map([], |row| row.get::<_, String>(1))?
        .collect::<Result<Vec<_>, _>>()?
        .iter()
        .any(|column| column == "contract_json");
    if !has_contract_column {
        conn.execute_batch(include_str!("../../migrations/0007_task_contract.sql"))?;
    }

    conn.execute_batch(include_str!("../../migrations/0008_task_events.sql"))?;
    conn.execute_batch(include_str!("../../migrations/0009_outbox_and_effects.sql"))?;
    conn.execute_batch(include_str!(
        "../../migrations/0010_harden_outbox_and_effects.sql"
    ))?;
    conn.execute_batch(include_str!(
        "../../migrations/0011_runs_and_worker_runs.sql"
    ))?;
    let has_run_version = conn
        .prepare("PRAGMA table_info(runs)")?
        .query_map([], |row| row.get::<_, String>(1))?
        .collect::<Result<Vec<_>, _>>()?
        .iter()
        .any(|column| column == "state_version");
    if !has_run_version {
        let transaction = conn.unchecked_transaction()?;
        transaction.execute_batch(include_str!("../../migrations/0040_run_state_versions.sql"))?;
        transaction.commit()?;
    }
    conn.execute_batch(include_str!("../../migrations/0012_decision_records.sql"))?;
    conn.execute_batch(include_str!("../../migrations/0013_workflow_revisions.sql"))?;
    conn.execute_batch(include_str!("../../migrations/0014_node_placements.sql"))?;
    conn.execute_batch(include_str!("../../migrations/0015_replan_records.sql"))?;
    conn.execute_batch(include_str!(
        "../../migrations/0016_execution_workspaces.sql"
    ))?;
    conn.execute_batch(include_str!("../../migrations/0019_providers_and_keys.sql"))?;
    conn.execute_batch(include_str!(
        "../../migrations/0024_browser_fleet_automation.sql"
    ))?;

    let existing_provider_cols = conn
        .prepare("PRAGMA table_info(providers_config)")?
        .query_map([], |row| row.get::<_, String>(1))?
        .collect::<Result<Vec<_>, _>>()?;

    if !existing_provider_cols.iter().any(|c| c == "default_model") {
        conn.execute(
            "ALTER TABLE providers_config ADD COLUMN default_model TEXT",
            [],
        )?;
    }
    if !existing_provider_cols.iter().any(|c| c == "context_window") {
        conn.execute(
            "ALTER TABLE providers_config ADD COLUMN context_window INTEGER",
            [],
        )?;
    }
    if !existing_provider_cols.iter().any(|c| c == "fast_mode") {
        conn.execute(
            "ALTER TABLE providers_config ADD COLUMN fast_mode INTEGER",
            [],
        )?;
    }

    conn.execute_batch(include_str!(
        "../../migrations/0025_provider_model_catalog.sql"
    ))?;

    conn.execute_batch(include_str!(
        "../../migrations/0026_provider_oauth_tokens.sql"
    ))?;

    conn.execute_batch(include_str!(
        "../../migrations/0027_dispatch_claims_and_fencing.sql"
    ))?;

    conn.execute_batch(include_str!(
        "../../migrations/0028_secure_provider_credentials.sql"
    ))?;
    conn.execute_batch(include_str!(
        "../../migrations/0029_provider_account_routing.sql"
    ))?;
    conn.execute_batch(include_str!("../../migrations/0031_daemon_settings.sql"))?;
    let catalog_columns = conn
        .prepare("PRAGMA table_info(provider_model_catalog)")?
        .query_map([], |row| row.get::<_, String>(1))?
        .collect::<Result<Vec<_>, _>>()?;
    if !catalog_columns
        .iter()
        .any(|column| column == "capabilities_json")
    {
        conn.execute_batch(include_str!(
            "../../migrations/0032_provider_model_capabilities.sql"
        ))?;
    }
    conn.execute_batch(include_str!("../../migrations/0033_local_models.sql"))?;
    conn.execute_batch(include_str!(
        "../../migrations/0034_local_model_load_profiles.sql"
    ))?;
    conn.execute_batch(include_str!("../../migrations/0036_command_ledger.sql"))?;
    let ledger_columns = conn
        .prepare("PRAGMA table_info(command_ledger)")?
        .query_map([], |row| row.get::<_, String>(1))?
        .collect::<Result<Vec<_>, _>>()?;
    if !ledger_columns.iter().any(|column| column == "state") {
        conn.execute_batch(include_str!("../../migrations/0037_command_ledger_v2.sql"))?;
    }
    conn.execute_batch(include_str!(
        "../../migrations/0038_experiment_attempts.sql"
    ))?;
    let outbox_columns = conn
        .prepare("PRAGMA table_info(outbox_entries)")?
        .query_map([], |row| row.get::<_, String>(1))?
        .collect::<Result<Vec<_>, _>>()?;
    if !outbox_columns.iter().any(|column| column == "payload_json") {
        conn.execute_batch(include_str!(
            "../../migrations/0039_outbox_dispatch_intent.sql"
        ))?;
    }
    conn.execute_batch(include_str!("../../migrations/0043_package_inventory.sql"))?;
    conn.execute_batch(include_str!(
        "../../migrations/0044_universal_resource_registry.sql"
    ))?;
    conn.execute_batch(include_str!(
        "../../migrations/0045_shared_capabilities.sql"
    ))?;
    conn.execute_batch(include_str!("../../migrations/0046_run_supervision.sql"))?;
    conn.execute_batch(include_str!("../../migrations/0047_memory_store.sql"))?;
    conn.execute_batch(include_str!("../../migrations/0048_mcp_servers.sql"))?;
    let worker_columns = conn
        .prepare("PRAGMA table_info(worker_runs)")?
        .query_map([], |row| row.get::<_, String>(1))?
        .collect::<Result<Vec<_>, _>>()?;
    if !worker_columns
        .iter()
        .any(|column| column == "provider_session_id")
    {
        conn.execute_batch(include_str!(
            "../../migrations/0049_worker_provider_session.sql"
        ))?;
    }
    conn.execute_batch(include_str!("../../migrations/0050_personas.sql"))?;
    let fact_columns = conn
        .prepare("PRAGMA table_info(memory_facts)")?
        .query_map([], |row| row.get::<_, String>(1))?
        .collect::<Result<Vec<_>, _>>()?;
    if !fact_columns.iter().any(|column| column == "persona_scope") {
        conn.execute_batch(
            "ALTER TABLE memory_facts ADD COLUMN persona_scope TEXT;
             CREATE INDEX IF NOT EXISTS idx_memory_facts_persona_scope
                 ON memory_facts (persona_scope, valid_to, recorded_at DESC);",
        )?;
    }
    let proposal_columns = conn
        .prepare("PRAGMA table_info(memory_fact_proposals)")?
        .query_map([], |row| row.get::<_, String>(1))?
        .collect::<Result<Vec<_>, _>>()?;
    if !proposal_columns
        .iter()
        .any(|column| column == "persona_scope")
    {
        conn.execute_batch("ALTER TABLE memory_fact_proposals ADD COLUMN persona_scope TEXT;")?;
    }
    conn.execute_batch(include_str!("../../migrations/0051_mobile_pairing.sql"))?;
    conn.execute_batch(include_str!(
        "../../migrations/0052_persona_superbot_runtime.sql"
    ))?;
    let grant_columns = conn
        .prepare("PRAGMA table_info(grants)")?
        .query_map([], |row| row.get::<_, String>(1))?
        .collect::<Result<Vec<_>, _>>()?;
    if !grant_columns.iter().any(|column| column == "grantee") {
        conn.execute_batch(
            "ALTER TABLE grants ADD COLUMN grantee TEXT NOT NULL DEFAULT '*';
             ALTER TABLE grants ADD COLUMN constraints_json TEXT NOT NULL DEFAULT '{}';",
        )?;
    }
    let persona_columns = conn
        .prepare("PRAGMA table_info(personas)")?
        .query_map([], |row| row.get::<_, String>(1))?
        .collect::<Result<Vec<_>, _>>()?;
    if !persona_columns.iter().any(|column| column == "role_tier") {
        conn.execute_batch(include_str!("../../migrations/0053_boss_and_bots.sql"))?;
    }
    conn.execute_batch(include_str!("../../migrations/0054_scale_indexes.sql"))?;
    let room_msg_columns = conn
        .prepare("PRAGMA table_info(persona_room_messages)")?
        .query_map([], |row| row.get::<_, String>(1))?
        .collect::<Result<Vec<_>, _>>()?;
    if !room_msg_columns
        .iter()
        .any(|column| column == "metadata_json")
    {
        let tx = conn.unchecked_transaction()?;
        tx.execute_batch(include_str!(
            "../../migrations/0055_persona_room_interactions.sql"
        ))?;
        tx.commit()?;
    }
    let pending_payload_columns = conn
        .prepare("PRAGMA table_info(persona_pending_payloads)")?
        .query_map([], |row| row.get::<_, String>(1))?
        .collect::<Result<Vec<_>, _>>()?;
    if !pending_payload_columns
        .iter()
        .any(|column| column == "workspace_id")
    {
        conn.execute_batch("ALTER TABLE persona_pending_payloads ADD COLUMN workspace_id TEXT;")?;
    }
    let room_columns = conn
        .prepare("PRAGMA table_info(persona_rooms)")?
        .query_map([], |row| row.get::<_, String>(1))?
        .collect::<Result<Vec<_>, _>>()?;
    if !room_columns
        .iter()
        .any(|column| column == "allow_bot_handoff")
    {
        let tx = conn.unchecked_transaction()?;
        tx.execute_batch(include_str!(
            "../../migrations/0056_persona_room_handoff.sql"
        ))?;
        tx.commit()?;
    }
    let persona_columns = conn
        .prepare("PRAGMA table_info(personas)")?
        .query_map([], |row| row.get::<_, String>(1))?
        .collect::<Result<Vec<_>, _>>()?;
    if !persona_columns
        .iter()
        .any(|column| column == "preferred_model")
    {
        conn.execute_batch("ALTER TABLE personas ADD COLUMN preferred_model TEXT;")?;
    }
    if !persona_columns
        .iter()
        .any(|column| column == "preferred_account_id")
    {
        conn.execute_batch("ALTER TABLE personas ADD COLUMN preferred_account_id TEXT;")?;
    }
    if !persona_columns
        .iter()
        .any(|column| column == "preferred_effort")
    {
        conn.execute_batch("ALTER TABLE personas ADD COLUMN preferred_effort TEXT;")?;
    }
    let room_columns_v2 = conn
        .prepare("PRAGMA table_info(persona_rooms)")?
        .query_map([], |row| row.get::<_, String>(1))?
        .collect::<Result<Vec<_>, _>>()?;
    if !room_columns_v2
        .iter()
        .any(|column| column == "workspace_id")
    {
        conn.execute_batch("ALTER TABLE persona_rooms ADD COLUMN workspace_id TEXT;")?;
    }
    if user_version < 58 {
        conn.execute_batch(include_str!(
            "../../migrations/0058_on_demand_workbench_isolation.sql"
        ))?;
    }
    if user_version < 59 {
        conn.execute_batch(include_str!(
            "../../migrations/0059_gateway_skills_archive_and_snapshots.sql"
        ))?;
    }
    if user_version < 60 {
        conn.execute_batch(include_str!(
            "../../migrations/0060_sovereign_scope_blackboard_and_cas.sql"
        ))?;
    }
    // Idempotent scope columns on `notes` and `session_file_snapshots`
    let note_cols = conn
        .prepare("PRAGMA table_info(notes)")?
        .query_map([], |row| row.get::<_, String>(1))?
        .collect::<Result<Vec<_>, _>>()?;
    if !note_cols.is_empty() {
        if !note_cols.iter().any(|c| c == "workspace_id") {
            conn.execute_batch("ALTER TABLE notes ADD COLUMN workspace_id TEXT;")?;
        }
        if !note_cols.iter().any(|c| c == "project_id") {
            conn.execute_batch("ALTER TABLE notes ADD COLUMN project_id TEXT;")?;
        }
        if !note_cols.iter().any(|c| c == "visibility") {
            conn.execute_batch(
                "ALTER TABLE notes ADD COLUMN visibility TEXT NOT NULL DEFAULT 'workspace';",
            )?;
        }
    }
    let snap_cols = conn
        .prepare("PRAGMA table_info(session_file_snapshots)")?
        .query_map([], |row| row.get::<_, String>(1))?
        .collect::<Result<Vec<_>, _>>()?;
    if !snap_cols.is_empty() && !snap_cols.iter().any(|c| c == "run_id") {
        conn.execute_batch("ALTER TABLE session_file_snapshots ADD COLUMN run_id TEXT;")?;
    }
    let lmp_cols = conn
        .prepare("PRAGMA table_info(local_model_load_profiles)")?
        .query_map([], |row| row.get::<_, String>(1))?
        .collect::<Result<Vec<_>, _>>()?;
    if !lmp_cols.is_empty() {
        for (col, ddl) in [
            (
                "kv_cache_quant",
                "ALTER TABLE local_model_load_profiles ADD COLUMN kv_cache_quant TEXT;",
            ),
            (
                "speculative_mode",
                "ALTER TABLE local_model_load_profiles ADD COLUMN speculative_mode TEXT;",
            ),
            (
                "vision_enabled",
                "ALTER TABLE local_model_load_profiles ADD COLUMN vision_enabled INTEGER;",
            ),
        ] {
            if !lmp_cols.iter().any(|c| c == col) {
                conn.execute_batch(ddl)?;
            }
        }
    }
    if user_version < 62 {
        conn.execute_batch(include_str!("../../migrations/0061_artifact_versions.sql"))?;
    }
    if user_version < 63 {
        conn.execute_batch(include_str!("../../migrations/0062_artifact_kv_state.sql"))?;
    }
    if user_version < 64 {
        let mut gkey_cols = Vec::new();
        {
            let mut stmt = conn.prepare("PRAGMA table_info(gateway_api_keys);")?;
            let rows = stmt.query_map([], |row| row.get::<_, String>(1))?;
            for name in rows.flatten() {
                gkey_cols.push(name);
            }
        }
        if !gkey_cols.is_empty() && !gkey_cols.iter().any(|c| c == "run_budget_tokens") {
            conn.execute_batch(include_str!("../../migrations/0063_gateway_key_budget.sql"))?;
        }
    }
    if user_version < 65 {
        let attempt_cols: Vec<String> = conn
            .prepare("PRAGMA table_info(experiment_attempts)")?
            .query_map([], |r| r.get(1))?
            .collect::<Result<Vec<_>, _>>()?;
        if !attempt_cols.is_empty() && !attempt_cols.iter().any(|c| c == "source_digest") {
            conn.execute_batch(include_str!(
                "../../migrations/0064_experiment_provenance_and_signals.sql"
            ))?;
        }
    }
    if user_version < 66 {
        let flag_cols: Vec<String> = conn
            .prepare("PRAGMA table_info(experiment_attention_flags)")?
            .query_map([], |r| r.get(1))?
            .collect::<Result<Vec<_>, _>>()?;
        if !flag_cols.is_empty() && !flag_cols.iter().any(|c| c == "settlement") {
            conn.execute_batch(include_str!(
                "../../migrations/0065_causal_blame_and_keeper.sql"
            ))?;
        }
    }
    if user_version < 67 {
        let blame_cols: Vec<String> = conn
            .prepare("PRAGMA table_info(causal_blame_hunks)")?
            .query_map([], |r| r.get(1))?
            .collect::<Result<Vec<_>, _>>()?;
        if !blame_cols.is_empty() && !blame_cols.iter().any(|c| c == "actor_kind") {
            conn.execute_batch(include_str!(
                "../../migrations/0066_review_subthreads_and_blame_chain.sql"
            ))?;
        }
    }
    if user_version < 68 {
        let col_cols: Vec<String> = conn
            .prepare("PRAGMA table_info(attempt_collections)")?
            .query_map([], |r| r.get(1))?
            .collect::<Result<Vec<_>, _>>()?;
        if !col_cols.is_empty() && !col_cols.iter().any(|c| c == "workbench_lens") {
            conn.execute_batch(include_str!(
                "../../migrations/0067_attempt_collections_metadata.sql"
            ))?;
        }
    }
    if user_version < 69 {
        let permit_cols: Vec<String> = conn
            .prepare("PRAGMA table_info(permits)")?
            .query_map([], |r| r.get(1))?
            .collect::<Result<Vec<_>, _>>()?;
        if !permit_cols.is_empty() && !permit_cols.iter().any(|c| c == "arguments_digest") {
            conn.execute_batch(include_str!(
                "../../migrations/0068_permit_arguments_digest.sql"
            ))?;
        }
    }
    if user_version < 70 {
        conn.execute_batch(include_str!("../../migrations/0069_drop_legacy_tables.sql"))?;
    }
    if user_version < 71 {
        conn.execute_batch(include_str!("../../migrations/0070_continuity.sql"))?;
    }
    if user_version < 72 {
        conn.execute_batch(include_str!(
            "../../migrations/0071_cas_publication_intents.sql"
        ))?;
    }
    if user_version < 73 {
        conn.execute_batch(include_str!("../../migrations/0072_git_ship_intents.sql"))?;
    }
    let has_artifact_publication_receipts: bool = conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'artifact_publication_receipts')",
        [],
        |row| row.get(0),
    )?;
    if user_version < 74 || !has_artifact_publication_receipts {
        conn.execute_batch(include_str!(
            "../../migrations/0073_artifact_publication_receipts.sql"
        ))?;
    }
    if user_version < 75 {
        conn.execute_batch(include_str!(
            "../../migrations/0074_global_authority_grants.sql"
        ))?;
    }
    if user_version < 76 {
        let git_ship_columns: Vec<String> = conn
            .prepare("PRAGMA table_info(git_ship_intents)")?
            .query_map([], |row| row.get(1))?
            .collect::<Result<Vec<_>, _>>()?;
        if !git_ship_columns.is_empty()
            && !git_ship_columns
                .iter()
                .any(|column| column == "expected_tree_oid")
        {
            conn.execute_batch(include_str!("../../migrations/0075_git_ship_tree_pin.sql"))?;
        }
    }
    let has_evaluator_registry: bool = conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'corpus_evaluator_registry')",
        [],
        |row| row.get(0),
    )?;
    if user_version < 77 || !has_evaluator_registry {
        conn.execute_batch(include_str!(
            "../../migrations/0076_corpus_evaluator_registry.sql"
        ))?;
    }
    let task_cols: Vec<String> = conn
        .prepare("PRAGMA table_info(tasks)")?
        .query_map([], |row| row.get(1))?
        .collect::<Result<Vec<_>, _>>()?;
    if !task_cols.is_empty() {
        for (col, ddl) in [
            (
                "state_version",
                "ALTER TABLE tasks ADD COLUMN state_version INTEGER NOT NULL DEFAULT 0;",
            ),
            (
                "active_revision_json",
                "ALTER TABLE tasks ADD COLUMN active_revision_json TEXT;",
            ),
            (
                "revision_history_json",
                "ALTER TABLE tasks ADD COLUMN revision_history_json TEXT NOT NULL DEFAULT '[]';",
            ),
            (
                "active_contract_revision_json",
                "ALTER TABLE tasks ADD COLUMN active_contract_revision_json TEXT;",
            ),
        ] {
            if !task_cols.iter().any(|c| c == col) {
                conn.execute_batch(ddl)?;
            }
        }
    }
    let has_artifact_watermarks: bool = conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'artifact_version_high_watermarks')",
        [],
        |row| row.get(0),
    )?;
    if user_version < 78 || !has_artifact_watermarks {
        conn.execute_batch(include_str!(
            "../../migrations/0077_s0_durability_integrity.sql"
        ))?;
    }
    conn.execute_batch("PRAGMA user_version = 78;")?;
    Ok(())
}

#[cfg(test)]
#[path = "migrator_tests.rs"]
mod tests;
