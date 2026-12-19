//! Polymorphic Evidence Token Batch Resolver (`v1.evidence.resolve_batch`).
//! Enforces DB truth for metrics (`label_mismatch` anti-spoofing) and `PathSandbox` for files.

use super::review_anchor::ResolverContext;
use crate::api::{ApiRequest, ApiResponse, LocalApiDispatcher};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::Path;

#[derive(Debug, Clone, Deserialize)]
pub struct EvidenceTokenInput {
    pub kind: String,
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub strategy: Option<String>,
    #[serde(default)]
    pub key: Option<String>,
    #[serde(default)]
    pub path: Option<String>,
    #[serde(default)]
    pub line: Option<u32>,
    #[serde(default)]
    pub version: Option<u32>,
    #[serde(default)]
    pub label: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct GroundedTokenSummary {
    pub kind: String,
    pub id: String,
    pub verified: bool,
    pub status: String,
    pub badge: Option<String>,
    pub title: String,
    pub db_display_value: Option<String>,
    pub label_mismatch: bool,
    pub linked_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub resolved_target_kind: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub target_uri: Option<String>,
}

#[async_trait::async_trait]
pub trait EvidenceEntityResolver: Send + Sync {
    fn kind(&self) -> &'static str;
    async fn resolve(
        &self,
        ctx: &ResolverContext<'_>,
        workspace_root: Option<&Path>,
        token: &EvidenceTokenInput,
    ) -> GroundedTokenSummary;
}

pub struct EvidenceTokenRegistry {
    resolvers: HashMap<&'static str, Box<dyn EvidenceEntityResolver>>,
}

impl Default for EvidenceTokenRegistry {
    fn default() -> Self {
        let mut reg = Self {
            resolvers: HashMap::new(),
        };
        reg.register(Box::new(RunTokenResolver));
        reg.register(Box::new(ArtifactTokenResolver));
        reg.register(Box::new(ClaimTokenResolver));
        reg.register(Box::new(FileTokenResolver));
        reg.register(Box::new(MetricTokenResolver));
        reg.register(Box::new(EntityTokenResolver));
        reg
    }
}

impl EvidenceTokenRegistry {
    pub fn register(&mut self, r: Box<dyn EvidenceEntityResolver>) {
        self.resolvers.insert(r.kind(), r);
    }

    pub async fn resolve(
        &self,
        ctx: &ResolverContext<'_>,
        workspace_root: Option<&Path>,
        token: &EvidenceTokenInput,
    ) -> GroundedTokenSummary {
        let kind = token.kind.trim().to_ascii_lowercase();
        if let Some(resolver) = self.resolvers.get(kind.as_str()) {
            resolver.resolve(ctx, workspace_root, token).await
        } else {
            GroundedTokenSummary {
                kind,
                id: token.id.clone(),
                verified: false,
                status: "unverified".into(),
                badge: None,
                title: token.label.clone().unwrap_or_else(|| token.id.clone()),
                db_display_value: None,
                label_mismatch: false,
                linked_url: None,
                resolved_target_kind: None,
                target_uri: None,
            }
        }
    }
}

fn unverified_summary(kind: &str, id: String, label: Option<&String>) -> GroundedTokenSummary {
    GroundedTokenSummary {
        kind: kind.into(),
        id: id.clone(),
        verified: false,
        status: "unverified".into(),
        badge: None,
        title: label.cloned().unwrap_or(id),
        db_display_value: None,
        label_mismatch: false,
        linked_url: None,
        resolved_target_kind: None,
        target_uri: None,
    }
}

struct RunTokenResolver;
#[async_trait::async_trait]
impl EvidenceEntityResolver for RunTokenResolver {
    fn kind(&self) -> &'static str {
        "run"
    }

