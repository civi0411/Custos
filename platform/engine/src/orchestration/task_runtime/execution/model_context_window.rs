use custos_contracts::Run;

pub(super) fn resolve_effective_context_window(target_model: &str, run: &Run) -> usize {
    if let Some(explicit) = run
        .metadata
        .get("context_window_tokens")
        .or_else(|| run.metadata.get("context_size"))
        .and_then(|v| v.as_u64())
        .and_then(|v| usize::try_from(v).ok())
        .filter(|&v| v >= 1024)
    {
        return explicit;
    }
    let lower = target_model.trim().to_ascii_lowercase();
    if lower.starts_with("native:")
        || lower.starts_with("ollama/")
        || lower.starts_with("lmstudio/")
        || lower.starts_with("local/")
        || lower.starts_with("local:")
    {
        return std::env::var("CUSTOS_LOCAL_CONTEXT_SIZE")
            .ok()
            .and_then(|v| v.trim().parse::<usize>().ok())
            .filter(|&v| v >= 1024)
            .unwrap_or(8_192);
    }
    128_000
}
