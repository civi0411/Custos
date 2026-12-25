//! Declarative `AgentBlueprint` contract (OpenShell-mappable Option C, `T4.4`).
//!
//! Pure Zero-I/O policy specification ensuring every Copilot/Agent blueprint cuts
//! at least one leg of the "lethal trifecta" (private reads + untrusted content +
//! external egress without an Outbox/Permit human gate).

use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum BlueprintPrivacyTier {
    LocalOnly,
    ScrubbedCloud,
    Cloud,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TrifectaCut {
    NoPrivateReads,
    NoUntrustedInputs,
    NoDirectEgress,
    HumanOutboxPermitGate,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AgentBlueprint {
    pub id: String,
    pub read_scopes: BTreeSet<String>,
    pub write_scopes: BTreeSet<String>,
    pub egress_domains: BTreeSet<String>,
    pub secret_refs: BTreeSet<String>,
    pub privacy_tier: BlueprintPrivacyTier,
    pub reads_untrusted_content: bool,
    pub requires_outbox_permit_for_egress: bool,
    pub max_usd: f64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BlueprintDiff {
    pub added_reads: Vec<String>,
    pub removed_reads: Vec<String>,
    pub added_writes: Vec<String>,
    pub removed_writes: Vec<String>,
    pub added_egress: Vec<String>,
    pub removed_egress: Vec<String>,
    pub added_secrets: Vec<String>,
    pub removed_secrets: Vec<String>,
    pub privacy_changed: Option<(BlueprintPrivacyTier, BlueprintPrivacyTier)>,
}

impl AgentBlueprint {
    /// Identifies which leg(s) of the lethal trifecta are structurally cut.
    /// Returns `Err(...)` if all three legs are simultaneously unconstrained.
    pub fn verify_lethal_trifecta(&self) -> Result<Vec<TrifectaCut>, String> {
        let mut cuts = Vec::new();
        if self.read_scopes.is_empty() {
            cuts.push(TrifectaCut::NoPrivateReads);
        }
        if !self.reads_untrusted_content {
            cuts.push(TrifectaCut::NoUntrustedInputs);
        }
        if self.egress_domains.is_empty() {
            cuts.push(TrifectaCut::NoDirectEgress);
        } else if self.requires_outbox_permit_for_egress {
            cuts.push(TrifectaCut::HumanOutboxPermitGate);
        }
        if cuts.is_empty() {
            return Err(format!(
                "Blueprint '{}' violates lethal-trifecta safety: private reads, untrusted inputs, and ungated external egress are all enabled",
                self.id
            ));
        }
        Ok(cuts)
    }

    /// Computes a deterministic `plan` diff from `self` (current) to `next` (desired).
    pub fn plan_diff(&self, next: &AgentBlueprint) -> BlueprintDiff {
        let diff_sets = |old: &BTreeSet<String>, new: &BTreeSet<String>| {
            let added = new.difference(old).cloned().collect();
            let removed = old.difference(new).cloned().collect();
            (added, removed)
        };
        let (added_reads, removed_reads) = diff_sets(&self.read_scopes, &next.read_scopes);
        let (added_writes, removed_writes) = diff_sets(&self.write_scopes, &next.write_scopes);
        let (added_egress, removed_egress) = diff_sets(&self.egress_domains, &next.egress_domains);
        let (added_secrets, removed_secrets) = diff_sets(&self.secret_refs, &next.secret_refs);
        let privacy_changed = if self.privacy_tier != next.privacy_tier {
            Some((self.privacy_tier, next.privacy_tier))
        } else {
            None
        };
        BlueprintDiff {
            added_reads,
            removed_reads,
            added_writes,
            removed_writes,
            added_egress,
            removed_egress,
            added_secrets,
            removed_secrets,
            privacy_changed,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn set(items: &[&str]) -> BTreeSet<String> {
        items.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn enforces_lethal_trifecta_cuts_and_computes_plan_diff() {
        let morning_brief = AgentBlueprint {
            id: "morning_brief".into(),
            read_scopes: set(&["calendar", "mail_inbox"]),
            write_scopes: set(&["drafts"]),
            egress_domains: BTreeSet::new(),
            secret_refs: BTreeSet::new(),
            privacy_tier: BlueprintPrivacyTier::LocalOnly,
            reads_untrusted_content: true,
            requires_outbox_permit_for_egress: true,
            max_usd: 0.0,
        };
        assert_eq!(
            morning_brief.verify_lethal_trifecta().unwrap(),
            vec![TrifectaCut::NoDirectEgress]
        );

        let browser_research = AgentBlueprint {
            id: "browser_research".into(),
            read_scopes: BTreeSet::new(),
            write_scopes: set(&["notes"]),
            egress_domains: set(&["arxiv.org"]),
            secret_refs: BTreeSet::new(),
            privacy_tier: BlueprintPrivacyTier::ScrubbedCloud,
            reads_untrusted_content: true,
            requires_outbox_permit_for_egress: false,
            max_usd: 0.5,
        };
        assert_eq!(
            browser_research.verify_lethal_trifecta().unwrap(),
            vec![TrifectaCut::NoPrivateReads]
        );

        let unsafe_bp = AgentBlueprint {
            id: "unsafe_all".into(),
            read_scopes: set(&["mail_inbox"]),
            write_scopes: set(&["mail_send"]),
            egress_domains: set(&["*"]),
            secret_refs: set(&["oauth_mail"]),
            privacy_tier: BlueprintPrivacyTier::Cloud,
            reads_untrusted_content: true,
            requires_outbox_permit_for_egress: false,
            max_usd: 5.0,
        };
        assert!(unsafe_bp.verify_lethal_trifecta().is_err());

        let diff = morning_brief.plan_diff(&unsafe_bp);
        assert_eq!(diff.added_egress, vec!["*"]);
        assert_eq!(
            diff.privacy_changed,
            Some((BlueprintPrivacyTier::LocalOnly, BlueprintPrivacyTier::Cloud))
        );
    }
}