    async fn resolve(
        &self,
        ctx: &ResolverContext<'_>,
        _ws: Option<&Path>,
        token: &EvidenceTokenInput,
    ) -> GroundedTokenSummary {
        if let Ok(Some(att)) = ctx.store.experiment_attempts().get_attempt(&token.id) {
            let url = format!("custos://resource/lab?attempt={}", att.id);
            return GroundedTokenSummary {
                kind: "run".into(),
                id: token.id.clone(),
                verified: true,
                status: format!("{:?}", att.exec_state).to_ascii_lowercase(),
                badge: Some(att.experiment_id.clone()),
                title: token.label.clone().unwrap_or_else(|| att.id.clone()),
                db_display_value: None,
                label_mismatch: false,
                linked_url: Some(url.clone()),
                resolved_target_kind: Some("run".into()),
                target_uri: Some(url),
            };
        }
        if let Ok(Some(run)) = ctx.store.runs().get_run(&token.id) {
            let url = format!("custos://resource/lab?run={}", run.id);
            return GroundedTokenSummary {
                kind: "run".into(),
                id: token.id.clone(),
                verified: true,
                status: format!("{:?}", run.status).to_ascii_lowercase(),
                badge: Some("run".into()),
                title: token.label.clone().unwrap_or_else(|| run.id.clone()),
                db_display_value: None,
                label_mismatch: false,
                linked_url: Some(url.clone()),
                resolved_target_kind: Some("run".into()),
                target_uri: Some(url),
            };
        }
        unverified_summary("run", token.id.clone(), token.label.as_ref())
    }
}

struct ArtifactTokenResolver;
#[async_trait::async_trait]
impl EvidenceEntityResolver for ArtifactTokenResolver {
    fn kind(&self) -> &'static str {
        "artifact"
    }

    async fn resolve(
        &self,
        ctx: &ResolverContext<'_>,
        _ws: Option<&Path>,
        token: &EvidenceTokenInput,
    ) -> GroundedTokenSummary {
        if let Ok(Some(art)) = ctx
            .store
            .sovereign_spine()
            .get_artifact_version(&token.id, token.version)
        {
            let url = format!(
                "custos://stage?artifact={}&version={}",
                art.artifact_id, art.version
            );
            return GroundedTokenSummary {
                kind: "artifact".into(),
                id: art.artifact_id.clone(),
                verified: true,
                status: "verified".into(),
                badge: Some(format!("v{}", art.version)),
                title: art.title.clone(),
                db_display_value: Some(format!("v{}", art.version)),
                label_mismatch: false,
                linked_url: Some(url.clone()),
                resolved_target_kind: Some("artifact".into()),
                target_uri: Some(url),
            };
        }
        unverified_summary("artifact", token.id.clone(), token.label.as_ref())
    }
}

struct ClaimTokenResolver;
#[async_trait::async_trait]
impl EvidenceEntityResolver for ClaimTokenResolver {
    fn kind(&self) -> &'static str {
        "claim"
    }

    async fn resolve(
        &self,
        ctx: &ResolverContext<'_>,
        _ws: Option<&Path>,
        token: &EvidenceTokenInput,
    ) -> GroundedTokenSummary {
        let id = token.id.trim();
        if id.is_empty() {
            return unverified_summary("claim", token.id.clone(), token.label.as_ref());
        }
        #[cfg(feature = "custos-workbench-research")]
        if let Some(ref repo) = ctx.research_repo {
            if let Ok(Some(claim)) = repo.get_claim(id) {
                let url = format!("custos://resource/findings?claim={}", claim.id);
                return GroundedTokenSummary {
                    kind: "claim".into(),
                    id: claim.id.clone(),
                    verified: true,
                    status: format!("{:?}", claim.level).to_ascii_lowercase(),
                    badge: Some(format!("{:?}", claim.level)),
                    title: token.label.clone().unwrap_or(claim.statement),
                    db_display_value: Some(format!("conf={:.2}", claim.confidence_score)),
                    label_mismatch: false,
                    linked_url: Some(url.clone()),
                    resolved_target_kind: Some("claim".into()),
                    target_uri: Some(url),
                };
            }
        }
        let _ = ctx;
        unverified_summary("claim", token.id.clone(), token.label.as_ref())
    }
}

