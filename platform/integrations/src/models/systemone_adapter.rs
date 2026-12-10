//! `TypedJudgmentPort` adapter supporting external `/v1/systemone` servers (Clef/Laya)
//! and deterministic local calibrated fallback (normalized Shannon entropy confidence).

use async_trait::async_trait;
use custos_contracts::{
    expected_ordinal_score, shannon_entropy_confidence, DomainError, TypedDecisionReceipt,
    TypedDecisionRequest, TypedJudgmentPort, TypedQuestionAnswer, TypedQuestionSpec,
};
use std::collections::BTreeMap;

/// Composite Strategy implementing `TypedJudgmentPort`.
pub struct SystemOneCompositeJudge {
    endpoint_url: Option<String>,
    http: reqwest::Client,
}

impl Default for SystemOneCompositeJudge {
    fn default() -> Self {
        Self::new(std::env::var("CUSTOS_SYSTEMONE_URL").ok())
    }
}

impl SystemOneCompositeJudge {
    pub fn new(endpoint_url: Option<String>) -> Self {
        Self {
            endpoint_url: endpoint_url
                .map(|s| s.trim().trim_end_matches('/').to_string())
                .filter(|s| !s.is_empty()),
            http: reqwest::Client::new(),
        }
    }

    fn evaluate_deterministic_local(
        &self,
        req: &TypedDecisionRequest,
    ) -> Result<TypedDecisionReceipt, DomainError> {
        let state_text = serde_json::to_string(&req.state)
            .unwrap_or_default()
            .to_ascii_lowercase();
        let input_tokens = state_text.len().div_ceil(4) as u64;
        let mut answers = BTreeMap::new();

        for (q_name, spec) in &req.questions {
            let answer = match spec {
                TypedQuestionSpec::Noul {
                    instructions,
                    criteria,
                } => {
                    let pos_hint = criteria
                        .get("true")
                        .or(instructions.as_ref())
                        .map(|s| s.to_ascii_lowercase())
                        .unwrap_or_default();
                    let neg_hint = criteria
                        .get("false")
                        .map(|s| s.to_ascii_lowercase())
                        .unwrap_or_default();
                    let pos_hits = overlap_score(&state_text, &pos_hint);
                    let neg_hits = overlap_score(&state_text, &neg_hint);
                    let prob = ((pos_hits + 1.0) / (pos_hits + neg_hits + 2.0)).clamp(0.01, 0.99);
                    TypedQuestionAnswer::Noul { noul: round4(prob) }
                }
                TypedQuestionSpec::Choice { options, .. } => {
                    let raw_scores: Vec<(String, f64)> = options
                        .iter()
                        .map(|(k, desc)| {
                            let s = overlap_score(
                                &state_text,
                                &format!("{k} {desc}").to_ascii_lowercase(),
                            );
                            (k.clone(), s)
                        })
                        .collect();
                    let probs = softmax(&raw_scores);
                    let p_vals: Vec<f64> = probs.values().copied().collect();
                    let conf = shannon_entropy_confidence(&p_vals);
                    let best = probs
                        .iter()
                        .max_by(|a, b| a.1.partial_cmp(b.1).unwrap_or(std::cmp::Ordering::Equal))
                        .map(|(k, _)| k.clone())
                        .unwrap_or_default();
                    TypedQuestionAnswer::Choice {
                        choice: best,
                        confidence: round4(conf),
                        probabilities: probs.into_iter().map(|(k, v)| (k, round4(v))).collect(),
                    }
                }
                TypedQuestionSpec::Score { rubric_levels, .. } => {
                    let raw_scores: Vec<(String, f64)> = rubric_levels
                        .iter()
                        .enumerate()
                        .map(|(i, desc)| {
                            (
                                i.to_string(),
                                overlap_score(&state_text, &desc.to_ascii_lowercase()),
                            )
                        })
                        .collect();
                    let probs = softmax(&raw_scores);
                    let ordered: Vec<f64> = (0..rubric_levels.len())
                        .map(|i| probs.get(&i.to_string()).copied().unwrap_or(0.0))
                        .collect();
                    let score = expected_ordinal_score(&ordered);
                    let conf = shannon_entropy_confidence(&ordered);
                    TypedQuestionAnswer::Score {
                        score: round4(score),
                        confidence: round4(conf),
                        probabilities: probs.into_iter().map(|(k, v)| (k, round4(v))).collect(),
                    }
                }
            };
            answers.insert(q_name.clone(), answer);
        }

        Ok(TypedDecisionReceipt {
            model: req
                .model
                .clone()
                .unwrap_or_else(|| "custos-systemone-local".into()),
            backend: "custos_deterministic".into(),
            answers,
            input_tokens,
            output_tokens: 0,
        })
    }
}

