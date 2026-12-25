use custos_contracts::DomainError;

pub(crate) fn is_high_risk_write_path(raw: &str) -> bool {
    let norm = raw.trim().replace('\\', "/").to_ascii_lowercase();
    let trimmed = norm.trim_start_matches("./");
    trimmed.starts_with(".git/hooks")
        || trimmed == ".git/config"
        || trimmed.contains("/.git/hooks")
        || trimmed.ends_with("/.git/config")
        || trimmed.starts_with(".vscode/")
        || trimmed.contains("/.vscode/")
        || trimmed.starts_with(".custos/")
        || trimmed.contains("/.custos/")
        || trimmed.starts_with("oos_vault/")
        || trimmed == "oos_vault"
        || trimmed.contains("/oos_vault/")
        || trimmed
            .rsplit('/')
            .next()
            .is_some_and(|b| b == ".env" || b.starts_with(".env."))
}

pub(crate) fn is_known_workbench_tool(name: &str) -> bool {
    matches!(
        name,
        "run_backtest"
            | "quant_bars_read"
            | "quant_indicators_compute"
            | "quant_lookahead_audit"
            | "quant_dsr_calculate"
            | "quant_pbo_evaluate"
            | "quant_strategy_sweep"
            | "quant_evidence_assess"
            | "quant_factors_discover"
            | "quant_positions_read"
            | "quant_review_analyze"
            | "quant_order_propose"
            | "quant_emergency_kill_switch"
            | "quant_market_fetch_public"
            | "quant_pit_universe_save"
            | "quant_pit_fundamentals_save"
            | "search_literature"
            | "research_lookup_paper"
            | "research_list_sources"
            | "research_save_source"
            | "research_list_claims"
            | "research_propose_claim"
            | "research_verify_claim"
            | "research_save_recipe"
            | "research_save_synthesis_proposal"
            | "coding_rank_symbols"
            | "automation_list_jobs"
            | "automation_schedule_job"
            | "schedule_task"
    )
}

pub(crate) fn parse_tool_invocation(
    name: &str,
    params: &serde_json::Value,
) -> Result<(String, custos_contracts::RiskLevel, String), DomainError> {
    parse_tool_with_registry(name, params, None)
}

