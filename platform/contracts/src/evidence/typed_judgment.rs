//! Zero-I/O SystemOne-compatible calibrated multi-question typed judgment contracts.

use async_trait::async_trait;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

use crate::identity::DomainError;

pub const MAX_TYPED_STATE_CHARS: usize = 200_000;
pub const MAX_TYPED_QUESTIONS: usize = 64;

/// Question schema evaluated simultaneously over a shared state.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum TypedQuestionSpec {
    /// Boolean / null-check returning P(true) in [0, 1].
    Noul {
        #[serde(default)]
        instructions: Option<String>,
        #[serde(default)]
        criteria: BTreeMap<String, String>,
    },
    /// Categorical selection over 1..=255 named options.
    Choice {
        #[serde(default)]
        instructions: Option<String>,
        options: BTreeMap<String, String>,
    },
    /// Ordinal score over 2..=10 ordered rubric levels (lowest first).
    Score {
        #[serde(default)]
        instructions: Option<String>,
        rubric_levels: Vec<String>,
    },
}

/// Multi-question typed judgment request.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct TypedDecisionRequest {
    pub state: serde_json::Value,
    #[serde(default)]
    pub model: Option<String>,
    pub questions: BTreeMap<String, TypedQuestionSpec>,
}

impl TypedDecisionRequest {
    pub fn validate(&self) -> Result<(), DomainError> {
        if self.questions.is_empty() || self.questions.len() > MAX_TYPED_QUESTIONS {
            return Err(DomainError::Validation(format!(
                "TypedDecisionRequest requires 1..={MAX_TYPED_QUESTIONS} questions"
            )));
        }
        let serialized_len = serde_json::to_string(&self.state)
            .map(|s| s.len())
            .unwrap_or(usize::MAX);
        if serialized_len > MAX_TYPED_STATE_CHARS {
            return Err(DomainError::Validation(format!(
                "TypedDecisionRequest state exceeds {MAX_TYPED_STATE_CHARS} chars"
            )));
        }
        for (name, spec) in &self.questions {
            if name.trim().is_empty() {
                return Err(DomainError::Validation(
                    "Question name must not be empty".into(),
                ));
            }
            match spec {
                TypedQuestionSpec::Choice { options, .. } => {
                    if options.is_empty() || options.len() > 255 {
                        return Err(DomainError::Validation(format!(
                            "Choice question '{name}' requires 1..=255 options"
                        )));
                    }
                }
                TypedQuestionSpec::Score { rubric_levels, .. } => {
                    if !(2..=10).contains(&rubric_levels.len()) {
                        return Err(DomainError::Validation(format!(
                            "Score question '{name}' requires 2..=10 rubric levels"
                        )));
                    }
                }
                TypedQuestionSpec::Noul { .. } => {}
            }
        }
        Ok(())
    }
}

/// Calibrated answer for one typed question.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum TypedQuestionAnswer {
    Noul {
        noul: f64,
    },
    Choice {
        choice: String,
        confidence: f64,
        probabilities: BTreeMap<String, f64>,
    },
    Score {
        score: f64,
        confidence: f64,
        probabilities: BTreeMap<String, f64>,
    },
}

/// Complete receipt returned by a `TypedJudgmentPort` implementation.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct TypedDecisionReceipt {
    pub model: String,
    pub backend: String,
    pub answers: BTreeMap<String, TypedQuestionAnswer>,
    pub input_tokens: u64,
    pub output_tokens: u64,
}

/// Normalized Shannon entropy confidence: `1 - H(p) / ln(K)` clamped to `[0.0, 1.0]`.
pub fn shannon_entropy_confidence(probs: &[f64]) -> f64 {
    let k = probs.len();
    if k <= 1 {
        return 1.0;
    }
    let denom = (k as f64).ln();
    if denom <= 0.0 {
        return 1.0;
    }
    let entropy: f64 = probs
        .iter()
        .copied()
        .filter(|p| *p > 0.0 && p.is_finite())
        .map(|p| -p * p.ln())
        .sum();
    (1.0 - (entropy / denom)).clamp(0.0, 1.0)
}

/// Expected ordinal score `sum(i * P(i))` for `0..K`.
pub fn expected_ordinal_score(probs: &[f64]) -> f64 {
    probs
        .iter()
        .enumerate()
        .filter(|(_, p)| p.is_finite() && **p > 0.0)
        .map(|(i, p)| (i as f64) * p)
        .sum()
}

/// Hexagonal port for calibrated single-pass multi-question typed judgment.
#[async_trait]
pub trait TypedJudgmentPort: Send + Sync {
    async fn decide_typed(
        &self,
        request: &TypedDecisionRequest,
    ) -> Result<TypedDecisionReceipt, DomainError>;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shannon_confidence_bounds_uniform_and_certain() {
        let uniform = shannon_entropy_confidence(&[0.25, 0.25, 0.25, 0.25]);
        assert!(uniform.abs() < 1e-6);
        let certain = shannon_entropy_confidence(&[1.0, 0.0, 0.0]);
        assert!((certain - 1.0).abs() < 1e-6);
    }

    #[test]
    fn expected_ordinal_score_computes_weighted_mean() {
        let score = expected_ordinal_score(&[0.1, 0.2, 0.7]);
        assert!((score - 1.6).abs() < 1e-6);
    }
}
