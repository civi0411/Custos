use custos_contracts::pipeline::DataInvariant;
use custos_contracts::DomainError;
use serde::{Deserialize, Serialize};

/// Research Workbench Invariant: Guarantees claims anchor to immutable source passages.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct EvidenceGroundingInvariant {
    pub source_id: String,
    pub document_hash: String,
    pub quote_text: String,
    pub start_offset: usize,
    pub end_offset: usize,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source_text: Option<String>,
}

impl EvidenceGroundingInvariant {
    pub fn new(
        source_id: impl Into<String>,
        document_hash: impl Into<String>,
        quote_text: impl Into<String>,
        start_offset: usize,
        end_offset: usize,
    ) -> Self {
        Self {
            source_id: source_id.into(),
            document_hash: document_hash.into(),
            quote_text: quote_text.into(),
            start_offset,
            end_offset,
            source_text: None,
        }
    }

    pub fn with_source_text(mut self, source_text: impl Into<String>) -> Self {
        self.source_text = Some(source_text.into());
        self
    }
}

impl DataInvariant for EvidenceGroundingInvariant {
    fn verify(&self) -> Result<(), DomainError> {
        if self.source_id.trim().is_empty() {
            return Err(DomainError::Validation(
                "Source ID cannot be empty".to_string(),
            ));
        }
        if self.document_hash.trim().is_empty() {
            return Err(DomainError::Validation(
                "Claim must bind to a valid document content hash".to_string(),
            ));
        }
        if self.quote_text.trim().is_empty() {
            return Err(DomainError::Validation(
                "Claim must cite non-empty grounding passage text".to_string(),
            ));
        }
        if self.start_offset >= self.end_offset {
            return Err(DomainError::Validation(format!(
                "Invalid anchor offsets: start ({}) >= end ({})",
                self.start_offset, self.end_offset
            )));
        }
        if let Some(ref src) = self.source_text {
            if self.end_offset > src.len()
                || !src.is_char_boundary(self.start_offset)
                || !src.is_char_boundary(self.end_offset)
            {
                return Err(DomainError::Validation(format!(
                    "Anchor offsets {}..{} out of source bounds (len={})",
                    self.start_offset,
                    self.end_offset,
                    src.len()
                )));
            }
            if src[self.start_offset..self.end_offset] != *self.quote_text {
                return Err(DomainError::Validation(
                    "Quoted passage does not match source slice at anchor offsets".to_string(),
                ));
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_evidence_grounding_invariant_validation() {
        let source = "Background: CRISPR-Cas9 exhibits 99.2% target specificity in vitro.";
        let quote = "CRISPR-Cas9 exhibits 99.2% target specificity";
        let start = source.find(quote).unwrap();
        let end = start + quote.len();

        let valid_claim =
            EvidenceGroundingInvariant::new("paper_42", "sha256_abcd1234", quote, start, end)
                .with_source_text(source);
        assert!(valid_claim.verify().is_ok());

        let mismatched_quote = EvidenceGroundingInvariant::new(
            "paper_42",
            "sha256_abcd1234",
            "fabricated quote",
            0,
            16,
        )
        .with_source_text(source);
        assert!(mismatched_quote.verify().is_err());

        let out_of_bounds =
            EvidenceGroundingInvariant::new("paper_42", "sha256_abcd1234", quote, 0, 9999)
                .with_source_text(source);
        assert!(out_of_bounds.verify().is_err());

        assert!(
            EvidenceGroundingInvariant::new("paper_42", "sha", "text", 200, 150)
                .verify()
                .is_err()
        );
        assert!(
            EvidenceGroundingInvariant::new("paper_42", "sha", "   ", 10, 20)
                .verify()
                .is_err()
        );
    }
}
