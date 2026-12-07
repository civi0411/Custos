use crate::routing::streaming::{ModelTurnStreamDecoder, Wire};
use crate::turn::TurnDelta;
use uuid::Uuid;

#[test]
fn model_turn_stream_decoder_separates_reasoning_and_text() {
    let mut decoder = ModelTurnStreamDecoder::default();
    let attempt = Uuid::new_v4();

    // 1. Claude thinking delta followed by text delta
    let events = decoder
        .decode(
            attempt,
            "anthropic",
            "claude-3-7-sonnet",
            Wire::Claude,
            r#"{"type":"content_block_delta","delta":{"type":"thinking_delta","thinking":"let me think"}}"#,
        )
        .unwrap();
    assert_eq!(events.len(), 1);
    match &events[0].delta {
        TurnDelta::Reasoning { text } => assert_eq!(text, "let me think"),
        other => panic!("expected Reasoning delta, got {:?}", other),
    }

    let events = decoder
        .decode(
            attempt,
            "anthropic",
            "claude-3-7-sonnet",
            Wire::Claude,
            r#"{"type":"content_block_delta","delta":{"type":"text_delta","text":"hello world"}}"#,
        )
        .unwrap();
    assert_eq!(events.len(), 1);
    match &events[0].delta {
        TurnDelta::Text { text } => assert_eq!(text, "hello world"),
        other => panic!("expected Text delta, got {:?}", other),
    }

    // 2. OpenAI reasoning_content followed by content
    let mut oai_decoder = ModelTurnStreamDecoder::default();
    let events = oai_decoder
        .decode(
            attempt,
            "openai",
            "o3-mini",
            Wire::OpenAi,
            r#"{"choices":[{"delta":{"reasoning_content":"step 1 reasoning"}}]}"#,
        )
        .unwrap();
    assert_eq!(events.len(), 1);
    match &events[0].delta {
        TurnDelta::Reasoning { text } => assert_eq!(text, "step 1 reasoning"),
        other => panic!("expected Reasoning delta, got {:?}", other),
    }

    let events = oai_decoder
        .decode(
            attempt,
            "openai",
            "o3-mini",
            Wire::OpenAi,
            r#"{"choices":[{"delta":{"content":"final answer"}}]}"#,
        )
        .unwrap();
    assert_eq!(events.len(), 1);
    match &events[0].delta {
        TurnDelta::Text { text } => assert_eq!(text, "final answer"),
        other => panic!("expected Text delta, got {:?}", other),
    }

    // 3. Google Gemini thought part
    let mut gemini_decoder = ModelTurnStreamDecoder::default();
    let events = gemini_decoder
        .decode(
            attempt,
            "google",
            "gemini-2.5-flash",
            Wire::Google,
            r#"{"candidates":[{"content":{"parts":[{"text":"pondering deep questions","thought":true},{"text":"clear answer"}]}}]}"#,
        )
        .unwrap();
    assert_eq!(events.len(), 2);
    match &events[0].delta {
        TurnDelta::Reasoning { text } => assert_eq!(text, "pondering deep questions"),
        other => panic!("expected Reasoning delta, got {:?}", other),
    }
    match &events[1].delta {
        TurnDelta::Text { text } => assert_eq!(text, "clear answer"),
        other => panic!("expected Text delta, got {:?}", other),
    }
}

