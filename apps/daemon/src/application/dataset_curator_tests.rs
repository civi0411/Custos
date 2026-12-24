use super::*;

#[test]
fn curation_requires_explicit_consent_and_selected_records() {
    assert!(validate_curation_selection(&serde_json::json!({})).is_err());
    assert!(validate_curation_selection(&serde_json::json!({
        "consent_granted": true,
        "records": []
    }))
    .is_err());
    assert!(validate_curation_selection(&serde_json::json!({
        "consent_granted": false,
        "records": [{"conversations": []}]
    }))
    .is_err());
    assert!(validate_curation_selection(&serde_json::json!({
        "consent_granted": true,
        "records": [{"conversations": []}]
    }))
    .is_ok());
}

#[test]
fn dpo_requires_pinned_evaluation_and_grader_revisions() {
    let base = serde_json::json!({});
    assert!(validate_dpo_revisions("dpo", true, &base).is_err());
    let with_eval = serde_json::json!({ "eval_revision": "eval-r4" });
    assert!(validate_dpo_revisions("dpo", true, &with_eval).is_err());
    let pinned = serde_json::json!({
        "eval_revision": "eval-r4",
        "grader_revision": "grader-r2"
    });
    assert!(validate_dpo_revisions("DPO", true, &pinned).is_ok());
    assert!(validate_dpo_revisions("sharegpt", true, &base).is_ok());
    assert!(validate_dpo_revisions("dpo", false, &base).is_err());
}

#[test]
fn validates_strict_json_and_unclosed_markdown_fences() {
    assert!(validate_recipe_cell("json", r#"{"ok":true}"#).is_ok());
    assert!(validate_recipe_cell("json", r#"{"x":NaN}"#).is_err());
    assert!(validate_recipe_cell("markdown", "```rust\nfn a(){}\n```").is_ok());
    assert!(validate_recipe_cell("markdown", "```rust\nfn a(){}").is_err());
}

#[test]
fn redaction_changes_record_digest_to_match_sealed_output() {
    let raw = r#"{"text":"token sk-ant-1234567890abcdefghijklmnop"}"#;
    let redacted = redact_common_secrets(raw);
    assert!(redacted.contains("[REDACTED_SECRET]"));
    assert!(!redacted.contains("sk-ant-1234567890"));
    assert_ne!(
        custos_contracts::digest(raw.as_bytes()),
        custos_contracts::digest(redacted.as_bytes())
    );
}
