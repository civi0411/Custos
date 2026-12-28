//! Atomic immutable artifact version allocation and CAS lineage pinning.

use super::artifact_versions::insert_artifact_version_row;
use crate::repositories::sovereign_spine::SovereignSpineRepository;
use custos_contracts::{ArtifactVersionRecord, DomainError};
use rusqlite::{params, OptionalExtension, Transaction, TransactionBehavior};
use std::path::PathBuf;

impl SovereignSpineRepository {
    /// Records a durable CAS write intent before the content-addressed bytes are materialized.
    pub fn begin_cas_publication(
        &self,
        publication_id: &str,
        sha256: &str,
        size_bytes: u64,
    ) -> Result<(), DomainError> {
        if publication_id.trim().is_empty()
            || sha256.len() != 64
            || !sha256.bytes().all(|byte| byte.is_ascii_hexdigit())
        {
            return Err(DomainError::Validation(
                "CAS publication requires a stable ID and a SHA-256 digest".into(),
            ));
        }
        let size_bytes = i64::try_from(size_bytes).map_err(|_| {
            DomainError::Validation("CAS publication size exceeds SQLite integer range".into())
        })?;
        let mut conn = self.db.lock()?;
        let tx = conn
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(|error| {
                DomainError::Validation(format!("Failed to begin CAS intent: {error}"))
            })?;
        let existing_receipt: Option<String> = tx
            .query_row(
                "SELECT artifact_record_json FROM artifact_publication_receipts
                 WHERE publication_id = ?1",
                params![publication_id],
                |row| row.get(0),
            )
            .optional()
            .map_err(|error| {
                DomainError::Validation(format!(
                    "Failed checking artifact publication receipt: {error}"
                ))
            })?;
        if let Some(record_json) = existing_receipt {
            let record: ArtifactVersionRecord =
                serde_json::from_str(&record_json).map_err(|error| {
                    DomainError::Validation(format!(
                        "Stored artifact publication receipt is invalid: {error}"
                    ))
                })?;
            if record.cas_sha256 != sha256 || record.size_bytes != size_bytes as u64 {
                return Err(DomainError::Conflict(format!(
                    "Artifact publication ID '{publication_id}' was reused with different bytes"
                )));
            }
            return Ok(());
        }
        let now = chrono::Utc::now().timestamp();
        let inserted = tx
            .execute(
                "INSERT INTO cas_publication_intents (id, sha256, size_bytes, created_at)
             VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(id) DO NOTHING",
                params![publication_id, sha256, size_bytes, now],
            )
            .map_err(|error| {
                DomainError::Validation(format!("Failed recording CAS publication intent: {error}"))
            })?;
        if inserted == 0 {
            let resumed = tx
                .execute(
                    "UPDATE cas_publication_intents SET created_at = ?4
                 WHERE id = ?1 AND sha256 = ?2 AND size_bytes = ?3",
                    params![publication_id, sha256, size_bytes, now],
                )
                .map_err(|error| {
                    DomainError::Validation(format!(
                        "Failed renewing CAS publication intent: {error}"
                    ))
                })?;
            if resumed == 0 {
                return Err(DomainError::Conflict(format!(
                    "Artifact publication ID '{publication_id}' was reused with different bytes"
                )));
            }
            return tx.commit().map_err(|error| {
                DomainError::Validation(format!("Failed committing renewed CAS intent: {error}"))
            });
        }
        tx.execute(
            "INSERT INTO cas_blobs (sha256, size_bytes, pin_count, last_accessed_at, created_at)
             VALUES (?1, ?2, 1, ?3, ?3)
             ON CONFLICT(sha256) DO UPDATE SET
               size_bytes = excluded.size_bytes,
               pin_count = cas_blobs.pin_count + 1,
               last_accessed_at = excluded.last_accessed_at",
            params![sha256, size_bytes, now],
        )
        .map_err(|error| {
            DomainError::Validation(format!("Failed to pin CAS publication intent: {error}"))
        })?;
        tx.commit().map_err(|error| {
            DomainError::Validation(format!("Failed to commit CAS intent: {error}"))
        })
    }

    /// Allocates and commits one immutable version and its CAS lineage pin together.
    pub fn append_artifact_version(
        &self,
        rec: ArtifactVersionRecord,
    ) -> Result<(ArtifactVersionRecord, Option<String>), DomainError> {
        self.append_artifact_version_inner(rec, None, None)
    }

