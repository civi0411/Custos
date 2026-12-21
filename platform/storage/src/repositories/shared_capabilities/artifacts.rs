use super::SharedCapabilitiesRepository;
use custos_contracts::{
    ArtifactLineageGraph, ArtifactLineageNode, ArtifactSummary, DomainError, LineageGraphEdge,
    LineageGraphNode,
};
use rusqlite::params;

impl SharedCapabilitiesRepository {
    pub fn record_artifact_lineage(&self, node: &ArtifactLineageNode) -> Result<(), DomainError> {
        let conn = self.lock_conn()?;
        let id = format!("{}_{}", node.artifact_path, node.version);
        conn.execute(
            "INSERT INTO artifact_lineage (
                id, artifact_path, version, content_hash, produced_by_run_id, parent_version_hash, timestamp
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
            ON CONFLICT(id) DO UPDATE SET
                content_hash = excluded.content_hash,
                produced_by_run_id = excluded.produced_by_run_id",
            params![
                id,
                node.artifact_path,
                node.version as i64,
                node.content_hash,
                node.produced_by_run_id,
                node.parent_version_hash,
                node.timestamp,
            ],
        )
        .map_err(|e| DomainError::Validation(e.to_string()))?;

        Ok(())
    }

    pub fn list_artifact_lineage(
        &self,
        artifact_path: &str,
    ) -> Result<Vec<ArtifactLineageNode>, DomainError> {
        self.with_reader(|conn| {
            let mut stmt = conn
                .prepare(
                    "SELECT artifact_path, version, content_hash, produced_by_run_id, parent_version_hash, timestamp
                     FROM artifact_lineage WHERE artifact_path = ?1 ORDER BY version ASC",
                )
                .map_err(|e| DomainError::Validation(e.to_string()))?;

            let rows = stmt
                .query_map(params![artifact_path], Self::map_lineage_row)
                .map_err(|e| DomainError::Validation(e.to_string()))?;

            let mut res = Vec::new();
            for r in rows {
                res.push(r.map_err(|e| DomainError::Validation(e.to_string()))?);
            }
            Ok(res)
        })
    }

    /// Returns all CAS content hashes currently referenced by `artifact_lineage`
    /// so quota eviction preserves live lineage/proof blobs.
    pub fn list_pinned_content_hashes(
        &self,
    ) -> Result<std::collections::HashSet<String>, DomainError> {
        self.with_reader(|conn| {
            let mut stmt = conn
                .prepare("SELECT DISTINCT content_hash FROM artifact_lineage WHERE length(content_hash) = 64")
                .map_err(|e| DomainError::Validation(e.to_string()))?;
            let rows = stmt
                .query_map([], |row| row.get::<_, String>(0))
                .map_err(|e| DomainError::Validation(e.to_string()))?;
            rows.collect::<Result<std::collections::HashSet<_>, _>>()
                .map_err(|e| DomainError::Validation(e.to_string()))
        })
    }

    pub fn list_all_artifacts(&self) -> Result<Vec<ArtifactSummary>, DomainError> {
        self.with_reader(|conn| {
            let mut stmt = conn
                .prepare(
                    "SELECT a.artifact_path, agg.max_v, a.content_hash, agg.cnt, a.produced_by_run_id, a.timestamp
                     FROM artifact_lineage a
                     INNER JOIN (
                         SELECT artifact_path, MAX(version) AS max_v, COUNT(*) AS cnt, MAX(timestamp) AS latest_ts
                         FROM artifact_lineage
                         GROUP BY artifact_path
                     ) agg ON a.artifact_path = agg.artifact_path AND a.version = agg.max_v
                     ORDER BY agg.latest_ts DESC",
                )
                .map_err(|e| DomainError::Validation(e.to_string()))?;

            let rows = stmt
                .query_map([], |row| {
                    let max_v: i64 = row.get(1)?;
                    let cnt: i64 = row.get(3)?;
                    Ok(ArtifactSummary {
                        artifact_path: row.get(0)?,
                        latest_version: max_v as u32,
                        latest_content_hash: row.get(2)?,
                        versions_count: cnt as u32,
                        produced_by_run_id: row.get(4)?,
                        updated_at: row.get(5)?,
                    })
                })
                .map_err(|e| DomainError::Validation(e.to_string()))?;

            let mut res = Vec::new();
            for item in rows {
                res.push(item.map_err(|e| DomainError::Validation(e.to_string()))?);
            }
            Ok(res)
        })
    }

