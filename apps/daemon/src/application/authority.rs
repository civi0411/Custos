use super::{ApiRequest, ApiResponse, LocalApiDispatcher};
use crate::api::contexts::DaemonBroadcastEvent;
use chrono::{Duration, Utc};
use custos_contracts::Grant;

impl LocalApiDispatcher {
    pub(crate) async fn handle_authority(&self, req: ApiRequest) -> ApiResponse {
        match req.method.as_str() {
            "v1.authority.grants.list" => {
                let task_id = req.params.get("task_id").and_then(|v| v.as_str());
                let grants = self.kernel.grants.list(task_id);
                ApiResponse::success(req.id, serde_json::json!({ "grants": grants }))
            }
            "v1.authority.grants.create" => {
                let task_id = req
                    .params
                    .get("task_id")
                    .and_then(|v| v.as_str())
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .unwrap_or("global")
                    .to_string();
                let grantee = match req
                    .params
                    .get("grantee")
                    .and_then(|v| v.as_str())
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                {
                    Some(g) => g.to_string(),
                    None => return ApiResponse::error(req.id, "Missing grantee parameter"),
                };
                let capability = match req
                    .params
                    .get("capability")
                    .and_then(|v| v.as_str())
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                {
                    Some(c) => c.to_string(),
                    None => return ApiResponse::error(req.id, "Missing capability parameter"),
                };
                let constraints = req
                    .params
                    .get("constraints")
                    .cloned()
                    .unwrap_or_else(|| serde_json::json!({}));
                let expires_at =
                    if let Some(raw) = req.params.get("expires_at").and_then(|v| v.as_str()) {
                        match chrono::DateTime::parse_from_rfc3339(raw) {
                            Ok(dt) => Some(dt.with_timezone(&Utc)),
                            Err(e) => {
                                return ApiResponse::error(
                                    req.id,
                                    format!("Invalid expires_at RFC3339 timestamp: {e}"),
                                )
                            }
                        }
                    } else if let Some(ttl_secs) =
                        req.params.get("ttl_seconds").and_then(|v| v.as_i64())
                    {
                        if !(1..=2_592_000).contains(&ttl_secs) {
                            return ApiResponse::error(
                                req.id,
                                "ttl_seconds must be between 1 and 2592000 (30 days)",
                            );
                        }
                        Some(Utc::now() + Duration::seconds(ttl_secs))
                    } else {
                        Some(Utc::now() + Duration::days(7))
                    };

                let grant = Grant::new(task_id, grantee, capability, constraints, expires_at);
                let grant_id = grant.id.clone();
                if let Err(error) = self.kernel.grants.try_insert(grant.clone()) {
                    return ApiResponse::error(
                        req.id,
                        format!("Authority grant could not be durably stored: {error}"),
                    );
                }
                let _ = self
                    .kernel
                    .event_bus
                    .send(DaemonBroadcastEvent::GrantUpdated {
                        id: grant_id,
                        action: "created".into(),
                    });
                ApiResponse::success(req.id, serde_json::json!({ "grant": grant }))
            }
            "v1.authority.grants.revoke" => {
                let id = match req
                    .params
                    .get("id")
                    .or_else(|| req.params.get("grant_id"))
                    .and_then(|v| v.as_str())
                {
                    Some(id) if !id.trim().is_empty() => id,
                    _ => return ApiResponse::error(req.id, "Missing id parameter"),
                };
                let revoked = match self.kernel.grants.try_revoke(id) {
                    Ok(revoked) => revoked,
                    Err(error) => {
                        return ApiResponse::error(
                            req.id,
                            format!(
                                "Authority grant revocation could not be durably stored: {error}"
                            ),
                        )
                    }
                };
                if revoked {
                    let _ = self
                        .kernel
                        .event_bus
                        .send(DaemonBroadcastEvent::GrantUpdated {
                            id: id.to_string(),
                            action: "revoked".into(),
                        });
                }
                ApiResponse::success(req.id, serde_json::json!({ "id": id, "revoked": revoked }))
            }
            unknown => ApiResponse::error(req.id, format!("Unknown authority method: {unknown}")),
        }
    }
}

#[cfg(test)]
mod tests {
    use custos_contracts::Grant;

    #[test]
    fn grant_new_respects_expiry_and_validity() {
        let valid = Grant::new(
            "task-1".into(),
            "persona:researcher".into(),
            "tool.shell".into(),
            serde_json::json!({ "target": "/tmp" }),
            Some(chrono::Utc::now() + chrono::Duration::days(7)),
        );
        assert!(valid.is_valid());
        let expired = Grant::new(
            "task-1".into(),
            "persona:researcher".into(),
            "tool.shell".into(),
            serde_json::json!({}),
            Some(chrono::Utc::now() - chrono::Duration::seconds(5)),
        );
        assert!(!expired.is_valid());
    }
}
