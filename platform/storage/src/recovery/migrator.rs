use rusqlite::{Connection, Result};

pub const CURRENT_SCHEMA_VERSION: i32 = 57;

pub fn run_migrations(conn: &Connection) -> Result<()> {
    let user_version: i32 = conn.query_row("PRAGMA user_version;", [], |row| row.get(0))?;
    if user_version == CURRENT_SCHEMA_VERSION {
        let sanity_tables: i64 = conn.query_row(
            "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name IN ('tasks', 'persona_rooms')",
            [],
            |row| row.get(0),
        )?;
        if sanity_tables == 2 {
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
    conn.execute_batch("PRAGMA user_version = 57;")?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn migrations_set_user_version_and_take_fast_path_unless_tables_missing() {
        let conn = Connection::open_in_memory().unwrap();
        run_migrations(&conn).unwrap();

        let ver: i32 = conn
            .query_row("PRAGMA user_version;", [], |r| r.get(0))
            .unwrap();
        assert_eq!(ver, CURRENT_SCHEMA_VERSION);

        // Fast-path re-entry succeeds quickly without error.
        let t0 = std::time::Instant::now();
        run_migrations(&conn).unwrap();
        assert!(t0.elapsed() < std::time::Duration::from_millis(50));

        // If user_version is spoofed on an empty DB without sanity tables, full migrations still run.
        let spoofed = Connection::open_in_memory().unwrap();
        spoofed.execute_batch("PRAGMA user_version = 57;").unwrap();
        run_migrations(&spoofed).unwrap();
        let tables: i64 = spoofed
            .query_row(
                "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name IN ('tasks', 'persona_rooms')",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(tables, 2);
    }
}
