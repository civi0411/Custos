//! Polymorphic Anchor Resolver Registry for Cross-Workbench Review Subthreads.

use custos_contracts::{CanonicalPodId, CausalAnchorSelector, PathSandbox};
use custos_storage::SqliteTaskStore;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::Path;
use std::sync::Arc;

#[derive(Clone)]
pub struct ResolverContext<'a> {
    pub store: &'a SqliteTaskStore,
    #[cfg(feature = "custos-workbench-research")]
    pub research_repo: Option<Arc<custos_workbench_research::ResearchRepository>>,
    #[cfg(feature = "custos-workbench-quant")]
    pub quant_port: Option<Arc<dyn custos_workbench_quant::QuantPort>>,
    #[cfg(feature = "custos-workbench-assistant")]
    pub assistant_repo: Option<Arc<custos_workbench_assistant::AssistantRepository>>,
}

impl<'a> ResolverContext<'a> {
    #[cfg_attr(not(test), allow(dead_code))]
    pub fn store_only(store: &'a SqliteTaskStore) -> Self {
        Self {
            store,
            #[cfg(feature = "custos-workbench-research")]
            research_repo: None,
            #[cfg(feature = "custos-workbench-quant")]
            quant_port: None,
            #[cfg(feature = "custos-workbench-assistant")]
            assistant_repo: None,
        }
    }
}