pub(crate) fn parse_tool_with_registry(
    name: &str,
    params: &serde_json::Value,
    registry: Option<&custos_engine::DomainPackRegistry>,
) -> Result<(String, custos_contracts::RiskLevel, String), DomainError> {
    // 1. Parameter safety check: directory traversal
    for key in &["path", "file", "target_file", "target", "dir"] {
        if let Some(val) = params.get(key).and_then(|v| v.as_str()) {
            if val.contains("..") {
                return Err(DomainError::Validation(format!(
                    "Path traversal is forbidden in parameter '{key}': '{val}'"
                )));
            }
        }
    }

    // 2. Resolve action name, risk level, and target
    if name == "mcp_call_tool" {
        let (inner_name, inner_args) = super::mcp_tool_search::unwrap_mcp_call_tool(name, params)?;
        return parse_tool_with_registry(inner_name, inner_args, registry);
    }
    if name.contains("__") {
        let risk = if custos_integrations::mcp::security::is_dangerous_tool_pattern(name) {
            custos_contracts::RiskLevel::High
        } else {
            custos_contracts::RiskLevel::Medium
        };
        let tgt = params
            .get("target")
            .or_else(|| params.get("path"))
            .or_else(|| params.get("url"))
            .and_then(|v| v.as_str())
            .unwrap_or(name);
        Ok((name.to_string(), risk, tgt.to_string()))
    } else {
        match name {
            "read_file" | "read" => {
                let tgt = params
                    .get("path")
                    .or_else(|| params.get("file"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("workspace");
                Ok((
                    "read_file".to_string(),
                    custos_contracts::RiskLevel::Low,
                    tgt.to_string(),
                ))
            }
            "write_file" | "write" => {
                let tgt = params
                    .get("path")
                    .or_else(|| params.get("file"))
                    .or_else(|| params.get("target_file"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("workspace");
                let risk = if is_high_risk_write_path(tgt) {
                    custos_contracts::RiskLevel::High
                } else {
                    custos_contracts::RiskLevel::Medium
                };
                Ok(("write_file".to_string(), risk, tgt.to_string()))
            }
            "edit_file" => {
                let tgt = params
                    .get("path")
                    .or_else(|| params.get("file"))
                    .or_else(|| params.get("target_file"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("workspace");
                let risk = if is_high_risk_write_path(tgt) {
                    custos_contracts::RiskLevel::High
                } else {
                    custos_contracts::RiskLevel::Medium
                };
                Ok(("edit_file".to_string(), risk, tgt.to_string()))
            }
            "save_note"
            | "list_notes"
            | "save_draft"
            | "propose_memory"
            | "recall_memory"
            | "search_conversation"
            | "view_image"
            | "present_ui"
            | "present_workbench_view"
            | "publish_artifact"
            | "publish_blackboard_artifact"
            | "read_blackboard_artifact"
            | "dataset_list"
            | "dataset_inspect"
            | "notebook_list_cells"
            | "notebook_upsert_cell"
            | "mcp_search_tools"
            | "list_workspaces"
            | "spawn_worker"
            | "spawn_candidate_race"
            | "manage_work_item"
            | "propose_specialist_bot"
            | "list_team_bots"
            | "delegate_to_bot"
            | "run_verifier" => {
                let tgt = params
                    .get("title")
                    .or_else(|| params.get("path"))
                    .or_else(|| params.get("file_path"))
                    .or_else(|| params.get("image_path"))
                    .or_else(|| params.get("goal"))
                    .or_else(|| params.get("persona_id"))
                    .or_else(|| params.get("verifier_id"))
                    .or_else(|| params.get("query"))
                    .or_else(|| params.get("subject"))
                    .and_then(|v| v.as_str())
                    .unwrap_or(name);
                Ok((
                    name.to_string(),
                    custos_contracts::RiskLevel::Low,
                    tgt.to_string(),
                ))
            }
            "queue_outbox" => {
                let tgt = params
                    .get("recipient")
                    .and_then(|v| v.as_str())
                    .unwrap_or("sandbox://draft_review");
                Ok((
                    "queue_outbox".to_string(),
                    custos_contracts::RiskLevel::Low,
                    tgt.to_string(),
                ))
            }
            "list_dir" | "list" | "list_files" => {
                let tgt = params
                    .get("path")
                    .or_else(|| params.get("dir"))
                    .and_then(|v| v.as_str())
                    .unwrap_or(".");
                Ok((
                    "list_dir".to_string(),
                    custos_contracts::RiskLevel::Low,
                    tgt.to_string(),
                ))
            }
            "grep_search" | "grep" | "search_files" => {
                let tgt = params.get("path").and_then(|v| v.as_str()).unwrap_or(".");
                Ok((
                    "grep_search".to_string(),
                    custos_contracts::RiskLevel::Low,
                    tgt.to_string(),
                ))
            }
            "bash" | "shell" | "exec" => {
                let cmd = params
                    .get("command")
                    .or_else(|| params.get("cmd"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("");
                let risk = if cmd.contains("mkfs")
                    || cmd.contains("dd if=")
                    || cmd.contains("format_disk")
                {
                    custos_contracts::RiskLevel::Critical
                } else {
                    custos_contracts::RiskLevel::High
                };
                Ok(("bash".to_string(), risk, cmd.to_string()))
            }
            "patch_preview" => {
                let tgt = params
                    .get("path")
                    .or_else(|| params.get("file"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("workspace");
                Ok((
                    "patch_preview".to_string(),
                    custos_contracts::RiskLevel::Low,
                    tgt.to_string(),
                ))
            }
            "ask_user" => {
                let tgt = params
                    .get("title")
                    .and_then(|v| v.as_str())
                    .unwrap_or("Owner decision");
                Ok((
                    "ask_user".to_string(),
                    custos_contracts::RiskLevel::Low,
                    tgt.to_string(),
                ))
            }
            "custos_blame_resolve" => {
                let tgt = params
                    .get("rel_path")
                    .and_then(|v| v.as_str())
                    .unwrap_or("workspace");
                Ok((
                    "custos_blame_resolve".to_string(),
                    custos_contracts::RiskLevel::Low,
                    tgt.to_string(),
                ))
            }
            "custos_list_failed_attempts" => Ok((
                "custos_list_failed_attempts".to_string(),
                custos_contracts::RiskLevel::Low,
                "experiment_attempts".to_string(),
            )),
            domain_tool => {
                // Check if domain_tool is declared by an enabled pack in registry
                if let Some(reg) = registry {
                    if reg.is_tool_registered(domain_tool) {
                        let risk = if matches!(
                            domain_tool,
                            "quant_order_propose" | "quant_emergency_kill_switch"
                        ) {
                            custos_contracts::RiskLevel::High
                        } else if domain_tool.starts_with("run_")
                            || domain_tool.starts_with("edit_")
                            || domain_tool.starts_with("schedule_")
                            || matches!(
                                domain_tool,
                                "quant_factors_discover"
                                    | "quant_market_fetch_public"
                                    | "quant_pit_universe_save"
                                    | "quant_pit_fundamentals_save"
                            )
                        {
                            custos_contracts::RiskLevel::Medium
                        } else {
                            custos_contracts::RiskLevel::Low
                        };
                        let tgt = params
                            .get("strategy_id")
                            .or_else(|| params.get("query"))
                            .or_else(|| params.get("title"))
                            .or_else(|| params.get("path"))
                            .or_else(|| params.get("target"))
                            .and_then(|v| v.as_str())
                            .unwrap_or(domain_tool);
                        return Ok((domain_tool.to_string(), risk, tgt.to_string()));
                    }
                }

                // Check if domain_tool belongs to known workbenches that are uninstalled or disabled
                if is_known_workbench_tool(domain_tool) {
                    return Err(DomainError::Unauthorized(format!(
                        "Tool '{domain_tool}' is unavailable because its workbench pack is not installed or enabled"
                    )));
                }

                Err(DomainError::Validation(format!(
                    "Unknown or unmapped tool: '{domain_tool}'"
                )))
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use crate::tool_executor::DaemonGovernedToolExecutor;

    #[test]
    fn blame_and_failed_attempts_parse_as_low_risk_readonly() {
        let (name, risk, _) = DaemonGovernedToolExecutor::parse_tool_with_registry(
            "custos_blame_resolve",
            &serde_json::json!({ "rel_path": "src/lib.rs" }),
            None,
        )
        .unwrap();
        assert_eq!(name, "custos_blame_resolve");
        assert_eq!(risk, custos_contracts::RiskLevel::Low);

        let (name2, risk2, _) = DaemonGovernedToolExecutor::parse_tool_with_registry(
            "custos_list_failed_attempts",
            &serde_json::json!({}),
            None,
        )
        .unwrap();
        assert_eq!(name2, "custos_list_failed_attempts");
        assert_eq!(risk2, custos_contracts::RiskLevel::Low);
    }

    #[test]
    fn high_risk_write_paths_require_high_risk_permit() {
        for p in [
            ".git/hooks/pre-commit",
            "repo/.git/config",
            ".vscode/tasks.json",
            ".env",
            ".env.local",
            ".custos/manifest.toml",
            "oos_vault/holdout.parquet",
        ] {
            let (_, risk, _) = DaemonGovernedToolExecutor::parse_tool_with_registry(
                "write_file",
                &serde_json::json!({ "path": p }),
                None,
            )
            .unwrap();
            assert_eq!(
                risk,
                custos_contracts::RiskLevel::High,
                "expected High for {p}"
            );
        }
        let (_, risk_ok, _) = DaemonGovernedToolExecutor::parse_tool_with_registry(
            "write_file",
            &serde_json::json!({ "path": "src/main.rs" }),
            None,
        )
        .unwrap();
        assert_eq!(risk_ok, custos_contracts::RiskLevel::Medium);
    }
}
