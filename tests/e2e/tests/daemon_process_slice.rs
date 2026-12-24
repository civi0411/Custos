//! Real Daemon Process-Level Integration & Crash Recovery Slice
//!
//! Reorganized into clear thematic test modules:
//! 1. `task_lifecycle_and_invariants`: Local API task creation, epoch transitions, direct advance rejection, and proof-closure completion.
//! 2. `interactive_session_and_journal`: Session creation, dialogue journaling, task attachment, and steering injection.
//! 3. `process_crash_recovery_resilience`: Process-level SIGKILL/restart against SQLite, state durability, and post-recovery operations.

use custos_contracts::{SessionStatus, Task, TaskStatus};
use custos_sdk::local_api::{LocalApiClient, ProcessTransport};
use std::path::PathBuf;

fn resolve_daemon_binary() -> PathBuf {
    if let Ok(p) = std::env::var("CARGO_BIN_EXE_custos-daemon") {
        let p = PathBuf::from(p);
        if p.is_file() {
            return p;
        }
    }
    if let Ok(current) = std::env::current_exe() {
        let mut dir = current.parent();
        while let Some(d) = dir {
            for bin_name in &["custos-daemon", "custos-daemon.exe"] {
                let candidate = d.join(bin_name);
                if candidate.is_file() {
                    return candidate;
                }
                let in_debug = d.join("debug").join(bin_name);
                if in_debug.is_file() {
                    return in_debug;
                }
                let in_target_debug = d.join("target").join("debug").join(bin_name);
                if in_target_debug.is_file() {
                    return in_target_debug;
                }
            }
            dir = d.parent();
        }
    }
    for candidate_str in &[
        "target/debug/custos-daemon",
        "../../target/debug/custos-daemon",
        "../../../target/debug/custos-daemon",
    ] {
        let p = PathBuf::from(candidate_str);
        if p.is_file() {
            return p;
        }
    }
    PathBuf::from("target/debug/custos-daemon")
}

fn spawn_daemon_client(db_path: &str) -> LocalApiClient {
    let daemon_bin = resolve_daemon_binary();
    assert!(
        daemon_bin.exists(),
        "custos-daemon binary must exist at {:?}",
        daemon_bin
    );
    let transport = ProcessTransport::spawn(daemon_bin.to_str().unwrap(), Some(db_path))
        .expect("Failed to launch custos-daemon process");
    LocalApiClient::new(Box::new(transport))
}

// =========================================================================
// THEME 1: Task Lifecycle & Proof-Closure Invariants
// =========================================================================
mod task_lifecycle_and_invariants {
    use super::*;

    #[tokio::test]
    async fn test_task_lifecycle_and_proof_closure_enforcement() {
        let temp_dir = tempfile::tempdir().unwrap();
        let db_path = temp_dir.path().join("daemon_task.db");

        let client = spawn_daemon_client(db_path.to_str().unwrap());

        // 1. Create Task via Local API
        let task: Task = client
            .create_task(
                "p1_create",
                "Daemon Process E2E Task",
                None,
                Some(serde_json::json!({"e2e": true})),
            )
            .await
            .expect("CreateTask must succeed");
        assert_eq!(task.status, TaskStatus::Draft);
        assert_eq!(task.epoch, 0);

        // 2. Advance to Queued -> Running
        let queued = client
            .advance_task("p1_queue", &task.id, TaskStatus::Queued)
            .await
            .unwrap();
        assert_eq!(queued.status, TaskStatus::Queued);
        assert_eq!(queued.epoch, 1);

        let running = client
            .advance_task("p1_run", &task.id, TaskStatus::Running)
            .await
            .unwrap();
        assert_eq!(running.status, TaskStatus::Running);
        assert_eq!(running.epoch, 2);

        // 3. Invariant: Advancing directly to Succeeded must be REJECTED
        let bad_advance = client
            .advance_task("p1_bad", &task.id, TaskStatus::Succeeded)
            .await;
        assert!(
            bad_advance.is_err(),
            "Direct advance to Succeeded must be rejected"
        );
        assert!(bad_advance
            .unwrap_err()
            .contains("Cannot advance directly to Succeeded"));

        // 4. Complete Task via v1.tasks.complete
        let completed = client
            .complete_task("p1_comp", &task.id, Some("Task payload verified".into()))
            .await
            .unwrap();
        assert_eq!(completed.status, TaskStatus::Succeeded);
        assert_eq!(completed.epoch, 3);

        let fetched = client.get_task("p1_get", &task.id).await.unwrap();
        assert_eq!(fetched.status, TaskStatus::Succeeded);
    }
}

