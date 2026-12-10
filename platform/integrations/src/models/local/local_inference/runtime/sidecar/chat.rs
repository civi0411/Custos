use crate::conversation::message::Message;
use crate::conversation::token_usage::ProviderUsage;
use crate::errors::ProviderError;
use crate::images::ImageFormat;
use crate::model::ModelConfig;
use crate::models::cloud::codecs::openai::{create_request, response_to_streaming_message};
use futures::StreamExt;
use rmcp::model::Tool;

use super::types::get_sidecar_port;

/// Streams chat completions directly from the managed sidecar via its OpenAI-compatible endpoint.
#[allow(clippy::type_complexity)]
pub async fn stream_sidecar_chat(
    model_name: &str,
    model_config: &ModelConfig,
    system: &str,
    messages: &[Message],
    tools: &[Tool],
    tx: tokio::sync::mpsc::Sender<Result<(Option<Message>, Option<ProviderUsage>), ProviderError>>,
) -> Result<(), ProviderError> {
    super::lifecycle::touch_sidecar_activity().await;
    let _in_flight_guard = super::launch_plan::SidecarRequestGuard::acquire();
    let port = get_sidecar_port();
    let url = format!("http://127.0.0.1:{port}/v1/chat/completions");

    let mut sidecar_config = model_config.clone();
    sidecar_config.model_name = model_name.to_string();
    let body = create_request(
        &sidecar_config,
        system,
        messages,
        tools,
        &ImageFormat::OpenAi,
        true,
    )
    .map_err(|e| ProviderError::ExecutionError(format!("Failed to build sidecar request: {e}")))?;

    let client = reqwest::Client::new();
    let res = client
        .post(&url)
        .bearer_auth(super::launch_plan::ephemeral_sidecar_api_key())
        .json(&body)
        .send()
        .await
        .map_err(|e| ProviderError::ExecutionError(format!("Sidecar HTTP request failed: {e}")))?;

    if !res.status().is_success() {
        let err_text = res.text().await.unwrap_or_default();
        return Err(ProviderError::ExecutionError(format!(
            "Sidecar returned error: {err_text}"
        )));
    }

    let byte_stream = res.bytes_stream();
    let line_stream = async_stream::try_stream! {
        let mut bytes = byte_stream;
        let mut buffer = String::new();
        while let Some(chunk_res) = bytes.next().await {
            let chunk = chunk_res.map_err(|e| anyhow::anyhow!(e.to_string()))?;
            buffer.push_str(&String::from_utf8_lossy(&chunk));
            while let Some(pos) = buffer.find('\n') {
                let line = buffer[..pos].trim_end_matches('\r').to_string();
                buffer.drain(..=pos);
                yield line;
            }
        }
        if !buffer.trim().is_empty() {
            yield buffer;
        }
    };

    let mut message_stream = Box::pin(response_to_streaming_message(Box::pin(line_stream)));
    while let Some(item) = message_stream.next().await {
        match item {
            Ok((msg, usage)) => {
                if tx.send(Ok((msg, usage))).await.is_err() {
                    break;
                }
            }
            Err(err) => {
                return Err(ProviderError::ExecutionError(err.to_string()));
            }
        }
    }

    Ok(())
}
