use serde::{Deserialize, Serialize};
use std::fmt;
use std::str::FromStr;

/// Canonical 4-workbench identity shared across Rust contracts, daemon APIs, and UI projections.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CanonicalWorkbenchId {
    #[serde(alias = "assistant", alias = "chat")]
    Copilot,
    #[serde(alias = "coding", alias = "code")]
    Engineering,
    Research,
    Quant,
}

impl CanonicalWorkbenchId {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Copilot => "copilot",
            Self::Engineering => "engineering",
            Self::Research => "research",
            Self::Quant => "quant",
        }
    }

    pub const fn as_pod_id(self) -> &'static str {
        match self {
            Self::Copilot => "assistant",
            Self::Engineering => "coding",
            Self::Research => "research",
            Self::Quant => "quant",
        }
    }
}

impl fmt::Display for CanonicalWorkbenchId {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.as_str())
    }
}

impl FromStr for CanonicalWorkbenchId {
    type Err = String;

    fn from_str(raw: &str) -> Result<Self, Self::Err> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "copilot" | "assistant" | "chat" => Ok(Self::Copilot),
            "engineering" | "coding" | "code" => Ok(Self::Engineering),
            "research" => Ok(Self::Research),
            "quant" => Ok(Self::Quant),
            other => Err(format!("unknown workbench id: {other}")),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::CanonicalWorkbenchId;

    #[test]
    fn parses_legacy_and_canonical_aliases() {
        assert_eq!(
            "assistant".parse::<CanonicalWorkbenchId>(),
            Ok(CanonicalWorkbenchId::Copilot)
        );
        assert_eq!(
            "coding".parse::<CanonicalWorkbenchId>(),
            Ok(CanonicalWorkbenchId::Engineering)
        );
        assert_eq!(CanonicalWorkbenchId::Engineering.as_pod_id(), "coding");
        assert_eq!(CanonicalWorkbenchId::Copilot.as_str(), "copilot");
        let parsed: CanonicalWorkbenchId = serde_json::from_str("\"coding\"").unwrap();
        assert_eq!(parsed, CanonicalWorkbenchId::Engineering);
    }
}
