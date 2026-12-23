use super::super::*;

impl LocalApiDispatcher {
    pub(crate) async fn handle_package_management(&self, req: ApiRequest) -> ApiResponse {
        match req.method.as_str() {
            "packages.list_inventory"
            | "v1.packages.list_inventory"
            | "custos.packages.list_inventory" => {
                let store = match self.kernel.sqlite_store.as_ref() {
                    Some(s) => s,
                    None => return ApiResponse::error(req.id, "SqliteTaskStore not configured"),
                };
                for admitted in
                    super::package_reconcile::reconcile_local_disk_packages_with(store, |id| {
                        self.validate_pack_capabilities(id).is_ok()
                    })
                {
                    Self::ensure_module_registered(&admitted);
                    if let Some(pack) = custos_engine::resolve_pack_by_id(&admitted) {
                        self.workbenches.pack_registry.register(pack);
                    }
                    match self.activate_workbench_resources(&admitted) {
                        Ok(()) => {
                            self.sync_pack_verifiers();
                        }
                        Err(error) => {
                            self.workbenches.pack_registry.unregister(&admitted);
                            tracing::error!(component_id = %admitted, %error, "Enabled workbench is degraded because runtime initialization failed");
                        }
                    }
                }
                match store.packages().list_inventory() {
                    Ok(raw_items) => {
                        let packages_dir = super::package_reconcile::resolve_packages_dir(store);
                        let check_disk = !store.db().is_memory();
                        let mut by_id = super::package_reconcile::deduplicate_inventory(raw_items);
                        let mut ordered_ids: Vec<String> =
                            super::package_reconcile::FIRST_PARTY_WORKBENCHES
                                .iter()
                                .map(|s| (*s).to_string())
                                .collect();
                        let mut extras: Vec<String> = by_id
                            .keys()
                            .filter(|k| !ordered_ids.contains(*k))
                            .cloned()
                            .collect();
                        extras.sort();
                        ordered_ids.extend(extras);

                        let json_items: Vec<_> = ordered_ids
                            .into_iter()
                            .map(|cid| {
                                let item = by_id.remove(&cid);
                                let state = item
                                    .as_ref()
                                    .map(|r| r.state.as_str())
                                    .unwrap_or(if cid == "assistant" {
                                        "builtin"
                                    } else {
                                        "not_installed"
                                    });
                                let enabled_in_profile =
                                    item.as_ref().and_then(|r| r.enabled_in_profile.clone());
                                let is_enabled = if cid == "assistant" {
                                    true
                                } else {
                                    (state == "builtin" || state == "installed")
                                        && enabled_in_profile.as_deref() != Some("0")
                                };
                                let compiled_in =
                                    super::package_reconcile::is_workbench_compiled_in(&cid);
                                let installed_on_disk = if check_disk {
                                    super::package_reconcile::is_installed_on_disk(
                                        &packages_dir,
                                        &cid,
                                    )
                                } else {
                                    item.as_ref()
                                        .and_then(|r| r.installed_path.as_deref())
                                        .is_some_and(|p| !p.is_empty())
                                };
                                let explicitly_uninstalled = state == "not_installed"
                                    && !installed_on_disk
                                    && store
                                        .packages()
                                        .latest_lifecycle_event(&cid)
                                        .ok()
                                        .flatten()
                                        .as_deref()
                                        == Some("uninstalled");
                                let availability = super::package_reconcile::compute_availability(
                                    &cid,
                                    state,
                                    is_enabled,
                                    installed_on_disk,
                                    !explicitly_uninstalled
                                        && (compiled_in
                                            || super::package_reconcile::has_local_dist_archive(
                                                &cid, "0.1.0",
                                            )),
                                );
                                let breakdown =
                                    super::workbench_storage::workbench_storage_breakdown(
                                        store, &cid,
                                    );
                                let quota_bytes = custos_engine::ModuleRegistry::global()
                                    .get(&cid)
                                    .map(|m| m.storage_manifest().default_quota_bytes)
                                    .unwrap_or(0);
                                let degraded_reason = self.workbenches.init_error(&cid);
                                serde_json::json!({
                                    "component_id": cid,
                                    "version": item.as_ref().map(|r| r.version.as_str()).unwrap_or("0.1.0"),
                                    "channel": item.as_ref().map(|r| r.channel.as_str()),
                                    "state": state,
                                    "availability": availability,
                                    "degraded": degraded_reason.is_some(),
                                    "degraded_reason": degraded_reason,
                                    "compiled_in": compiled_in,
                                    "installed_on_disk": installed_on_disk,
                                    "platform": item.as_ref().and_then(|r| r.platform.as_deref()),
                                    "artifact_digest": item.as_ref().and_then(|r| r.artifact_digest.as_deref()),
                                    "installed_path": item.as_ref().and_then(|r| r.installed_path.as_deref()),
                                    "enabled_in_profile": enabled_in_profile,
                                    "is_enabled": is_enabled,
                                    "db_bytes": breakdown.total_bytes,
                                    "sqlite_bytes": breakdown.sqlite_bytes,
                                    "dataset_bytes": breakdown.dataset_bytes,
                                    "index_bytes": breakdown.index_bytes,
                                    "quota_bytes": quota_bytes,
                                    "installed_at": item.as_ref().and_then(|r| r.installed_at.as_deref()),
                                    "updated_at": item.as_ref().map(|r| r.updated_at.as_str()),
                                })
                            })
                            .collect();
                        ApiResponse::success(req.id, serde_json::json!({ "items": json_items }))
                    }
                    Err(e) => ApiResponse::error(req.id, e.to_string()),
                }
            }
            "packages.install" | "v1.packages.install" | "custos.packages.install" => {
                let store = match self.kernel.sqlite_store.as_ref() {
                    Some(s) => s,
                    None => return ApiResponse::error(req.id, "SqliteTaskStore not configured"),
                };
                let component_id = match super::package_reconcile::parse_component_id(
                    req.params.get("component_id").and_then(|v| v.as_str()),
                ) {
                    Ok(id) => id,
                    Err(msg) => return ApiResponse::error(req.id, msg),
                };
                let version = match super::package_reconcile::parse_package_version(
                    req.params.get("version").and_then(|v| v.as_str()),
                ) {
                    Ok(v) => v,
                    Err(msg) => return ApiResponse::error(req.id, msg),
                };
                let platform = req
                    .params
                    .get("platform")
                    .and_then(|v| v.as_str())
                    .unwrap_or(std::env::consts::OS);
                let source_url = req.params.get("source_url").and_then(|v| v.as_str());
                let expected_digest = req.params.get("expected_digest").and_then(|v| v.as_str());
                let command_id = format!(
                    "cmd_install_{}_{}",
                    component_id,
                    custos_contracts::new_id("inst")
                );

                // 1. Record activation intent
                if let Err(e) = store.packages().record_activation_intent(
                    component_id,
                    version,
                    platform,
                    &command_id,
                ) {
                    return ApiResponse::error(
                        req.id,
                        format!("Failed to record activation intent: {e}"),
                    );
                }

                let root_dir = custos_protocol::profile::custos_home_dir();

                // 2. Physical transfer & validation
                let (installed_path_str, actual_digest_str) = if let (Some(url), Some(digest)) =
                    (source_url, expected_digest)
                {
                    let adapter =
                        custos_integrations::host::packages::installer::LocalPackageTransferAdapter::new(&root_dir);
                    use custos_engine::contracts::packages::PackageTransferPort;
                    let staged = match adapter.download_to_staging(url, component_id, None).await {
                        Ok(staged) => staged,
                        Err(e) => {
                            let _ = store.packages().mark_failed(
                                component_id,
                                version,
                                platform,
                                &e.to_string(),
                            );
                            return ApiResponse::error(req.id, format!("Download failed: {e}"));
                        }
                    };
                    if let Err(e) = adapter.verify_staged(&staged, digest).await {
                        let _ = store.packages().mark_failed(
                            component_id,
                            version,
                            platform,
                            &e.to_string(),
                        );
                        return ApiResponse::error(
                            req.id,
                            format!("Digest verification failed: {e}"),
                        );
                    }
                    let actual_digest = staged.actual_digest.clone();
                    match adapter.promote_staged(staged, component_id, version).await {
                        Ok(installed) => (installed.0.display().to_string(), Some(actual_digest)),
                        Err(e) => {
                            let _ = store.packages().mark_failed(
                                component_id,
                                version,
                                platform,
                                &e.to_string(),
                            );
                            return ApiResponse::error(req.id, format!("Promotion failed: {e}"));
                        }
                    }
                } else {
                    // Check if package already exists physically on disk with a valid bundle/worker/manifest
                    let target_dir = root_dir.join("packages").join(component_id).join(version);
                    if let Err(err_msg) = super::package_reconcile::materialize_local_package(
                        component_id,
                        version,
                        &root_dir,
                        &target_dir,
                    )
                    .await
                    {
                        tracing::debug!(component_id, version, %err_msg, "Local archive/module staging probe skipped");
                    }
                    let verified_path = [
                        target_dir.join("package.bundle"),
                        target_dir.join("bin").join("custos-worker"),
                        target_dir.join("bin").join("custos-worker.exe"),
                        target_dir.join("custos-worker"),
                        target_dir.join("custos-worker.exe"),
                        target_dir.join("manifest").join("manifest.json"),
                        target_dir.join("manifest.json"),
                    ]
                    .into_iter()
                    .find(|p| p.is_file());

                    if let Some(file_path) = verified_path {
                        let bytes = match std::fs::read(&file_path) {
                            Ok(b) => b,
                            Err(e) => {
                                let _ = store.packages().mark_failed(
                                    component_id,
                                    version,
                                    platform,
                                    &e.to_string(),
                                );
                                return ApiResponse::error(
                                    req.id,
                                    format!("Failed reading verified local artifact: {e}"),
                                );
                            }
                        };
                        use sha2::{Digest, Sha256};
                        let mut hasher = Sha256::new();
                        hasher.update(&bytes);
                        let digest = format!("sha256:{:x}", hasher.finalize());
                        (target_dir.display().to_string(), Some(digest))
                    } else {
                        let reason = format!(
                            "Cannot install package '{component_id}': no source URL or digest specified and no verified local package found in {}",
                            target_dir.display()
                        );
                        let _ =
                            store
                                .packages()
                                .mark_failed(component_id, version, platform, &reason);
                        return ApiResponse::error(req.id, reason);
                    }
                };

                // 3. Commit installed in DB and register installed module on demand
                if let Err(e) = store.packages().commit_installed(
                    component_id,
                    version,
                    platform,
                    actual_digest_str.as_deref(),
                    &installed_path_str,
                ) {
                    return ApiResponse::error(
                        req.id,
                        format!("Failed to commit package installation: {e}"),
                    );
                }
                Self::ensure_module_registered(component_id);
                // Auto-activate immediately on install when required capabilities are satisfied
                let activated = if self.validate_pack_capabilities(component_id).is_ok()
                    && store.packages().enable(component_id).is_ok()
                {
                    if let Some(pack) = custos_engine::resolve_pack_by_id(component_id) {
                        self.workbenches.pack_registry.register(pack);
                    }
                    if let Err(error) = self.activate_workbench_resources(component_id) {
                        self.workbenches.set_hibernated(component_id, true);
                        self.workbenches.pack_registry.unregister(component_id);
                        let _ = store.packages().disable(component_id);
                        return ApiResponse::error(
                            req.id,
                            format!("Installed workbench could not initialize: {error}"),
                        );
                    }
                    self.sync_pack_verifiers();
                    true
                } else {
                    false
                };
                let _ = self.kernel.event_bus.send(
                    crate::api::contexts::DaemonBroadcastEvent::DomainDataUpdated {
                        workbench_id: component_id.to_string(),
                        topic: "packages".into(),
                        workspace_id: None,
                        task_id: None,
                        actor: None,
                    },
                );
                ApiResponse::success(
                    req.id,
                    serde_json::json!({
                        "status": "installed",
                        "activated": activated,
                        "component_id": component_id,
                        "version": version,
                        "command_id": command_id,
                        "installed_path": installed_path_str,
                    }),
                )
            }
            "packages.cancel_install"
            | "v1.packages.cancel_install"
            | "custos.packages.cancel_install" => {
                let store = match self.kernel.sqlite_store.as_ref() {
                    Some(s) => s,
                    None => return ApiResponse::error(req.id, "SqliteTaskStore not configured"),
                };
                let component_id = match super::package_reconcile::parse_component_id(
                    req.params.get("component_id").and_then(|v| v.as_str()),
                ) {
                    Ok(id) => id,
                    Err(msg) => return ApiResponse::error(req.id, msg),
                };
                let version = match super::package_reconcile::parse_package_version(
                    req.params.get("version").and_then(|v| v.as_str()),
                ) {
                    Ok(v) => v,
                    Err(msg) => return ApiResponse::error(req.id, msg),
                };
                let platform = req
                    .params
                    .get("platform")
                    .and_then(|v| v.as_str())
                    .unwrap_or(std::env::consts::OS);
                if let Err(e) = store.packages().mark_failed(
                    component_id,
                    version,
                    platform,
                    "Installation cancelled by user",
                ) {
                    return ApiResponse::error(req.id, e.to_string());
                }
                ApiResponse::success(
                    req.id,
                    serde_json::json!({ "status": "cancelled", "component_id": component_id }),
                )
            }
            "packages.enable" | "v1.packages.enable" | "custos.packages.enable" => {
                let store = match self.kernel.sqlite_store.as_ref() {
                    Some(s) => s,
                    None => return ApiResponse::error(req.id, "SqliteTaskStore not configured"),
                };
                let component_id = match super::package_reconcile::parse_component_id(
                    req.params.get("component_id").and_then(|v| v.as_str()),
                ) {
                    Ok(id) => id,
                    Err(msg) => return ApiResponse::error(req.id, msg),
                };
                let existing_rows = store.packages().list_inventory().unwrap_or_default();
                let has_usable_row = existing_rows.iter().any(|item| {
                    item.component_id == component_id
                        && matches!(
                            item.state.as_str(),
                            "builtin" | "installed" | "disabled" | "discovered"
                        )
                });
                let compiled_in = super::package_reconcile::is_first_party_specialist(component_id)
                    && super::package_reconcile::is_workbench_compiled_in(component_id);
                let has_archive = super::package_reconcile::is_first_party_specialist(component_id)
                    && super::package_reconcile::has_local_dist_archive(component_id, "0.1.0");
                if has_usable_row || compiled_in || has_archive {
                    Self::ensure_module_registered(component_id);
                }
                if let Err(err_msg) = self.validate_pack_capabilities(component_id) {
                    return ApiResponse::error(req.id, err_msg);
                }
                if !has_usable_row && (compiled_in || has_archive) {
                    let installed_path = if compiled_in {
                        format!("bundled://{component_id}/0.1.0")
                    } else {
                        let root_dir = custos_protocol::profile::custos_home_dir();
                        let target_dir = root_dir.join("packages").join(component_id).join("0.1.0");
                        if let Err(err_msg) = super::package_reconcile::materialize_local_package(
                            component_id,
                            "0.1.0",
                            &root_dir,
                            &target_dir,
                        )
                        .await
                        {
                            return ApiResponse::error(
                                req.id,
                                format!(
                                    "Failed to materialize bundled workbench '{component_id}': {err_msg}"
                                ),
                            );
                        }
                        target_dir.display().to_string()
                    };
                    if let Err(e) = store.packages().commit_installed(
                        component_id,
                        "0.1.0",
                        std::env::consts::OS,
                        None,
                        &installed_path,
                    ) {
                        return ApiResponse::error(req.id, e.to_string());
                    }
                }
                if let Err(e) = store.packages().enable(component_id) {
                    return ApiResponse::error(req.id, e.to_string());
                }
                // Build and migrate the runtime resources before exposing the pack as ready.
                Self::ensure_module_registered(component_id);
                if let Some(pack) = custos_engine::resolve_pack_by_id(component_id) {
                    self.workbenches.pack_registry.register(pack);
                }
                if let Err(error) = self.activate_workbench_resources(component_id) {
                    self.workbenches.set_hibernated(component_id, true);
                    self.workbenches.pack_registry.unregister(component_id);
                    let rollback_error = store.packages().disable(component_id).err();
                    let detail = rollback_error
                        .map(|rollback| {
                            format!("{error}; failed to persist disabled state: {rollback}")
                        })
                        .unwrap_or_else(|| error.to_string());
                    return ApiResponse::error(
                        req.id,
                        format!("Workbench was not activated: {detail}"),
                    );
                }
                self.sync_pack_verifiers();
                let _ = self.kernel.event_bus.send(
                    crate::api::contexts::DaemonBroadcastEvent::DomainDataUpdated {
                        workbench_id: component_id.to_string(),
                        topic: "packages".into(),
                        workspace_id: None,
                        task_id: None,
                        actor: None,
                    },
                );
                ApiResponse::success(
                    req.id,
                    serde_json::json!({ "status": "enabled", "component_id": component_id }),
                )
            }
            "packages.disable" | "v1.packages.disable" | "custos.packages.disable" => {
                let store = match self.kernel.sqlite_store.as_ref() {
                    Some(s) => s,
                    None => return ApiResponse::error(req.id, "SqliteTaskStore not configured"),
                };
                let component_id = match super::package_reconcile::parse_component_id(
                    req.params.get("component_id").and_then(|v| v.as_str()),
                ) {
                    Ok(id) => id,
                    Err(msg) => return ApiResponse::error(req.id, msg),
                };
                if let Err(err_msg) = super::package_reconcile::ensure_no_running_workbench_tasks(
                    store,
                    component_id,
                    "disable",
                ) {
                    return ApiResponse::error(req.id, err_msg);
                }
                if let Err(e) = store.packages().disable(component_id) {
                    return ApiResponse::error(req.id, e.to_string());
                }
                let canonical = super::package_reconcile::canonical_pack_id(component_id);
                // The module catalog describes compiled capabilities. Disable only this runtime.
                self.workbenches.pack_registry.unregister(canonical);
                self.workbenches.pack_registry.unregister(component_id);
                self.release_workbench_resources(canonical).await;
                if canonical != component_id {
                    self.release_workbench_resources(component_id).await;
                }
                store.db().checkpoint_workbench_sqlite(component_id);
                let _ = self.kernel.event_bus.send(
                    crate::api::contexts::DaemonBroadcastEvent::DomainDataUpdated {
                        workbench_id: component_id.to_string(),
                        topic: "packages".into(),
                        workspace_id: None,
                        task_id: None,
                        actor: None,
                    },
                );
                ApiResponse::success(
                    req.id,
                    serde_json::json!({ "status": "disabled", "component_id": component_id }),
                )
            }
            "packages.uninstall" | "v1.packages.uninstall" | "custos.packages.uninstall" => {
                let store = match self.kernel.sqlite_store.as_ref() {
                    Some(s) => s,
                    None => return ApiResponse::error(req.id, "SqliteTaskStore not configured"),
                };
                let component_id = match super::package_reconcile::parse_component_id(
                    req.params.get("component_id").and_then(|v| v.as_str()),
                ) {
                    Ok(id) => id,
                    Err(msg) => return ApiResponse::error(req.id, msg),
                };
                if component_id == "assistant" || component_id == "copilot" {
                    return ApiResponse::error(
                        req.id,
                        "Built-in 'assistant' core workbench cannot be uninstalled",
                    );
                }
                if let Err(err_msg) = super::package_reconcile::ensure_no_running_workbench_tasks(
                    store,
                    component_id,
                    "uninstall",
                ) {
                    return ApiResponse::error(req.id, err_msg);
                }
                let purge_data = req
                    .params
                    .get("purge_data")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false);
                let canonical = super::package_reconcile::canonical_pack_id(component_id);
                // The module catalog describes compiled capabilities. Disable only this runtime.
                self.workbenches.pack_registry.unregister(canonical);
                self.workbenches.pack_registry.unregister(component_id);
                self.release_workbench_resources(canonical).await;
                if canonical != component_id {
                    self.release_workbench_resources(component_id).await;
                }
                if let Err(e) = store.packages().uninstall(component_id) {
                    return ApiResponse::error(req.id, e.to_string());
                }
                let (reclaimed_package_bytes, reclaimed_db_bytes) =
                    super::package_reconcile::reclaim_uninstalled_package_bytes(
                        store,
                        component_id,
                        purge_data,
                    )
                    .await;
                let _ = self.kernel.event_bus.send(
                    crate::api::contexts::DaemonBroadcastEvent::DomainDataUpdated {
                        workbench_id: component_id.to_string(),
                        topic: "packages".into(),
                        workspace_id: None,
                        task_id: None,
                        actor: None,
                    },
                );
                ApiResponse::success(
                    req.id,
                    serde_json::json!({
                        "status": "uninstalled",
                        "component_id": component_id,
                        "purged_data": purge_data,
                        "reclaimed_package_bytes": reclaimed_package_bytes,
                        "reclaimed_db_bytes": reclaimed_db_bytes,
                    }),
                )
            }
            unknown => ApiResponse::error(req.id, format!("Unknown method: {unknown}")),
        }
    }
}

#[cfg(test)]
#[path = "package_management_tests.rs"]
mod tests;
