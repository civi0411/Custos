use crate::connection::DbConnection;
use custos_contracts::DomainError;
use rusqlite::{params, OptionalExtension, TransactionBehavior};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GitShipIntent {
    pub intent_id: String,
    pub payload_digest: String,
    pub workspace_root: String,
    pub expected_head_oid: String,
    pub expected_tree_oid: Option<String>,
    pub commit_message: String,
    pub note_payload: String,
    pub commit_oid: Option<String>,
    pub state: String,
}

#[derive(Clone)]
pub struct GitShipRepository {
    db: DbConnection,
}

impl GitShipRepository {
    pub fn new(db: DbConnection) -> Self {
        Self { db }
    }

    pub fn begin(&self, intent: &GitShipIntent) -> Result<GitShipIntent, DomainError> {
        let mut conn = self.db.lock()?;
        let tx = conn
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(|error| {
                DomainError::Validation(format!("Failed to begin Git Ship intent: {error}"))
            })?;
        tx.execute(
            "INSERT INTO git_ship_intents
             (intent_id, payload_digest, workspace_root, expected_head_oid, expected_tree_oid, commit_message,
              note_payload, commit_oid, state, last_error, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, NULL, 'prepared', NULL, unixepoch(), unixepoch())
             ON CONFLICT(intent_id) DO NOTHING",
            params![
                intent.intent_id,
                intent.payload_digest,
                intent.workspace_root,
                intent.expected_head_oid,
                intent.expected_tree_oid,
                intent.commit_message,
                intent.note_payload,
            ],
        )
        .map_err(|error| {
            DomainError::Validation(format!("Failed to persist Git Ship intent: {error}"))
        })?;
        let stored = read_intent(&tx, &intent.intent_id)?.ok_or_else(|| {
            DomainError::Conflict(format!("Git Ship intent {} disappeared", intent.intent_id))
        })?;
        if stored.payload_digest != intent.payload_digest
            || stored.workspace_root != intent.workspace_root
            || stored.expected_head_oid != intent.expected_head_oid
            || stored.expected_tree_oid != intent.expected_tree_oid
            || stored.commit_message != intent.commit_message
        {
            return Err(DomainError::Conflict(format!(
                "Git Ship intent {} was reused with different reviewed content",
                intent.intent_id
            )));
        }
        tx.commit().map_err(|error| {
            DomainError::Validation(format!("Failed to commit Git Ship intent: {error}"))
        })?;
        Ok(stored)
    }

    pub fn get(&self, intent_id: &str) -> Result<Option<GitShipIntent>, DomainError> {
        let conn = self.db.lock()?;
        read_intent(&conn, intent_id)
    }

    pub fn list_incomplete(&self) -> Result<Vec<GitShipIntent>, DomainError> {
        let conn = self.db.lock()?;
        let mut statement = conn
            .prepare(
                "SELECT intent_id, payload_digest, workspace_root, expected_head_oid, expected_tree_oid,
                        commit_message, note_payload, commit_oid, state
                 FROM git_ship_intents WHERE state IN ('prepared', 'committed')
                 ORDER BY created_at, intent_id",
            )
            .map_err(|error| {
                DomainError::Validation(format!("Failed to prepare Git Ship recovery: {error}"))
            })?;
        let rows = statement
            .query_map([], |row| {
                Ok(GitShipIntent {
                    intent_id: row.get(0)?,
                    payload_digest: row.get(1)?,
                    workspace_root: row.get(2)?,
                    expected_head_oid: row.get(3)?,
                    expected_tree_oid: row.get(4)?,
                    commit_message: row.get(5)?,
                    note_payload: row.get(6)?,
                    commit_oid: row.get(7)?,
                    state: row.get(8)?,
                })
            })
            .map_err(|error| {
                DomainError::Validation(format!("Failed to query Git Ship recovery: {error}"))
            })?;
        rows.collect::<Result<Vec<_>, _>>().map_err(|error| {
            DomainError::Validation(format!("Failed to decode Git Ship recovery: {error}"))
        })
    }

