//! On-device inference execution runtimes (llama.cpp, MLX, sidecar) and model preloading.

pub mod backend;
pub mod config_resolver;
pub mod embeddings;
#[cfg(feature = "local-inference-native")]
pub(crate) mod llamacpp;
pub mod messages;
pub(crate) mod mlx;
pub mod model;
pub(crate) mod multimodal;
#[cfg(feature = "mlx")]
pub(crate) mod native_tool_parsing;
pub mod paths;
pub mod preload;
pub mod prompt_template;
pub mod resolution;
#[allow(clippy::module_inception)]
pub mod runtime;
pub mod sidecar;
pub(crate) mod thinking_output;
pub mod tool_emulation;
pub mod tool_parsing;

#[cfg(feature = "local-inference-native")]
pub(crate) use crate::local_inference::StreamSender;
#[cfg(feature = "local-inference-native")]
pub(crate) use messages::finalize_usage;
pub use preload::{preload_model, preload_model_with_profile};
pub use resolution::ResolvedModelPaths;
pub use runtime::{
    evict_model, list_loaded_instances, set_admission_coordinator, shutdown_local_inference,
    InferenceRuntime, LLAMACPP_BACKEND_ID,
};
pub use sidecar::{
    get_loaded_sidecar_instance, get_sidecar_port, is_sidecar_healthy,
    set_sidecar_generation_verified, start_sidecar, stop_sidecar, verify_sidecar_generation,
};
