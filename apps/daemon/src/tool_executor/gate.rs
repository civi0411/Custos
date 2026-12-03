use super::DaemonGovernedToolExecutor;
use custos_contracts::DomainError;

#[async_trait::async_trait]
impl custos_engine::contracts::ToolGate for DaemonGovernedToolExecutor {
    async fn dispatch(
        &self,
        action: &custos_contracts::Action,
    ) -> Result<custos_engine::contracts::ExecutionResult, DomainError> {
        self.dispatch_for_task("task_default", action, "daemon_governed_gate")
            .await
    }

    async fn dispatch_for_task(
        &self,
        task_id: &str,
        action: &custos_contracts::Action,
        actor: &str,
    ) -> Result<custos_engine::contracts::ExecutionResult, DomainError> {
        use custos_engine::agent::runtime_port::{
            GovernedToolExecutor, InvocationContext, ToolResult,
        };
        let ctx = InvocationContext {
            task_id: task_id.to_string(),
            run_id: custos_contracts::new_id("run"),
            actor: actor.to_string(),
            scope: None,
        };
        self.authorize(&ctx, &action.name, &action.parameters)
            .await?;
        let res = self.execute(&ctx, &action.name, &action.parameters).await?;
        match res {
            ToolResult::Success(val) => Ok(custos_engine::contracts::ExecutionResult {
                success: true,
                output: val,
                permit_id: None,
                evidence: None,
                receipt: None,
            }),
            ToolResult::PendingApproval { attempt_id } => {
                Ok(custos_engine::contracts::ExecutionResult {
                    success: false,
                    output: serde_json::json!({ "pending_approval": attempt_id }),
                    permit_id: None,
                    evidence: None,
                    receipt: None,
                })
            }
            ToolResult::Error(err) => Ok(custos_engine::contracts::ExecutionResult {
                success: false,
                output: serde_json::json!({ "error": err }),
                permit_id: None,
                evidence: None,
                receipt: None,
            }),
        }
    }
}
