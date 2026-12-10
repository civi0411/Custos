//! Managed Native Sidecar Engine for Local Model Inference
//!
//! Spawns and manages a separately installed `llama-server` process.
//! Compatibility is established by a real load attempt; discovery never claims
//! that every GGUF architecture is supported.

mod chat;
pub mod installer;
pub mod launch_plan;
mod lifecycle;
mod types;

pub use chat::stream_sidecar_chat;
pub use installer::{install_prebuilt_llama_server, probe_local_engine_status, LocalEngineStatus};
pub use launch_plan::{active_sidecar_requests, ephemeral_sidecar_api_key, SidecarRequestGuard};
pub use lifecycle::{
    evict_idle_sidecar, set_sidecar_generation_verified, start_sidecar, stop_sidecar,
    touch_sidecar_activity, verify_sidecar_generation, verify_sidecar_generation_with_prompt,
};
pub use types::{
    find_llama_server_binary, get_loaded_sidecar_instance, get_sidecar_port, is_sidecar_healthy,
    probe_pdf_ocr_capabilities, ActiveSidecar,
};
