//! On-device inference subsystem organized by discovery, runtime, and ModelPort adapter.

pub mod adapter;
pub mod discovery;
pub mod planning;
pub mod runtime;

#[cfg(test)]
mod tests;

pub(crate) use adapter::StreamSender;
pub use adapter::{
    provider, provider_utils, LocalInferenceProvider, NativeLocalModelAdapter,
    LOCAL_LLM_MODEL_CONFIG_KEY,
};
pub use discovery::{folder_scanner, gguf_inspector, hf_downloader, metal_probe, source_adapters};
#[cfg(feature = "local-inference-native")]
pub(crate) use runtime::llamacpp;
#[cfg(feature = "safemlx")]
pub(crate) use runtime::mlx;
#[cfg(feature = "local-inference-native")]
pub(crate) use runtime::multimodal;
#[cfg(feature = "mlx")]
pub(crate) use runtime::native_tool_parsing;
#[cfg(any(feature = "local-inference-native", feature = "safemlx"))]
pub(crate) use runtime::thinking_output;
pub use runtime::{
    backend, config_resolver, embeddings, evict_model, get_loaded_sidecar_instance,
    get_sidecar_port, is_sidecar_healthy, list_loaded_instances, messages, model, paths, preload,
    preload_model, preload_model_with_profile, prompt_template, resolution,
    runtime as execution_runtime, set_admission_coordinator, set_sidecar_generation_verified,
    shutdown_local_inference, sidecar, start_sidecar, stop_sidecar, tool_emulation, tool_parsing,
    verify_sidecar_generation, InferenceRuntime, ResolvedModelPaths, LLAMACPP_BACKEND_ID,
};
