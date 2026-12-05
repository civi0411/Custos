use crate::api::*;
use custos_contracts::authority::action::Assurance;
use custos_contracts::{ActionIntent, Permit, RiskClass, RiskLevel};
use custos_engine::contracts::storage::OutboxEntry;

pub(crate) async fn dispatch_sandbox_recipient(
    dispatcher: &LocalApiDispatcher,
    entry: &OutboxEntry,
    tool_name: &str,
    payload_str: &str,
) -> Result<serde_json::Value, String> {
    let args: serde_json::Value = serde_json::from_str(payload_str)
        .unwrap_or_else(|_| serde_json::json!({ "payload": payload_str }));

    if tool_name.contains("__") {
        let ctx = custos_integrations::mcp::ToolCallContext::new(&entry.id, &entry.id);
        return match dispatcher
            .workbenches
            .mcp_hub
            .dispatch_call(tool_name, Some(args), &ctx)
            .await
        {
            Ok(res) if res.is_error == Some(true) => Err(format!(
                "MCP sandbox tool '{tool_name}' returned error: {:?}",
                res.content
            )),
            Ok(res) => Ok(serde_json::to_value(&res).unwrap_or_else(|_| {
                serde_json::json!({ "success": true, "tool": tool_name })
            })),
            Err(e) => Err(format!("MCP sandbox dispatch failed: {e}")),
        };
    }

    if tool_name == "draft_review" {
        return Ok(serde_json::json!({
            "status": "reviewed",
            "tool": "draft_review",
            "entry_id": entry.id,
            "approved_payload": args,
        }));
    }

    let prefer_developer_sandbox = matches!(
        tool_name,
        "bash" | "edit_file" | "read_file" | "write_file" | "list_dir" | "patch_preview"
    );

    if !prefer_developer_sandbox {
        for pack_id in ["assistant", "coding", "research", "quant"] {
            if let Some(pack) = dispatcher.workbenches.pack_registry.get_pack(pack_id) {
                if pack.tool_declarations().iter().any(|decl| {
                    decl.get("function")
                        .and_then(|f| f.get("name"))
                        .and_then(|n| n.as_str())
                        == Some(tool_name)
                }) {
                    return pack
                        .execute_tool(tool_name, &args)
                        .await
                        .map_err(|e| e.to_string());
                }
            }
        }
    }

    if let Some(ref sandbox) = dispatcher.env.sandbox {
        let target = args
            .get("path")
            .or_else(|| args.get("file"))
            .or_else(|| args.get("command"))
            .and_then(|v| v.as_str())
            .unwrap_or(tool_name)
            .to_string();
        let mut intent = ActionIntent::new(
            entry.action_id.clone(),
            tool_name.to_string(),
            target,
            args,
            RiskLevel::High,
        )
        .with_task_id(entry.task_id.clone());
        intent.assurance = Assurance::CustosMediated;
        intent.idempotency_key = entry.idempotency_key.clone();
        let mut permit = Permit::new(
            entry.task_id.clone(),
            entry.action_id.clone(),
            tool_name.to_string(),
            None,
            RiskClass::High,
            60,
        );
        permit.argument_digest = intent.argument_digest();
        permit.idempotency_key = entry.idempotency_key.clone();
        return sandbox
            .execute(&intent, &permit)
            .await
            .map(|r| {
                r.output_data
                    .unwrap_or_else(|| serde_json::json!({ "status": "ok" }))
            })
            .map_err(|e| e.to_string());
    }

    Err(format!(
        "Sandbox internal tool '{tool_name}' is not registered in any enabled workbench pack or sandbox adapter"
    ))
}