// =========================================================================
// THEME 2: Interactive Session, Journaling & Task Steering
// =========================================================================
mod interactive_session_and_journal {
    use super::*;

    #[tokio::test]
    async fn test_interactive_session_and_steering_journal() {
        let temp_dir = tempfile::tempdir().unwrap();
        let db_path = temp_dir.path().join("daemon_sess.db");

        let client = spawn_daemon_client(db_path.to_str().unwrap());

        let task = client
            .create_task("p2_t", "Steer Target Task", None, None)
            .await
            .unwrap();
        let session = client
            .create_session("p2_s", Some("assisted"))
            .await
            .unwrap();
        assert_eq!(session.status, SessionStatus::Active);
        let session_id = session.id.0.clone();

        client
            .append_session_message(
                "m1",
                &session_id,
                "user",
                "I want to refactor the database layer",
            )
            .await
            .unwrap();
        client
            .append_session_message(
                "m2",
                &session_id,
                "assistant",
                "Sure, I can help analyze that",
            )
            .await
            .unwrap();
        client
            .attach_session("att", &session_id, &task.id)
            .await
            .unwrap();

        let steer_res = client
            .steer_session(
                "st",
                &session_id,
                &task.id,
                "Prioritize SQLite WAL checkpoints",
            )
            .await
            .unwrap();
        assert_eq!(
            steer_res.get("accepted").and_then(|v| v.as_bool()),
            Some(true)
        );

        let journal = client.get_session_journal("j", &session_id).await.unwrap();
        assert_eq!(journal.len(), 3);
        assert_eq!(journal[0].entry_type, "user_message");
        assert_eq!(journal[1].entry_type, "assistant_message");
        assert!(journal[2].entry_data.contains("[STEER TASK"));
    }
}

// =========================================================================
// THEME 3: Process Crash Recovery & Multi-Instance Durability
// =========================================================================
mod process_crash_recovery_resilience {
    use super::*;

    #[tokio::test]
    async fn research_sources_remain_owned_by_their_daemon_profile() {
        use serde_json::{json, Value};

        async fn request(client: &LocalApiClient, id: &str, method: &str, params: Value) -> Value {
            let request = json!({ "id": id, "method": method, "params": params });
            let response: Value =
                serde_json::from_str(&client.dispatch_raw(&request.to_string()).await).unwrap();
            assert!(response["error"].is_null(), "{method}: {response}");
            response["result"].clone()
        }

        let sandbox = tempfile::tempdir().unwrap();
        let db_a = sandbox.path().join("research-a/custos.db");
        let db_b = sandbox.path().join("research-b/custos.db");
        let profile_a = spawn_daemon_client(db_a.to_str().unwrap());
        let profile_b = spawn_daemon_client(db_b.to_str().unwrap());

        for (client, title) in [
            (&profile_a, "Profile A source"),
            (&profile_b, "Profile B source"),
        ] {
            request(
                client,
                "enable",
                "packages.enable",
                json!({ "component_id": "research" }),
            )
            .await;
            let result = request(
                client,
                "save",
                "v1.research.sources.save",
                json!({
                    "id": "shared-source-id",
                    "source_type": "paper",
                    "title": title,
                    "authors": [],
                    "content_hash": "fixture",
                    "verified": false,
                    "created_at": 1700000000
                }),
            )
            .await;
            assert_eq!(result["saved"], true);
        }

        let assert_sources = |sources: Value, title: &str| {
            let sources = sources.as_array().unwrap();
            assert_eq!(sources.len(), 1);
            assert_eq!(sources[0]["id"], "shared-source-id");
            assert_eq!(sources[0]["title"], title);
        };
        assert_sources(
            request(&profile_a, "list-a", "v1.research.sources.list", json!({})).await,
            "Profile A source",
        );
        assert_sources(
            request(&profile_b, "list-b", "v1.research.sources.list", json!({})).await,
            "Profile B source",
        );

        let export = sandbox.path().join("export");
        let manifest = request(
            &profile_a,
            "export-a",
            "v1.system.backup.export",
            json!({ "destination_dir": export }),
        )
        .await;
        assert!(manifest["files"].as_array().unwrap().iter().any(|file| {
            file["file"] == "wb_research.sqlite" && file["workbench_id"] == "research"
        }));

        drop(profile_a);
        let reopened = spawn_daemon_client(db_a.to_str().unwrap());
        assert_sources(
            request(
                &reopened,
                "list-reopened",
                "v1.research.sources.list",
                json!({}),
            )
            .await,
            "Profile A source",
        );

        let restored_profile = sandbox.path().join("restored");
        std::fs::create_dir_all(restored_profile.join("workbenches")).unwrap();
        let restored_db = restored_profile.join("custos.db");
        std::fs::copy(export.join("custos.db"), &restored_db).unwrap();
        std::fs::copy(
            export.join("wb_research.sqlite"),
            restored_profile.join("workbenches/wb_research.sqlite"),
        )
        .unwrap();
        let restored = spawn_daemon_client(restored_db.to_str().unwrap());
        assert_sources(
            request(
                &restored,
                "list-restored",
                "v1.research.sources.list",
                json!({}),
            )
            .await,
            "Profile A source",
        );
    }