struct FileTokenResolver;
#[async_trait::async_trait]
impl EvidenceEntityResolver for FileTokenResolver {
    fn kind(&self) -> &'static str {
        "file"
    }

    async fn resolve(
        &self,
        _ctx: &ResolverContext<'_>,
        workspace_root: Option<&Path>,
        token: &EvidenceTokenInput,
    ) -> GroundedTokenSummary {
        let rel = token.path.as_deref().unwrap_or(&token.id).trim();
        let verified = match (workspace_root, rel.is_empty()) {
            (Some(root), false) => super::review_anchor::resolve_sandboxed_path(root, rel).is_ok(),
            _ => false,
        };
        let suffix = token.line.map(|l| format!(":{l}")).unwrap_or_default();
        let url = format!("custos://file?path={rel}");
        GroundedTokenSummary {
            kind: "file".into(),
            id: rel.to_string(),
            verified,
            status: if verified { "verified" } else { "unverified" }.into(),
            badge: token.line.map(|l| format!("L{l}")),
            title: token
                .label
                .clone()
                .unwrap_or_else(|| format!("{rel}{suffix}")),
            db_display_value: None,
            label_mismatch: false,
            linked_url: Some(url.clone()),
            resolved_target_kind: Some("file".into()),
            target_uri: Some(url),
        }
    }
}

struct MetricTokenResolver;
#[async_trait::async_trait]
impl EvidenceEntityResolver for MetricTokenResolver {
    fn kind(&self) -> &'static str {
        "metric"
    }

    async fn resolve(
        &self,
        ctx: &ResolverContext<'_>,
        _ws: Option<&Path>,
        token: &EvidenceTokenInput,
    ) -> GroundedTokenSummary {
        let strat_id = token.strategy.as_deref().unwrap_or(&token.id).trim();
        let metric_key = token.key.as_deref().unwrap_or("sharpe").trim();
        let db_val = lookup_quant_metric_from_port(ctx, strat_id, metric_key).await;
        let Some(actual) = db_val else {
            return unverified_summary("metric", strat_id.to_string(), token.label.as_ref());
        };
        let db_display = format!("{metric_key}={actual:.3}");
        let label_mismatch = token
            .label
            .as_deref()
            .is_some_and(|lbl| label_has_spoofed_number(lbl, actual));
        let url = format!("custos://resource/tearsheet?strategy={strat_id}");
        GroundedTokenSummary {
            kind: "metric".into(),
            id: format!("{strat_id}:{metric_key}"),
            verified: !label_mismatch,
            status: if label_mismatch {
                "mismatch"
            } else {
                "verified"
            }
            .into(),
            badge: Some(db_display.clone()),
            title: db_display.clone(),
            db_display_value: Some(db_display),
            label_mismatch,
            linked_url: Some(url.clone()),
            resolved_target_kind: Some("metric".into()),
            target_uri: Some(url),
        }
    }
}

#[cfg(feature = "custos-workbench-quant")]
async fn lookup_quant_metric_from_port(
    ctx: &ResolverContext<'_>,
    strategy_id: &str,
    metric_key: &str,
) -> Option<f64> {
    let quant = ctx.quant_port.as_ref()?;
    let sheet = quant.get_latest_tearsheet(strategy_id, "").await.ok()??;
    match metric_key.to_ascii_lowercase().as_str() {
        "sharpe" | "annualized_sharpe" => Some(sheet.annualized_sharpe),
        "dsr" | "deflated_sharpe" => Some(sheet.deflated_sharpe),
        "max_drawdown" | "max_dd" | "drawdown" => Some(sheet.max_drawdown),
        "total_return" | "return" => Some(sheet.total_return),
        "volatility" | "annualized_volatility" => Some(sheet.annualized_volatility),
        "win_rate" => Some(sheet.win_rate),
        "profit_factor" => Some(sheet.profit_factor),
        "calmar" | "calmar_ratio" => Some(sheet.calmar_ratio),
        "sortino" | "sortino_ratio" => Some(sheet.sortino_ratio),
        "omega" | "omega_ratio" => Some(sheet.omega_ratio),
        "cvar" | "cvar_95" => Some(sheet.cvar_95),
        _ => None,
    }
}

#[cfg(not(feature = "custos-workbench-quant"))]
async fn lookup_quant_metric_from_port(
    _ctx: &ResolverContext<'_>,
    _strategy_id: &str,
    _metric_key: &str,
) -> Option<f64> {
    None
}

pub fn label_has_spoofed_number(label: &str, actual: f64) -> bool {
    for part in label.split(|c: char| !c.is_ascii_digit() && c != '.' && c != '-') {
        if let Ok(parsed) = part.parse::<f64>() {
            let tol = (actual.abs() * 0.005).max(1e-4);
            if (parsed - actual).abs() > tol {
                return true;
            }
        }
    }
    false
}

