//! Scoped BM25 Conversation Recall Tool (`search_conversation`)
//!
//! Queries `conv_archive_fts` strictly within the caller's own `session_id` (`ctx.scope`)
//! so evicted earlier turns remain lossless and recallable after context compaction
//! without cross-session leakage.

use custos_contracts::DomainError;

use super::DaemonGovernedToolExecutor;

impl DaemonGovernedToolExecutor {
    pub(crate) fn execute_search_conversation(
        &self,
        ctx: &custos_engine::agent::runtime_port::InvocationContext,
        params: &serde_json::Value,
    ) -> Result<serde_json::Value, DomainError> {
        let store = self.sqlite_store.as_ref().ok_or_else(|| {
            DomainError::Validation("SqliteTaskStore is not configured on tool executor".into())
        })?;
        let query = params
            .get("query")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .ok_or_else(|| {
                DomainError::Validation("search_conversation requires a non-empty 'query'".into())
            })?;
        let limit = params
            .get("limit")
            .and_then(|v| v.as_u64())
            .unwrap_or(6)
            .clamp(1, 20) as usize;

        let Some(raw_scope) = ctx
            .scope
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        else {
            return Ok(serde_json::json!({
                "session_id": null,
                "hits": [],
                "note": "No session scope bound to this invocation",
            }));
        };
        let session_id = raw_scope.strip_prefix("session:").unwrap_or(raw_scope);

        let turns = store
            .conv_archive()
            .search_live_branch(session_id, query, None, limit)?;
        let hits: Vec<serde_json::Value> = turns
            .into_iter()
            .map(|t| {
                let snippet: String = t.content.chars().take(600).collect();
                serde_json::json!({
                    "turn_seq": t.turn_seq,
                    "turn_id": t.turn_id,
                    "role": t.role,
                    "snippet": snippet,
                    "created_at": t.created_at,
                })
            })
            .collect();

        Ok(serde_json::json!({
            "session_id": session_id,
            "query": query,
            "count": hits.len(),
            "hits": hits,
        }))
    }
}