    /// Commits a version only when its base head still matches and consumes its CAS intent atomically.
    pub fn append_prepared_artifact_version(
        &self,
        rec: ArtifactVersionRecord,
        publication_id: &str,
        expected_head_version: Option<u32>,
    ) -> Result<(ArtifactVersionRecord, Option<String>), DomainError> {
        if publication_id.trim().is_empty() {
            return Err(DomainError::Validation(
                "Artifact publication intent ID is required".into(),
            ));
        }
        self.append_artifact_version_inner(rec, Some(publication_id), expected_head_version)
    }

    fn append_artifact_version_inner(
        &self,
        mut rec: ArtifactVersionRecord,
        publication_id: Option<&str>,
        expected_head_version: Option<u32>,
    ) -> Result<(ArtifactVersionRecord, Option<String>), DomainError> {
        let request_digest = if publication_id.is_some() {
            let mut request_record = rec.clone();
            request_record.version = 0;
            request_record.created_at = 0;
            let encoded = serde_json::to_vec(&request_record).map_err(|error| {
                DomainError::Validation(format!("Failed encoding artifact publication: {error}"))
            })?;
            Some(custos_contracts::digest(&encoded))
        } else {
            None
        };
        let size_bytes = i64::try_from(rec.size_bytes).map_err(|_| {
            DomainError::Validation("Artifact size exceeds SQLite integer range".into())
        })?;
        let mut conn = self.db.lock()?;
        let tx = conn
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(|error| {
                DomainError::Validation(format!(
                    "Failed starting artifact append transaction: {error}"
                ))
            })?;
        if let (Some(publication_id), Some(request_digest)) =
            (publication_id, request_digest.as_deref())
        {
            let receipt: Option<(String, String, Option<String>)> = tx
                .query_row(
                    "SELECT request_digest, artifact_record_json, parent_hash
                     FROM artifact_publication_receipts WHERE publication_id = ?1",
                    params![publication_id],
                    |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
                )
                .optional()
                .map_err(|error| {
                    DomainError::Validation(format!(
                        "Failed reading artifact publication receipt: {error}"
                    ))
                })?;
            if let Some((stored_digest, record_json, parent_hash)) = receipt {
                if stored_digest != request_digest {
                    return Err(DomainError::Conflict(format!(
                        "Artifact publication ID '{publication_id}' was reused with different content or scope"
                    )));
                }
                let record: ArtifactVersionRecord =
                    serde_json::from_str(&record_json).map_err(|error| {
                        DomainError::Validation(format!(
                            "Stored artifact publication receipt is invalid: {error}"
                        ))
                    })?;
                if expected_head_version
                    .is_some_and(|base| base.checked_add(1) != Some(record.version))
                {
                    return Err(DomainError::Conflict(format!(
                        "Artifact publication ID '{publication_id}' was reused with a different base version"
                    )));
                }
                return Ok((record, parent_hash));
            }
        }
        if let Some(publication_id) = publication_id {
            let intent: Option<(String, i64)> = tx
                .query_row(
                    "SELECT sha256, size_bytes FROM cas_publication_intents WHERE id = ?1",
                    params![publication_id],
                    |row| Ok((row.get(0)?, row.get(1)?)),
                )
                .optional()
                .map_err(|error| {
                    DomainError::Validation(format!("Failed reading CAS intent: {error}"))
                })?;
            if intent.as_ref().map(|(hash, size)| (hash.as_str(), *size))
                != Some((rec.cas_sha256.as_str(), size_bytes))
            {
                return Err(DomainError::Conflict(
                    "CAS publication intent is missing or does not match the artifact bytes".into(),
                ));
            }
        }
        let foreign_workspace: bool = tx
            .query_row(
                "SELECT EXISTS (
                SELECT 1 FROM artifact_versions
                WHERE (artifact_id = ?1 OR artifact_path = ?2) AND workspace_id IS NOT ?3
            )",
                params![rec.artifact_id, rec.artifact_path, rec.workspace_id],
                |row| row.get(0),
            )
            .map_err(|error| {
                DomainError::Validation(format!("Failed checking artifact workspace: {error}"))
            })?;
        if foreign_workspace {
            return Err(DomainError::Conflict(format!(
                "Artifact '{}' is already bound to another workspace; choose a distinct artifact ID",
                rec.artifact_id
            )));
        }
        let previous: Option<(i64, String)> = tx
            .query_row(
                "SELECT version, content_hash FROM (
                    SELECT version, cas_sha256 AS content_hash
                    FROM artifact_versions WHERE artifact_id = ?1
                    UNION ALL
                    SELECT version, content_hash
                    FROM artifact_lineage WHERE artifact_path = ?2
                    UNION ALL
                    SELECT max_version AS version, '' AS content_hash
                    FROM artifact_version_high_watermarks WHERE artifact_id = ?1
                ) ORDER BY version DESC LIMIT 1",
                params![rec.artifact_id, rec.artifact_path],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()
            .map_err(|e| DomainError::Validation(format!("Failed resolving artifact head: {e}")))?;
        if let Some(expected) = expected_head_version {
            if previous.as_ref().map(|(version, _)| *version as u32) != Some(expected) {
                return Err(DomainError::Conflict(format!(
                    "Artifact '{}' changed since version {expected} was opened",
                    rec.artifact_id
                )));
            }
        }
        rec.version = previous
            .as_ref()
            .map(|(version, _)| version.saturating_add(1).min(u32::MAX as i64) as u32)
            .unwrap_or(1);
        if previous
            .as_ref()
            .is_some_and(|(version, _)| *version >= u32::MAX as i64)
        {
            return Err(DomainError::Validation(
                "Artifact version counter is exhausted".into(),
            ));
        }
        let parent_hash = previous
            .as_ref()
            .map(|(_, hash)| hash.clone())
            .filter(|h| !h.is_empty());
        insert_artifact_version_row(&tx, &rec)?;
        tx.execute(
            "INSERT INTO artifact_version_high_watermarks (artifact_id, max_version, updated_at)
             VALUES (?1, ?2, ?3)
             ON CONFLICT(artifact_id) DO UPDATE SET
                max_version = MAX(artifact_version_high_watermarks.max_version, excluded.max_version),
                updated_at = excluded.updated_at",
            params![rec.artifact_id, rec.version as i64, rec.created_at],
        )
        .map_err(|e| DomainError::Validation(format!("Failed recording artifact watermark: {e}")))?;
        let node_id = format!("{}_{}", rec.artifact_path, rec.version);
        tx.execute(
            "INSERT INTO artifact_lineage (
                id, artifact_path, version, content_hash, produced_by_run_id,
                parent_version_hash, timestamp
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![
                node_id,
                rec.artifact_path,
                rec.version as i64,
                rec.cas_sha256,
                rec.run_id,
                parent_hash,
                rec.created_at,
            ],
        )
        .map_err(|e| DomainError::Validation(format!("Failed pinning artifact version: {e}")))?;
        if let Some(publication_id) = publication_id {
            let record_json = serde_json::to_string(&rec).map_err(|error| {
                DomainError::Validation(format!(
                    "Failed encoding artifact publication receipt: {error}"
                ))
            })?;
            tx.execute(
                "INSERT INTO artifact_publication_receipts (
                    publication_id, request_digest, artifact_record_json, parent_hash, created_at
                 ) VALUES (?1, ?2, ?3, ?4, ?5)",
                params![
                    publication_id,
                    request_digest.as_deref().unwrap_or_default(),
                    record_json,
                    previous.as_ref().map(|(_, hash)| hash),
                    chrono::Utc::now().timestamp(),
                ],
            )
            .map_err(|error| {
                DomainError::Validation(format!(
                    "Failed recording artifact publication receipt: {error}"
                ))
            })?;
            let removed = tx
                .execute(
                    "DELETE FROM cas_publication_intents WHERE id = ?1 AND sha256 = ?2",
                    params![publication_id, rec.cas_sha256],
                )
                .map_err(|error| {
                    DomainError::Validation(format!(
                        "Failed consuming CAS publication intent: {error}"
                    ))
                })?;
            if removed != 1 {
                return Err(DomainError::Conflict(
                    "CAS publication intent was already reconciled".into(),
                ));
            }
        } else {
            let now = chrono::Utc::now().timestamp();
            tx.execute(
                "INSERT INTO cas_blobs (sha256, size_bytes, pin_count, last_accessed_at, created_at)
                 VALUES (?1, ?2, 1, ?3, ?3)
                 ON CONFLICT(sha256) DO UPDATE SET
                   size_bytes = excluded.size_bytes,
                   pin_count = cas_blobs.pin_count + 1,
                   last_accessed_at = excluded.last_accessed_at",
                params![rec.cas_sha256, size_bytes, now],
            )
            .map_err(|error| {
                DomainError::Validation(format!("Failed to pin artifact CAS blob: {error}"))
            })?;
        }
        tx.commit().map_err(|e| {
            DomainError::Validation(format!("Failed committing artifact version: {e}"))
        })?;
        Ok((rec, previous.map(|(_, hash)| hash)))
    }

    /// Cleans old crash-left intents and holds the SQLite writer while collecting pins and evicting CAS.
    pub fn enforce_cas_quota(
        &self,
        roots: &[PathBuf],
        max_bytes: u64,
        stale_after_seconds: i64,
    ) -> Result<u64, DomainError> {
        let mut conn = self.db.lock()?;
        let tx = conn
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(|error| {
                DomainError::Validation(format!("Failed to acquire CAS GC writer: {error}"))
            })?;
        let stale_before = chrono::Utc::now()
            .timestamp()
            .saturating_sub(stale_after_seconds);
        let stale_intents: Vec<(String, String)> = {
            let mut stmt = tx
                .prepare("SELECT id, sha256 FROM cas_publication_intents WHERE created_at < ?1")
                .map_err(|error| {
                    DomainError::Validation(format!("Failed reading stale CAS intents: {error}"))
                })?;
            let rows = stmt
                .query_map(params![stale_before], |row| Ok((row.get(0)?, row.get(1)?)))
                .map_err(|error| {
                    DomainError::Validation(format!("Failed scanning stale CAS intents: {error}"))
                })?;
            rows.collect::<Result<Vec<_>, _>>().map_err(|error| {
                DomainError::Validation(format!("Invalid stale CAS intent row: {error}"))
            })?
        };
        for (id, hash) in stale_intents {
            tx.execute(
                "DELETE FROM cas_publication_intents WHERE id = ?1",
                params![id],
            )
            .map_err(|error| {
                DomainError::Validation(format!("Failed deleting stale CAS intent: {error}"))
            })?;
            tx.execute(
                "UPDATE cas_blobs SET pin_count = MAX(0, pin_count - 1) WHERE sha256 = ?1",
                params![hash],
            )
            .map_err(|error| {
                DomainError::Validation(format!("Failed releasing stale CAS pin: {error}"))
            })?;
        }
        let pinned_hashes = collect_authoritative_cas_pins(&tx)?;
        let mut reclaimed = 0u64;
        let mut retained = 0u64;
        for root in roots {
            let root_budget = max_bytes.saturating_sub(retained);
            reclaimed = reclaimed.saturating_add(
                crate::artifacts::FsArtifactStore::new(root.clone())
                    .enforce_quota_bytes_preserving(root_budget, &pinned_hashes)?,
            );
            let root_used: u64 = std::fs::read_dir(root)
                .into_iter()
                .flatten()
                .filter_map(Result::ok)
                .filter_map(|e| e.metadata().ok())
                .filter(|m| m.is_file())
                .map(|m| m.len())
                .sum();
            retained = retained.saturating_add(root_used);
        }
        tx.commit().map_err(|error| {
            DomainError::Validation(format!("Failed committing CAS GC transaction: {error}"))
        })?;
        Ok(reclaimed)
    }
}

fn collect_authoritative_cas_pins(
    tx: &Transaction<'_>,
) -> Result<std::collections::HashSet<String>, DomainError> {
    let mut stmt = tx
        .prepare(
            "SELECT sha256 FROM cas_blobs WHERE pin_count > 0
             UNION SELECT content_hash FROM artifact_lineage WHERE length(content_hash) = 64
             UNION SELECT sha256 FROM cas_publication_intents
             UNION SELECT before_hash FROM session_file_snapshots WHERE length(before_hash) = 64
             UNION SELECT after_hash FROM session_file_snapshots WHERE length(after_hash) = 64",
        )
        .map_err(|error| {
            DomainError::Validation(format!("Failed preparing authoritative CAS pins: {error}"))
        })?;
    let rows = stmt
        .query_map([], |row| row.get::<_, String>(0))
        .map_err(|error| {
            DomainError::Validation(format!("Failed querying authoritative CAS pins: {error}"))
        })?;
    rows.collect::<Result<std::collections::HashSet<_>, _>>()
        .map_err(|error| {
            DomainError::Validation(format!("Invalid authoritative CAS pin row: {error}"))
        })
}