struct EntityTokenResolver;
#[async_trait::async_trait]
impl EvidenceEntityResolver for EntityTokenResolver {
    fn kind(&self) -> &'static str {
        "entity"
    }

    async fn resolve(
        &self,
        ctx: &ResolverContext<'_>,
        ws: Option<&Path>,
        token: &EvidenceTokenInput,
    ) -> GroundedTokenSummary {
        let mut out = if token.id.starts_with("art_") {
            ArtifactTokenResolver.resolve(ctx, ws, token).await
        } else if token.id.starts_with("claim_") {
            ClaimTokenResolver.resolve(ctx, ws, token).await
        } else if token.id.starts_with("attempt_") {
            RunTokenResolver.resolve(ctx, ws, token).await
        } else {
            unverified_summary("entity", token.id.clone(), token.label.as_ref())
        };
        if out.resolved_target_kind.is_none() && out.kind != "entity" {
            out.resolved_target_kind = Some(out.kind.clone());
        }
        if out.target_uri.is_none() {
            out.target_uri = out.linked_url.clone();
        }
        out.kind = "entity".into();
        out
    }
}

impl LocalApiDispatcher {
    pub(crate) async fn handle_evidence_resolve_batch(&self, req: ApiRequest) -> ApiResponse {
        let Some(store) = self.kernel.sqlite_store.as_ref() else {
            return ApiResponse::error(req.id, "SQLite store unavailable");
        };
        let tokens: Vec<EvidenceTokenInput> = req
            .params
            .get("tokens")
            .cloned()
            .and_then(|v| serde_json::from_value(v).ok())
            .unwrap_or_default();
        if tokens.len() > 32 {
            return ApiResponse::error(req.id, "Too many tokens in batch (max 32)");
        }
        let ws_root = req
            .params
            .get("workspace_root")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(std::path::PathBuf::from);
        let ctx = self.resolver_context(store);
        let reg = EvidenceTokenRegistry::default();
        let mut results = Vec::with_capacity(tokens.len());
        for t in &tokens {
            results.push(reg.resolve(&ctx, ws_root.as_deref(), t).await);
        }
        ApiResponse::success(req.id, serde_json::json!({ "results": results }))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use custos_storage::SqliteTaskStore;

    #[test]
    fn metric_spoof_detector_catches_divergent_label() {
        assert!(label_has_spoofed_number("Sharpe 4.2", 0.85));
        assert!(!label_has_spoofed_number("Sharpe 0.85", 0.85));
    }

    #[tokio::test]
    async fn file_token_resolver_rejects_traversal() {
        let tmp = tempfile::tempdir().unwrap();
        let db = SqliteTaskStore::new_in_memory().unwrap();
        let ctx = ResolverContext::store_only(&db);
        let reg = EvidenceTokenRegistry::default();
        let bad = reg
            .resolve(
                &ctx,
                Some(tmp.path()),
                &EvidenceTokenInput {
                    kind: "file".into(),
                    id: "../../.ssh/id_rsa".into(),
                    strategy: None,
                    key: None,
                    path: Some("../../.ssh/id_rsa".into()),
                    line: None,
                    version: None,
                    label: None,
                },
            )
            .await;
        assert!(!bad.verified);
    }

    #[tokio::test]
    async fn claim_and_metric_resolvers_zero_footprint_and_anti_spoof() {
        let tmp = tempfile::tempdir().unwrap();
        let db_path = tmp.path().join("custos.sqlite");
        let db = SqliteTaskStore::new(db_path.to_str().unwrap()).unwrap();
        let ctx = ResolverContext::store_only(&db);
        let reg = EvidenceTokenRegistry::default();
        let fake_claim = reg
            .resolve(
                &ctx,
                None,
                &EvidenceTokenInput {
                    kind: "claim".into(),
                    id: "claim_spoofed_id".into(),
                    strategy: None,
                    key: None,
                    path: None,
                    line: None,
                    version: None,
                    label: None,
                },
            )
            .await;
        assert!(!fake_claim.verified);
        assert!(!tmp.path().join("wb_research.sqlite").exists());
        assert!(!tmp.path().join("wb_quant.sqlite").exists());
    }
}