impl SystemOneCompositeJudge {
    async fn try_local_sidecar_judge(
        &self,
        request: &TypedDecisionRequest,
    ) -> Option<TypedDecisionReceipt> {
        if std::env::var("CUSTOS_SYSTEMONE_LOCAL").ok().as_deref() == Some("0") {
            return None;
        }
        let port = crate::local_inference::runtime::sidecar::get_sidecar_port();
        if port == 0 || !crate::local_inference::runtime::sidecar::is_sidecar_healthy().await {
            return None;
        }
        let prompt = format!(
            "Evaluate these typed decision questions against state. Respond with pure JSON matching {{\"answers\": {{...}}}}.\nState: {}\nQuestions: {}",
            serde_json::to_string(&request.state).unwrap_or_default(),
            serde_json::to_string(&request.questions).unwrap_or_default()
        );
        let url = format!("http://127.0.0.1:{port}/v1/chat/completions");
        let resp = self
            .http
            .post(&url)
            .bearer_auth(crate::local_inference::runtime::sidecar::ephemeral_sidecar_api_key())
            .timeout(std::time::Duration::from_secs(8))
            .json(&serde_json::json!({
                "model": request.model.as_deref().unwrap_or("local"),
                "messages": [{"role": "user", "content": prompt}],
                "response_format": {"type": "json_object"},
                "temperature": 0.1,
                "max_tokens": 512,
                "stream": false
            }))
            .send()
            .await
            .ok()?;
        if !resp.status().is_success() {
            return None;
        }
        let json: serde_json::Value = resp.json().await.ok()?;
        let raw_content = json.pointer("/choices/0/message/content")?.as_str()?;
        let parsed: serde_json::Value = serde_json::from_str(raw_content).ok()?;
        let answers_val = parsed.get("answers")?.clone();
        let answers: BTreeMap<String, TypedQuestionAnswer> =
            serde_json::from_value(answers_val).ok()?;
        if answers.len() != request.questions.len() {
            return None;
        }
        Some(TypedDecisionReceipt {
            model: request
                .model
                .clone()
                .unwrap_or_else(|| "llama-server-sidecar".into()),
            backend: "llama_sidecar_json".into(),
            answers,
            input_tokens: json
                .pointer("/usage/prompt_tokens")
                .and_then(|v| v.as_u64())
                .unwrap_or(0),
            output_tokens: json
                .pointer("/usage/completion_tokens")
                .and_then(|v| v.as_u64())
                .unwrap_or(0),
        })
    }
}

#[async_trait]
impl TypedJudgmentPort for SystemOneCompositeJudge {
    async fn decide_typed(
        &self,
        request: &TypedDecisionRequest,
    ) -> Result<TypedDecisionReceipt, DomainError> {
        request.validate()?;
        if let Some(ref base) = self.endpoint_url {
            let url = format!("{base}/v1/systemone");
            if let Ok(resp) = self.http.post(&url).json(request).send().await {
                if resp.status().is_success() {
                    if let Ok(receipt) = resp.json::<TypedDecisionReceipt>().await {
                        return Ok(receipt);
                    }
                }
            }
        }
        if let Some(local_receipt) = self.try_local_sidecar_judge(request).await {
            return Ok(local_receipt);
        }
        self.evaluate_deterministic_local(request)
    }
}

fn overlap_score(haystack: &str, needle: &str) -> f64 {
    let mut hits = 0.0f64;
    for tok in needle
        .split(|c: char| !c.is_alphanumeric())
        .filter(|s| s.len() >= 3)
    {
        if haystack.contains(tok) {
            hits += 1.0;
        }
    }
    hits
}

fn softmax(scores: &[(String, f64)]) -> BTreeMap<String, f64> {
    let max_s = scores
        .iter()
        .map(|(_, s)| *s)
        .fold(f64::NEG_INFINITY, f64::max);
    let exps: Vec<(String, f64)> = scores
        .iter()
        .map(|(k, s)| (k.clone(), (*s - max_s).exp()))
        .collect();
    let sum: f64 = exps.iter().map(|(_, e)| *e).sum();
    let denom = if sum > 0.0 { sum } else { 1.0 };
    exps.into_iter().map(|(k, e)| (k, e / denom)).collect()
}

fn round4(v: f64) -> f64 {
    (v * 10_000.0).round() / 10_000.0
}