    #[tokio::test]
    async fn verified_core_snapshot_reopens_through_a_restored_daemon_profile() {
        let sandbox = tempfile::tempdir().unwrap();
        let source_db = sandbox.path().join("source-profile/custos.db");
        let restored_db = sandbox.path().join("restored-profile/custos.db");
        let task_id;
        let grant_id;

        {
            let client = spawn_daemon_client(source_db.to_str().unwrap());
            let task = client
                .create_task(
                    "restore-profile-create",
                    "Restored profile task",
                    None,
                    None,
                )
                .await
                .unwrap();
            task_id = task.id;

            let response: serde_json::Value = serde_json::from_str(
                &client
                    .dispatch_raw(
                        r#"{"id":"restore-grant-create","method":"v1.authority.grants.create","params":{"task_id":"global","grantee":"restore-profile-agent","capability":"workspace.read","constraints":{"target":"/repo"},"ttl_seconds":3600}}"#,
                    )
                    .await,
            )
            .unwrap();
            assert!(response["error"].is_null(), "{response}");
            grant_id = response["result"]["grant"]["id"]
                .as_str()
                .expect("grant ID")
                .to_owned();
        }

        // Create an online SQLite snapshot after the source daemon has stopped, then use that
        // independently verified file as the database of a fresh daemon process.
        let source =
            custos_storage::connection::DbConnection::open(source_db.to_str().unwrap()).unwrap();
        source.backup_to_file(&restored_db).unwrap();
        drop(source);

        let restored = spawn_daemon_client(restored_db.to_str().unwrap());
        let task = restored
            .get_task("restore-profile-read", &task_id)
            .await
            .unwrap();
        assert_eq!(task.id, task_id);
        assert_eq!(task.title, "Restored profile task");
        let grants: serde_json::Value = serde_json::from_str(
            &restored
                .dispatch_raw(
                    r#"{"id":"restore-grant-read","method":"v1.authority.grants.list","params":{}}"#,
                )
                .await,
        )
        .unwrap();
        assert!(grants["error"].is_null(), "{grants}");
        assert!(grants["result"]["grants"]
            .as_array()
            .unwrap()
            .iter()
            .any(|grant| grant["id"] == grant_id));
    }

    #[tokio::test]
    async fn authority_grants_are_durable_and_isolated_between_daemon_profiles() {
        let sandbox = tempfile::tempdir().unwrap();
        let profile_a_db = sandbox.path().join("profile-a/custos.db");
        let profile_b_db = sandbox.path().join("profile-b/custos.db");
        let grant_id;

        {
            let profile_a = spawn_daemon_client(profile_a_db.to_str().unwrap());
            let response: serde_json::Value = serde_json::from_str(
                &profile_a
                    .dispatch_raw(
                        r#"{"id":"grant-create","method":"v1.authority.grants.create","params":{"task_id":"global","grantee":"agent-profile-a","capability":"workspace.write","constraints":{"target":"/repo"},"ttl_seconds":3600}}"#,
                    )
                    .await,
            )
            .unwrap();
            assert!(response["error"].is_null(), "{response}");
            grant_id = response["result"]["grant"]["id"]
                .as_str()
                .expect("grant ID")
                .to_owned();
            let response_a_list: serde_json::Value = serde_json::from_str(
                &profile_a
                    .dispatch_raw(
                        r#"{"id":"grant-list-a","method":"v1.authority.grants.list","params":{}}"#,
                    )
                    .await,
            )
            .unwrap();
            assert!(response_a_list["error"].is_null(), "{response_a_list}");
            assert!(response_a_list["result"]["grants"]
                .as_array()
                .unwrap()
                .iter()
                .any(|grant| grant["id"] == grant_id));

            let profile_b = spawn_daemon_client(profile_b_db.to_str().unwrap());
            let response: serde_json::Value = serde_json::from_str(
                &profile_b
                    .dispatch_raw(
                        r#"{"id":"grant-list-b","method":"v1.authority.grants.list","params":{}}"#,
                    )
                    .await,
            )
            .unwrap();
            assert!(response["error"].is_null(), "{response}");
            assert!(!response["result"]["grants"]
                .as_array()
                .unwrap()
                .iter()
                .any(|grant| grant["id"] == grant_id));
        }

        let restored_profile_a = spawn_daemon_client(profile_a_db.to_str().unwrap());
        let response: serde_json::Value = serde_json::from_str(
            &restored_profile_a
                .dispatch_raw(
                    r#"{"id":"grant-list-a-restarted","method":"v1.authority.grants.list","params":{}}"#,
                )
                .await,
        )
        .unwrap();
        assert!(response["error"].is_null(), "{response}");
        assert!(response["result"]["grants"]
            .as_array()
            .unwrap()
            .iter()
            .any(|grant| grant["id"] == grant_id));
        let revoke_response: serde_json::Value = serde_json::from_str(
            &restored_profile_a
                .dispatch_raw(&format!(
                    r#"{{"id":"grant-revoke","method":"v1.authority.grants.revoke","params":{{"id":"{grant_id}"}}}}"#
                ))
                .await,
        )
        .unwrap();
        assert!(revoke_response["error"].is_null(), "{revoke_response}");
        assert_eq!(revoke_response["result"]["revoked"], true);
        drop(restored_profile_a);

        let reopened_profile_a = spawn_daemon_client(profile_a_db.to_str().unwrap());
        let response: serde_json::Value = serde_json::from_str(
            &reopened_profile_a
                .dispatch_raw(
                    r#"{"id":"grant-list-a-revoked","method":"v1.authority.grants.list","params":{}}"#,
                )
                .await,
        )
        .unwrap();
        assert!(response["error"].is_null(), "{response}");
        assert!(!response["result"]["grants"]
            .as_array()
            .unwrap()
            .iter()
            .any(|grant| grant["id"] == grant_id));
    }