    pub fn record_commit(&self, intent_id: &str, commit_oid: &str) -> Result<(), DomainError> {
        let conn = self.db.lock()?;
        let updated = conn
            .execute(
                "UPDATE git_ship_intents
                 SET commit_oid = ?2, state = 'committed', last_error = NULL, updated_at = unixepoch()
                 WHERE intent_id = ?1 AND state IN ('prepared', 'committed')
                   AND (commit_oid IS NULL OR commit_oid = ?2)",
                params![intent_id, commit_oid],
            )
            .map_err(|error| DomainError::Validation(format!("Failed to record shipped commit: {error}")))?;
        if updated != 1 {
            return Err(DomainError::Conflict(format!(
                "Git Ship intent {intent_id} is missing, completed, or bound to another commit"
            )));
        }
        Ok(())
    }

    pub fn mark_completed(&self, intent_id: &str, commit_oid: &str) -> Result<(), DomainError> {
        let conn = self.db.lock()?;
        let updated = conn
            .execute(
                "UPDATE git_ship_intents
                 SET state = 'completed', last_error = NULL, updated_at = unixepoch()
                 WHERE intent_id = ?1 AND commit_oid = ?2 AND state IN ('committed', 'completed')",
                params![intent_id, commit_oid],
            )
            .map_err(|error| {
                DomainError::Validation(format!("Failed to complete Git Ship intent: {error}"))
            })?;
        if updated != 1 {
            return Err(DomainError::Conflict(format!(
                "Git Ship intent {intent_id} is not committed as {commit_oid}"
            )));
        }
        Ok(())
    }

    pub fn record_error(&self, intent_id: &str, detail: &str) -> Result<(), DomainError> {
        let conn = self.db.lock()?;
        conn.execute(
            "UPDATE git_ship_intents SET last_error = ?2, updated_at = unixepoch() WHERE intent_id = ?1 AND state != 'completed'",
            params![intent_id, detail],
        )
        .map_err(|error| DomainError::Validation(format!("Failed to record Git Ship reconciliation state: {error}")))?;
        Ok(())
    }
}

fn read_intent(
    conn: &rusqlite::Connection,
    intent_id: &str,
) -> Result<Option<GitShipIntent>, DomainError> {
    conn.query_row(
        "SELECT intent_id, payload_digest, workspace_root, expected_head_oid, expected_tree_oid, commit_message,
                note_payload, commit_oid, state
         FROM git_ship_intents WHERE intent_id = ?1",
        params![intent_id],
        |row| {
            Ok(GitShipIntent {
                intent_id: row.get(0)?,
                payload_digest: row.get(1)?,
                workspace_root: row.get(2)?,
                expected_head_oid: row.get(3)?,
                expected_tree_oid: row.get(4)?,
                commit_message: row.get(5)?,
                note_payload: row.get(6)?,
                commit_oid: row.get(7)?,
                state: row.get(8)?,
            })
        },
    )
    .optional()
    .map_err(|error| DomainError::Validation(format!("Failed to read Git Ship intent: {error}")))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::store::SqliteTaskStore;

    fn intent(id: &str, digest: &str) -> GitShipIntent {
        GitShipIntent {
            intent_id: id.into(),
            payload_digest: digest.into(),
            workspace_root: "/repo".into(),
            expected_head_oid: "base".into(),
            expected_tree_oid: Some("tree".into()),
            commit_message: "Ship".into(),
            note_payload: "{}".into(),
            commit_oid: None,
            state: "prepared".into(),
        }
    }

    #[test]
    fn git_ship_intent_is_idempotent_and_fences_payload_reuse() {
        let store = SqliteTaskStore::new_in_memory().unwrap();
        let repo = GitShipRepository::new(store.db().clone());
        assert_eq!(
            repo.begin(&intent("ship-1", "sha256:a")).unwrap().state,
            "prepared"
        );
        assert_eq!(
            repo.begin(&intent("ship-1", "sha256:a")).unwrap().state,
            "prepared"
        );
        assert!(repo.begin(&intent("ship-1", "sha256:b")).is_err());

        repo.record_commit("ship-1", "commit-1").unwrap();
        repo.mark_completed("ship-1", "commit-1").unwrap();
        assert_eq!(repo.get("ship-1").unwrap().unwrap().state, "completed");
        assert!(repo.record_commit("ship-1", "commit-2").is_err());
    }
}