#[test]
fn claude_tool_use_preserves_id_and_skips_text_block_stop() {
    let mut decoder = ModelTurnStreamDecoder::default();
    let attempt = Uuid::new_v4();

    // Text block stop at index 0 must NOT emit ToolCallComplete
    let stop_text = decoder
        .decode(
            attempt,
            "anthropic",
            "claude-3-7-sonnet",
            Wire::Claude,
            r#"{"type":"content_block_stop","index":0}"#,
        )
        .unwrap();
    assert!(stop_text.is_empty());

    // Tool block at index 1
    let start = decoder
        .decode(
            attempt,
            "anthropic",
            "claude-3-7-sonnet",
            Wire::Claude,
            r#"{"type":"content_block_start","index":1,"content_block":{"type":"tool_use","id":"toolu_01abc","name":"read_file"}}"#,
        )
        .unwrap();
    assert_eq!(start.len(), 1);
    assert!(matches!(
        &start[0].delta,
        TurnDelta::ToolCall { id, name: Some(name), arguments_chunk }
            if id == "toolu_01abc" && name == "read_file" && arguments_chunk.is_empty()
    ));

    let chunk = decoder
        .decode(
            attempt,
            "anthropic",
            "claude-3-7-sonnet",
            Wire::Claude,
            r#"{"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":"{\"path\":\"a.rs\"}"}}"#,
        )
        .unwrap();
    assert_eq!(chunk.len(), 1);
    assert!(matches!(
        &chunk[0].delta,
        TurnDelta::ToolCall { id, name: None, arguments_chunk }
            if id == "toolu_01abc" && arguments_chunk == "{\"path\":\"a.rs\"}"
    ));

    let stop_tool = decoder
        .decode(
            attempt,
            "anthropic",
            "claude-3-7-sonnet",
            Wire::Claude,
            r#"{"type":"content_block_stop","index":1}"#,
        )
        .unwrap();
    assert_eq!(stop_tool.len(), 1);
    assert!(matches!(
        &stop_tool[0].delta,
        TurnDelta::ToolCallComplete { id } if id == "toolu_01abc"
    ));
}

#[test]
fn openai_parallel_indexed_tool_calls_retain_id_on_followup_chunks() {
    let mut decoder = ModelTurnStreamDecoder::default();
    let attempt = Uuid::new_v4();

    let first = decoder
        .decode(
            attempt,
            "openai",
            "gpt-4.1",
            Wire::OpenAi,
            r#"{"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","function":{"name":"read_file","arguments":""}},{"index":1,"id":"call_2","function":{"name":"write_file","arguments":""}}]}}]}"#,
        )
        .unwrap();
    assert_eq!(first.len(), 2);

    let second = decoder
        .decode(
            attempt,
            "openai",
            "gpt-4.1",
            Wire::OpenAi,
            r#"{"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"{\"p\":\"a\"}"}},{"index":1,"function":{"arguments":"{\"p\":\"b\"}"}}]}}]}"#,
        )
        .unwrap();
    assert_eq!(second.len(), 2);
    assert!(matches!(
        &second[0].delta,
        TurnDelta::ToolCall { id, arguments_chunk, .. }
            if id == "call_1" && arguments_chunk == "{\"p\":\"a\"}"
    ));
    assert!(matches!(
        &second[1].delta,
        TurnDelta::ToolCall { id, arguments_chunk, .. }
            if id == "call_2" && arguments_chunk == "{\"p\":\"b\"}"
    ));
}

#[test]
fn codex_responses_function_call_deltas_emit_tool_calls_not_text() {
    let mut decoder = ModelTurnStreamDecoder::default();
    let attempt = Uuid::new_v4();

    let added = decoder
        .decode(
            attempt,
            "codex",
            "gpt-5-codex",
            Wire::Codex,
            r#"{"type":"response.output_item.added","output_index":0,"item":{"id":"fc_01","type":"function_call","call_id":"call_xyz","name":"bash"}}"#,
        )
        .unwrap();
    assert_eq!(added.len(), 1);
    assert!(matches!(
        &added[0].delta,
        TurnDelta::ToolCall { id, name: Some(name), .. }
            if id == "call_xyz" && name == "bash"
    ));

    let delta = decoder
        .decode(
            attempt,
            "codex",
            "gpt-5-codex",
            Wire::Codex,
            r#"{"type":"response.function_call_arguments.delta","output_index":0,"item_id":"fc_01","delta":"{\"cmd\":\"ls\"}"}"#,
        )
        .unwrap();
    assert_eq!(delta.len(), 1);
    assert!(matches!(
        &delta[0].delta,
        TurnDelta::ToolCall { id, arguments_chunk, .. }
            if id == "call_xyz" && arguments_chunk == "{\"cmd\":\"ls\"}"
    ));

    let done = decoder
        .decode(
            attempt,
            "codex",
            "gpt-5-codex",
            Wire::Codex,
            r#"{"type":"response.function_call_arguments.done","output_index":0,"item_id":"fc_01","arguments":"{\"cmd\":\"ls\"}"}"#,
        )
        .unwrap();
    assert_eq!(done.len(), 1);
    assert!(matches!(
        &done[0].delta,
        TurnDelta::ToolCallComplete { id } if id == "call_xyz"
    ));
}