    #[tokio::test]
    async fn test_daemon_process_kill_and_restart_recovery() {
        let temp_dir = tempfile::tempdir().unwrap();
        let db_path = temp_dir.path().join("daemon_crash.db");
        let db_path_str = db_path.to_str().unwrap();

        let task_id: String;
        let session_id_str: String;

        // --- Process Instance 1 ---
        {
            let client = spawn_daemon_client(db_path_str);
            let task = client
                .create_task("p1_t", "Persistent Task", None, None)
                .await
                .unwrap();
            task_id = task.id.clone();

            client
                .advance_task("p1_q", &task_id, TaskStatus::Queued)
                .await
                .unwrap();
            client
                .advance_task("p1_r", &task_id, TaskStatus::Running)
                .await
                .unwrap();
            client
                .complete_task("p1_c", &task_id, Some("Closed".into()))
                .await
                .unwrap();

            let session = client
                .create_session("p1_s", Some("assisted"))
                .await
                .unwrap();
            session_id_str = session.id.0.clone();
            client
                .append_session_message("p1_m", &session_id_str, "user", "Message before reboot")
                .await
                .unwrap();
            client
                .attach_session("p1_att", &session_id_str, &task_id)
                .await
                .unwrap();
            // Daemon 1 terminates here when dropped
        }

        // --- Process Instance 2 (Reboot) ---
        {
            let client2 = spawn_daemon_client(db_path_str);

            // 1. Recover Task
            let recovered_task = client2.get_task("p2_t", &task_id).await.unwrap();
            assert_eq!(recovered_task.id, task_id);
            assert_eq!(recovered_task.status, TaskStatus::Succeeded);
            assert_eq!(recovered_task.epoch, 3);

            // 2. Recover Session & Journal
            let session_list = client2.list_sessions("p2_sl").await.unwrap();
            assert!(
                session_list.iter().any(|s| s.id.0 == session_id_str),
                "Session {session_id_str} must be recovered after reboot"
            );
            let journal = client2
                .get_session_journal("p2_j", &session_id_str)
                .await
                .unwrap();
            assert_eq!(journal.len(), 1);
            assert_eq!(journal[0].entry_data, "Message before reboot");

            // 3. Continue Session Operations Post-Crash
            client2
                .append_session_message("p2_m2", &session_id_str, "user", "Message after reboot")
                .await
                .unwrap();
            let journal_after = client2
                .get_session_journal("p2_ja", &session_id_str)
                .await
                .unwrap();
            assert_eq!(journal_after.len(), 2);

            // 4. Create New Task Post-Recovery
            let new_task = client2
                .create_task("p2_new", "Post-Recovery Task", None, None)
                .await
                .unwrap();
            assert_eq!(new_task.title, "Post-Recovery Task");

            let all_tasks = client2.list_tasks("p2_all").await.unwrap();
            assert!(all_tasks.iter().any(|t| t.id == task_id));
            assert!(all_tasks.iter().any(|t| t.id == new_task.id));
        }
    }
}
