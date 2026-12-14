use super::super::*;

impl LocalApiDispatcher {
    #[cfg_attr(
        not(any(
            feature = "custos-workbench-quant",
            feature = "custos-workbench-research"
        )),
        allow(dead_code)
    )]
    pub(crate) fn require_pack_enabled(
        &self,
        pack_id: &str,
        req_id: &str,
    ) -> Result<(), ApiResponse> {
        let canonical = match pack_id {
            "coding" | "engineering" => "coding",
            "assistant" | "copilot" => "assistant",
            other if !other.trim().is_empty() => other,
            _ => {
                return Err(ApiResponse::error(
                    req_id,
                    format!("Unknown pack: {pack_id}"),
                ))
            }
        };
        // Check dynamic enablement in persistent store first
        if let Some(store) = self.kernel.sqlite_store.as_ref() {
            if let Ok(enabled_components) = store.packages().list_enabled_components() {
                let is_enabled = enabled_components.iter().any(|c| match c.as_str() {
                    "quant" if canonical == "quant" => true,
                    "research" if canonical == "research" => true,
                    "coding" | "engineering" if canonical == "coding" => true,
                    "assistant" | "copilot" if canonical == "assistant" => true,
                    other => other == canonical,
                });
                if !is_enabled {
                    return Err(ApiResponse::error(
                        req_id,
                        format!("pack_disabled: The '{pack_id}' workbench is not installed or enabled on this profile"),
                    ));
                }
            }
        }
        self.ensure_workbench_awake(canonical);
        if self.workbenches.pack_registry.has_pack(canonical) {
            Ok(())
        } else {
            Err(ApiResponse::error(
                req_id,
                format!("pack_disabled: The '{pack_id}' workbench is not installed or enabled on this profile"),
            ))
        }
    }

    pub(crate) async fn handle_workbench_catalog(&self, req: ApiRequest) -> ApiResponse {
        match req.method.as_str() {
            METHOD_PACKS_MANIFESTS_LIST
            | "packs.manifests.list"
            | "custos.packs.manifests.list" => {
                let manifests = self.workbenches.pack_registry.list_packs();
                match serde_json::to_value(&manifests) {
                    Ok(val) => ApiResponse::success(req.id, val),
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            METHOD_PACKS_JOBS_LIST | "packs.jobs.list" | "custos.packs.jobs.list" => {
                let filter_lens = req.params.get("lens").and_then(|v| v.as_str());
                let filter_pack = req.params.get("pack_id").and_then(|v| v.as_str());
                let all_jobs = self.workbenches.pack_registry.list_all_jobs();
                let mut catalog_items = Vec::new();

                for job in all_jobs {
                    if let Some(fl) = filter_lens {
                        let matches_lens = match &job.lens {
                            custos_contracts::WorkbenchLens::Coding => {
                                fl.eq_ignore_ascii_case("coding") || fl.eq_ignore_ascii_case("code")
                            }
                            custos_contracts::WorkbenchLens::Research => {
                                fl.eq_ignore_ascii_case("research")
                            }
                            custos_contracts::WorkbenchLens::Assistant => {
                                fl.eq_ignore_ascii_case("assistant")
                                    || fl.eq_ignore_ascii_case("chat")
                            }
                            custos_contracts::WorkbenchLens::Quant => {
                                fl.eq_ignore_ascii_case("quant")
                                    || fl.eq_ignore_ascii_case("trading")
                            }
                            custos_contracts::WorkbenchLens::Custom(id) => {
                                fl.eq_ignore_ascii_case(id.as_str())
                            }
                        };

                        if !matches_lens {
                            continue;
                        }
                    }

                    if let Some(fp) = filter_pack {
                        if !job.job_id.starts_with(fp) {
                            continue;
                        }
                    }

                    let (status, reason) = super::job_runner::classify_job_operational_status(
                        job.job_id.as_str(),
                        self.kernel.workflow.is_some(),
                    );

                    catalog_items.push(PacksJobCatalogItem {
                        job_id: job.job_id,
                        lens: job.lens,
                        name: job.name,
                        description: job.description,
                        primary_role: job.primary_role,
                        recommended_topology: job.recommended_topology,
                        status,
                        degradation_reason: reason,
                        required_inputs: job.required_inputs,
                        expected_artifacts: job.expected_artifacts,
                        required_verifiers: job.required_verifiers,
                        acceptance_rubric: job.acceptance_rubric,
                    });
                }

                match serde_json::to_value(&catalog_items) {
                    Ok(val) => ApiResponse::success(req.id, val),
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            METHOD_PACKS_JOBS_GET | "packs.jobs.get" | "custos.packs.jobs.get" => {
                let job_id = match req.params.get("job_id").and_then(|v| v.as_str()) {
                    Some(id) if !id.trim().is_empty() => id,
                    _ => return ApiResponse::error(req.id, "Missing job_id parameter"),
                };

                match self.workbenches.pack_registry.get_job(job_id) {
                    Some(job) => {
                        let (status, reason) = super::job_runner::classify_job_operational_status(
                            job.job_id.as_str(),
                            self.kernel.workflow.is_some(),
                        );

                        let item = PacksJobCatalogItem {
                            job_id: job.job_id,
                            lens: job.lens,
                            name: job.name,
                            description: job.description,
                            primary_role: job.primary_role,
                            recommended_topology: job.recommended_topology,
                            status,
                            degradation_reason: reason,
                            required_inputs: job.required_inputs,
                            expected_artifacts: job.expected_artifacts,
                            required_verifiers: job.required_verifiers,
                            acceptance_rubric: job.acceptance_rubric,
                        };

                        match serde_json::to_value(&item) {
                            Ok(val) => ApiResponse::success(req.id, val),
                            Err(e) => ApiResponse::error(req.id, e.to_string()),
                        }
                    }
                    None => {
                        ApiResponse::error(req.id, format!("Workbench Job '{job_id}' not found"))
                    }
                }
            }
            METHOD_PACKS_ROLES_LIST | "packs.roles.list" | "custos.packs.roles.list" => {
                let filter_pack = req.params.get("pack_id").and_then(|v| v.as_str());
                let roles = if let Some(pid) = filter_pack {
                    match self.workbenches.pack_registry.get_pack(pid) {
                        Some(pack) => pack.roles(),
                        None => {
                            return ApiResponse::error(
                                req.id,
                                format!("Domain pack '{pid}' not found"),
                            )
                        }
                    }
                } else {
                    self.workbenches.pack_registry.list_all_roles()
                };

                match serde_json::to_value(&roles) {
                    Ok(val) => ApiResponse::success(req.id, val),
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            METHOD_PACKS_JOBS_RUN | "packs.jobs.run" | "custos.packs.jobs.run" => {
                self.execute_workbench_job_run(req).await
            }
            unknown => ApiResponse::error(req.id, format!("Unknown method: {unknown}")),
        }
    }
}

pub(crate) fn enabled_template_workbenches(
    store: &custos_storage::SqliteTaskStore,
) -> std::collections::HashSet<String> {
    let mut allowed: std::collections::HashSet<String> =
        ["assistant".to_string()].into_iter().collect();
    if let Ok(enabled) = store.packages().list_enabled_components() {
        for comp in enabled {
            let canonical = super::package_reconcile::canonical_component_id(&comp);
            allowed.insert(canonical.to_string());
        }
    }
    allowed
}

pub(crate) fn template_is_enabled(
    tpl: &custos_contracts::oi::SuperBotTemplate,
    enabled: &std::collections::HashSet<String>,
) -> bool {
    if tpl.role_tier == custos_contracts::oi::PersonaRoleTier::Boss {
        return true;
    }
    let wb = super::package_reconcile::canonical_component_id(tpl.workbench.as_str());
    enabled.contains(wb)
}

pub(crate) fn filter_enabled_superbot_templates(
    store: &custos_storage::SqliteTaskStore,
) -> Vec<custos_contracts::oi::SuperBotTemplate> {
    let enabled = enabled_template_workbenches(store);
    custos_contracts::oi::builtin_superbot_templates()
        .into_iter()
        .filter(|t| template_is_enabled(t, &enabled))
        .collect()
}
