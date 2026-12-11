//! packs application use cases over the shared daemon context.

mod clusters;
mod job_runner;
mod package_management;
pub(crate) mod package_reconcile;
pub(crate) mod workbench_catalog;
mod workbench_ports;
pub(crate) mod workbench_storage;
pub(crate) mod worker_supervisor;

pub(crate) use worker_supervisor::WorkbenchWorkerSupervisor;

use super::*;

impl LocalApiDispatcher {
    pub(crate) async fn handle_packs(&self, req: ApiRequest) -> ApiResponse {
        if req.method.starts_with("clusters.")
            || req.method.starts_with("v1.clusters.")
            || req.method.starts_with("custos.clusters.")
        {
            self.handle_clusters(req).await
        } else if req.method.starts_with("packages.")
            || req.method.starts_with("v1.packages.")
            || req.method.starts_with("custos.packages.")
        {
            self.handle_package_management(req).await
        } else {
            self.handle_workbench_catalog(req).await
        }
    }
}