impl crate::api::LocalApiDispatcher {
    /// Non-waking cross-DB resolver context (never creates workbench SQLite files on Base).
    pub(crate) fn resolver_context<'a>(&self, store: &'a SqliteTaskStore) -> ResolverContext<'a> {
        ResolverContext {
            store,
            #[cfg(feature = "custos-workbench-research")]
            research_repo: self.existing_research_repo(),
            #[cfg(feature = "custos-workbench-quant")]
            quant_port: self.existing_quant_port(),
            #[cfg(feature = "custos-workbench-assistant")]
            assistant_repo: self.existing_assistant_repo(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ResolvedAnchorContext {
    pub title: String,
    pub excerpt: String,
    pub linked_urn: Option<String>,
    pub blame_summary: Option<String>,
    pub workbench_id: String,
}

#[async_trait::async_trait]
pub trait AnchorResolver: Send + Sync {
    fn pod_id(&self) -> CanonicalPodId;
    async fn resolve_context(
        &self,
        ctx: &ResolverContext<'_>,
        parent_root: Option<&Path>,
        selector: &CausalAnchorSelector,
    ) -> Result<ResolvedAnchorContext, String>;
}

pub struct AnchorResolverRegistry {
    resolvers: HashMap<CanonicalPodId, Box<dyn AnchorResolver>>,
}

impl Default for AnchorResolverRegistry {
    fn default() -> Self {
        use super::review_anchor_resolvers::{
            AssistantAnchorResolver, CodingAnchorResolver, QuantAnchorResolver,
            ResearchAnchorResolver,
        };
        let mut reg = Self {
            resolvers: HashMap::new(),
        };
        reg.register(Box::new(CodingAnchorResolver));
        reg.register(Box::new(ResearchAnchorResolver));
        reg.register(Box::new(QuantAnchorResolver));
        reg.register(Box::new(AssistantAnchorResolver));
        reg
    }
}

impl AnchorResolverRegistry {
    pub fn register(&mut self, resolver: Box<dyn AnchorResolver>) {
        self.resolvers.insert(resolver.pod_id(), resolver);
    }

    pub async fn resolve(
        &self,
        ctx: &ResolverContext<'_>,
        parent_root: Option<&Path>,
        selector: &CausalAnchorSelector,
    ) -> Result<ResolvedAnchorContext, String> {
        let pod = selector.pod_id();
        let resolver = self
            .resolvers
            .get(&pod)
            .ok_or_else(|| format!("No AnchorResolver registered for pod '{}'", pod.as_str()))?;
        resolver.resolve_context(ctx, parent_root, selector).await
    }
}

pub fn resolve_sandboxed_path(root: &Path, rel_path: &str) -> Result<std::path::PathBuf, String> {
    let canon_root = std::fs::canonicalize(root)
        .map_err(|e| format!("Invalid workspace_root '{}': {e}", root.display()))?;
    let sandbox = PathSandbox::new(&canon_root).map_err(|e| e.to_string())?;
    let candidate = canon_root.join(rel_path);
    let canon_target = std::fs::canonicalize(&candidate)
        .map_err(|e| format!("Cannot resolve '{rel_path}': {e}"))?;
    sandbox
        .validate_with_observations(&candidate, Some(canon_target.clone()))
        .map_err(|e| format!("Sandbox violation for '{rel_path}': {e}"))?;
    Ok(canon_target)
}

/// Parses `anchor` strictly on write (`v1.review.subthread.create`), accepting either canonical
/// `CausalAnchorSelector` JSON (`{ "kind": "code_range", ... }`) or the transitional
/// `{ "CodingHunk": { "rel_path": ..., "line": ... } }` payload from DiffReviewBlameBar.
pub fn parse_anchor_selector_strict(
    val: &serde_json::Value,
) -> Result<CausalAnchorSelector, String> {
    if let Ok(sel) = serde_json::from_value::<CausalAnchorSelector>(val.clone()) {
        return Ok(sel);
    }
    if let Some(hunk) = val.get("CodingHunk") {
        let rel_path = hunk
            .get("rel_path")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .ok_or_else(|| "CodingHunk.rel_path is required".to_string())?;
        let line = hunk
            .get("line")
            .and_then(|v| v.as_u64())
            .and_then(|n| u32::try_from(n).ok())
            .filter(|&n| n >= 1)
            .unwrap_or(1);
        return Ok(CausalAnchorSelector::CodeRange {
            rel_path: rel_path.to_string(),
            start_line: line,
            end_line: line,
            block_hash: 0,
        });
    }
    Err("Invalid 'anchor': expected a CausalAnchorSelector with 'kind' tag".to_string())
}

impl crate::api::LocalApiDispatcher {
    pub(crate) async fn handle_subthread_ask(
        &self,
        req: crate::api::ApiRequest,
    ) -> crate::api::ApiResponse {
        use crate::api::ApiResponse;
        use custos_contracts::{StartRunCommand, StoredAnchor};

        let Some(sub_id) = req
            .params
            .get("subthread_id")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
        else {
            return ApiResponse::error(req.id, "'subthread_id' is required");
        };
        let Some(prompt) = req
            .params
            .get("prompt")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
        else {
            return ApiResponse::error(req.id, "'prompt' is required");
        };
        let Some(store) = self.kernel.sqlite_store.as_ref() else {
            return ApiResponse::error(req.id, "SQLite store unavailable");
        };
        let rec = match store.review_subthreads().get(sub_id) {
            Ok(Some(r)) => r,
            Ok(None) => {
                return ApiResponse::error(req.id, format!("Subthread '{sub_id}' not found"))
            }
            Err(e) => return ApiResponse::error(req.id, e.to_string()),
        };
        if rec.status != "open" && rec.status != "conflicted" {
            return ApiResponse::error(
                req.id,
                format!(
                    "Subthread '{sub_id}' is '{}' and cannot accept new turns",
                    rec.status
                ),
            );
        }

        let resolver_ctx = self.resolver_context(store);
        let resolved_ctx = match serde_json::from_str::<StoredAnchor>(&rec.anchor_json)
            .ok()
            .and_then(|a| a.as_typed().cloned())
        {
            Some(sel) => AnchorResolverRegistry::default()
                .resolve(&resolver_ctx, rec.parent_root.as_deref(), &sel)
                .await
                .ok(),
            None => None,
        };

        let child_session_id = format!("subthread:{}", rec.subthread_id);
        let _ = self
            .kernel
            .session_manager
            .ensure_session_with_id(
                custos_contracts::SessionId::new(child_session_id.clone()),
                custos_contracts::SessionMode::Assisted,
            )
            .await;

        static ACTIVE_SUBTHREAD_RUNS: std::sync::OnceLock<
            std::sync::Mutex<std::collections::HashMap<String, String>>,
        > = std::sync::OnceLock::new();
        let active_map =
            ACTIVE_SUBTHREAD_RUNS.get_or_init(|| std::sync::Mutex::new(Default::default()));
        if let Ok(guard) = active_map.lock() {
            if let Some(prev_run_id) = guard.get(&rec.subthread_id) {
                if let Ok(Some(prev_run)) = store.runs().get_run(prev_run_id) {
                    if matches!(
                        prev_run.status,
                        custos_contracts::RunStatus::Pending | custos_contracts::RunStatus::Active
                    ) {
                        return ApiResponse::error(
                            req.id,
                            format!(
                                "Subthread '{}' already has an active run '{}'",
                                rec.subthread_id, prev_run_id
                            ),
                        );
                    }
                }
            }
        }

        let ctx_overlay = match &resolved_ctx {
            Some(c) => format!(
                "[ISOLATED_REVIEW_SUBTHREAD id=\"{}\" mode=\"{}\" anchor=\"{}\"]\n{}{}\nGuardrail: {}",
                rec.subthread_id,
                rec.mode,
                c.title,
                c.excerpt,
                c.blame_summary.as_deref().map(|b| format!("\nBlame: {b}")).unwrap_or_default(),
                if rec.mode == "virtual_peek" {
                    "READ-ONLY INVESTIGATION. Do not attempt file writes or shell mutations."
                } else {
                    "Scoped to isolated writable worktree only."
                }
            ),
            None => format!("[ISOLATED_REVIEW_SUBTHREAD id=\"{}\" mode=\"{}\"]", rec.subthread_id, rec.mode),
        };

        let (task, _) = match self
            .kernel
            .task_service
            .execute_create(custos_engine::CreateTask {
                title: format!(
                    "Subthread: {}",
                    resolved_ctx
                        .as_ref()
                        .map(|c| c.title.as_str())
                        .unwrap_or(sub_id)
                ),
                metadata: Some(serde_json::json!({
                    "kind": "review_subthread",
                    "subthread_id": rec.subthread_id,
                })),
                contract: None,
            })
            .await
        {
            Ok(t) => t,
            Err(e) => return ApiResponse::error(req.id, e.to_string()),
        };

        let Some(ref workflow) = self.kernel.workflow else {
            return ApiResponse::error(req.id, "Workflow engine unavailable");
        };
        let actor = if rec.mode == "virtual_peek" {
            "review_subthread_readonly"
        } else {
            "review_subthread"
        };
        let mut cmd = StartRunCommand::new(task.id.clone(), actor)
            .with_prompt(prompt.to_string())
            .with_preferred_mode("model");
        cmd.session_id = Some(child_session_id.clone());
        cmd.domain_context_overlay = Some(ctx_overlay);
        cmd.workspace_root = if rec.mode == "writable_fork" {
            rec.subthread_path.clone()
        } else {
            None
        };
        let requested_model = req
            .params
            .get("model")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string);
        let (default_model, default_account) = self.resolve_default_model_and_account();
        cmd.model = requested_model.or(default_model);
        cmd.provider_account_id = default_account;

        match workflow.start_run_background(cmd).await {
            Ok(handle) => {
                if let Ok(mut guard) = active_map.lock() {
                    guard.insert(rec.subthread_id.clone(), handle.run_id.clone());
                }
                ApiResponse::success(
                    req.id,
                    serde_json::json!({
                        "subthread_id": rec.subthread_id,
                        "session_id": child_session_id,
                        "task_id": task.id,
                        "run_id": handle.run_id,
                        "context": resolved_ctx,
                    }),
                )
            }
            Err(e) => ApiResponse::error(req.id, format!("Failed to start subthread run: {e}")),
        }
    }

    pub(crate) async fn handle_subthread_resolve(
        &self,
        req: crate::api::ApiRequest,
    ) -> crate::api::ApiResponse {
        use crate::api::ApiResponse;
        use custos_contracts::StoredAnchor;

        let Some(sub_id) = req
            .params
            .get("subthread_id")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
        else {
            return ApiResponse::error(req.id, "'subthread_id' is required");
        };
        let Some(store) = self.kernel.sqlite_store.as_ref() else {
            return ApiResponse::error(req.id, "SQLite store unavailable");
        };
        let mut rec = match store.review_subthreads().get(sub_id) {
            Ok(Some(r)) => r,
            Ok(None) => {
                return ApiResponse::error(req.id, format!("Subthread '{sub_id}' not found"))
            }
            Err(e) => return ApiResponse::error(req.id, e.to_string()),
        };
        if rec.status == "applied" || rec.status == "discarded" {
            return ApiResponse::error(
                req.id,
                format!(
                    "Subthread '{sub_id}' is '{}' and cannot transition to 'resolved'",
                    rec.status
                ),
            );
        }

        let raw_summary = req
            .params
            .get("resolution_summary_md")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string);
        let fallback_label = serde_json::from_str::<StoredAnchor>(&rec.anchor_json)
            .ok()
            .and_then(|a| a.as_typed().map(|sel| sel.canonical_label()))
            .unwrap_or_else(|| sub_id.to_string());
        let summary: String = raw_summary
            .unwrap_or_else(|| format!("Resolved investigation on `{fallback_label}`."))
            .chars()
            .take(1200)
            .collect();

        rec.status = "resolved".to_string();
        rec.resolution_summary_md = Some(summary.clone());
        rec.last_active_at = chrono::Utc::now().timestamp();
        if let Err(e) = store.review_subthreads().upsert(&rec) {
            return ApiResponse::error(req.id, e.to_string());
        }
        super::review_subthread_apply::emit_subthread_event(Some(self.event_bus()), &rec);
        ApiResponse::success(req.id, serde_json::to_value(&rec).unwrap_or_default())
    }
}