    pub fn get_artifact_lineage_graph(
        &self,
        filter_path: Option<&str>,
    ) -> Result<ArtifactLineageGraph, DomainError> {
        self.with_reader(|conn| {
        let lineage_nodes = if let Some(path) = filter_path {
            let mut stmt = conn
                .prepare(
                    "SELECT artifact_path, version, content_hash, produced_by_run_id, parent_version_hash, timestamp
                     FROM artifact_lineage WHERE artifact_path = ?1 ORDER BY version ASC",
                )
                .map_err(|e| DomainError::Validation(e.to_string()))?;
            let mapped = stmt
                .query_map(params![path], Self::map_lineage_row)
                .map_err(|e| DomainError::Validation(e.to_string()))?;
            mapped
                .map(|r| r.map_err(|e| DomainError::Validation(e.to_string())))
                .collect::<Result<Vec<_>, _>>()?
        } else {
            let mut stmt = conn
                .prepare(
                    "SELECT artifact_path, version, content_hash, produced_by_run_id, parent_version_hash, timestamp
                     FROM artifact_lineage ORDER BY artifact_path ASC, version ASC",
                )
                .map_err(|e| DomainError::Validation(e.to_string()))?;
            let mapped = stmt
                .query_map([], Self::map_lineage_row)
                .map_err(|e| DomainError::Validation(e.to_string()))?;
            mapped
                .map(|r| r.map_err(|e| DomainError::Validation(e.to_string())))
                .collect::<Result<Vec<_>, _>>()?
        };

        let mut nodes = Vec::new();
        let mut edges = Vec::new();
        let mut run_ids_to_fetch = std::collections::HashSet::new();
        let mut hash_to_node_id = std::collections::HashMap::new();

        for node in &lineage_nodes {
            let node_id = format!("artifact:{}:v{}", node.artifact_path, node.version);
            hash_to_node_id.insert(
                (node.artifact_path.clone(), node.content_hash.clone()),
                node_id,
            );
        }

        for node in lineage_nodes {
            let node_id = format!("artifact:{}:v{}", node.artifact_path, node.version);
            let label = format!("{} (v{})", node.artifact_path, node.version);

            nodes.push(LineageGraphNode {
                id: node_id.clone(),
                label,
                node_type: if node.artifact_path.starts_with("notes/") {
                    "note".to_string()
                } else {
                    "artifact".to_string()
                },
                version: Some(node.version),
                content_hash: Some(node.content_hash.clone()),
                timestamp: node.timestamp,
                metadata: serde_json::json!({
                    "path": node.artifact_path,
                    "version": node.version,
                    "content_hash": node.content_hash,
                    "produced_by_run_id": node.produced_by_run_id,
                }),
            });

            if let Some(ref parent_hash) = node.parent_version_hash {
                if let Some(parent_id) =
                    hash_to_node_id.get(&(node.artifact_path.clone(), parent_hash.clone()))
                {
                    if parent_id != &node_id {
                        edges.push(LineageGraphEdge {
                            from: parent_id.clone(),
                            to: node_id.clone(),
                            edge_type: "derived_from_version".to_string(),
                        });
                    }
                } else if node.version > 1 {
                    let parent_id = format!("artifact:{}:v{}", node.artifact_path, node.version - 1);
                    edges.push(LineageGraphEdge {
                        from: parent_id,
                        to: node_id.clone(),
                        edge_type: "derived_from_version".to_string(),
                    });
                }
            } else if node.version > 1 {
                let parent_id = format!("artifact:{}:v{}", node.artifact_path, node.version - 1);
                edges.push(LineageGraphEdge {
                    from: parent_id,
                    to: node_id.clone(),
                    edge_type: "derived_from_version".to_string(),
                });
            }

            if let Some(ref run_id) = node.produced_by_run_id {
                run_ids_to_fetch.insert(run_id.clone());
                edges.push(LineageGraphEdge {
                    from: format!("run:{}", run_id),
                    to: node_id,
                    edge_type: "produced_by_run".to_string(),
                });
            }
        }

        // Enrich with core `runs` metadata in custos.db (and optional legacy research_experiment_runs).
        let mut resolved_runs = std::collections::HashSet::new();
        if let Ok(mut core_run_stmt) =
            conn.prepare("SELECT id, task_id, status, started_at FROM runs WHERE id = ?1")
        {
            for run_id in &run_ids_to_fetch {
                if let Ok((id, task_id, status, started_at)) =
                    core_run_stmt.query_row(params![run_id], |row| {
                        Ok((
                            row.get::<_, String>(0)?,
                            row.get::<_, String>(1)?,
                            row.get::<_, String>(2)?,
                            row.get::<_, String>(3)?,
                        ))
                    })
                {
                    let ts = chrono::DateTime::parse_from_rfc3339(&started_at)
                        .map(|dt| dt.timestamp())
                        .unwrap_or(0);
                    nodes.push(LineageGraphNode {
                        id: format!("run:{id}"),
                        label: format!("Run: {id}"),
                        node_type: "run".to_string(),
                        version: None,
                        content_hash: None,
                        timestamp: ts,
                        metadata: serde_json::json!({
                            "run_id": id,
                            "task_id": task_id,
                            "status": status,
                        }),
                    });
                    resolved_runs.insert(run_id.clone());
                }
            }
        }

        // Enrich multi-parent DAG edges from Thin Spine `artifact_lineage_edges` (no cross-DB SQL).
        if let Ok(mut edge_stmt) = conn.prepare(
            "SELECT child_urr, parent_urr, edge_kind, workbench_id, created_at
             FROM artifact_lineage_edges
             WHERE child_urr LIKE ?1 OR parent_urr LIKE ?1
             ORDER BY created_at DESC LIMIT 64",
        ) {
            let pattern = filter_path
                .map(|p| format!("%{p}%"))
                .unwrap_or_else(|| "%".to_string());
            if let Ok(rows) = edge_stmt.query_map(params![pattern], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, Option<String>>(3)?,
                    r.get::<_, i64>(4)?,
                ))
            }) {
                for (child_urr, parent_urr, edge_kind, wb, ts) in rows.flatten() {
                    if !nodes.iter().any(|n| n.id == parent_urr) {
                        nodes.push(LineageGraphNode {
                            id: parent_urr.clone(),
                            label: parent_urr.clone(),
                            node_type: "urr_resource".to_string(),
                            version: None,
                            content_hash: None,
                            timestamp: ts,
                            metadata: serde_json::json!({ "workbench_id": wb }),
                        });
                    }
                    edges.push(LineageGraphEdge {
                        from: parent_urr,
                        to: child_urr,
                        edge_type: edge_kind,
                    });
                }
            }
        }

        Ok(ArtifactLineageGraph { nodes, edges })
        })
    }

    fn map_lineage_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<ArtifactLineageNode> {
        let v: i64 = row.get(1)?;
        Ok(ArtifactLineageNode {
            artifact_path: row.get(0)?,
            version: v as u32,
            content_hash: row.get(2)?,
            produced_by_run_id: row.get(3)?,
            parent_version_hash: row.get(4)?,
            timestamp: row.get(5)?,
        })
    }
}
