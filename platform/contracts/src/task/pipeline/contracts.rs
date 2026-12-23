//! Unified Zero-I/O Workbench Data Contracts, Bi-Temporal Primitives & Fixed-Point Decimal
//!
//! Provides the shared OOP value objects and segregated data ports connecting the
//! Custos Control Plane to isolated Per-Workbench Data Planes (`urr://...`).

use std::fmt;
use std::ops::{Add, Neg, Sub};
use std::str::FromStr;

use async_trait::async_trait;
use serde::{Deserialize, Serialize};

use super::structure::InferredColumn;
use super::{DataInvariant, DataModality, PipelineStage};
use crate::artifact::UniversalResourceRef;
use crate::error::DomainError;

/// Scale factor for [`FixedDecimal`]: 12 fractional digits (`10^12`).
pub const FIXED_DECIMAL_SCALE: i128 = 1_000_000_000_000;

/// Exact 12-decimal fixed-point value (`i128` scaled by `10^12`).
///
/// Serializes over JSON as an exact canonical decimal string so values > `2^53` or `i64::MAX`
/// never lose precision in `serde_json` or JavaScript runtimes.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Default)]
pub struct FixedDecimal(i128);

impl Serialize for FixedDecimal {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(&self.to_canonical_string())
    }
}

impl<'de> Deserialize<'de> for FixedDecimal {
    fn deserialize<D: serde::Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let raw = String::deserialize(deserializer)?;
        Self::from_str(&raw).map_err(serde::de::Error::custom)
    }
}

impl FixedDecimal {
    pub const ZERO: Self = Self(0);
    pub const ONE: Self = Self(FIXED_DECIMAL_SCALE);

    pub const fn from_scaled(raw_scaled: i128) -> Self {
        Self(raw_scaled)
    }

    pub const fn from_i64(whole: i64) -> Self {
        Self((whole as i128) * FIXED_DECIMAL_SCALE)
    }

    pub const fn raw_scaled(self) -> i128 {
        self.0
    }

    pub const fn is_zero(self) -> bool {
        self.0 == 0
    }

    pub const fn is_negative(self) -> bool {
        self.0 < 0
    }

    pub fn checked_add(self, rhs: Self) -> Option<Self> {
        self.0.checked_add(rhs.0).map(Self)
    }

    pub fn checked_sub(self, rhs: Self) -> Option<Self> {
        self.0.checked_sub(rhs.0).map(Self)
    }

    /// Exact fixed-point multiplication (`(a * b) / 10^12`) with overflow protection.
    pub fn checked_mul(self, rhs: Self) -> Option<Self> {
        // Decompose `self` into whole + fractional parts to avoid i128 overflow on normal prices
        let a_whole = self.0 / FIXED_DECIMAL_SCALE;
        let a_frac = self.0 % FIXED_DECIMAL_SCALE;
        let part1 = a_whole.checked_mul(rhs.0)?;
        let part2 = a_frac.checked_mul(rhs.0)? / FIXED_DECIMAL_SCALE;
        part1.checked_add(part2).map(Self)
    }

    /// Exact fixed-point division (`(a * 10^12) / b`).
    pub fn checked_div(self, rhs: Self) -> Option<Self> {
        if rhs.0 == 0 {
            return None;
        }
        let numer = self.0.checked_mul(FIXED_DECIMAL_SCALE)?;
        numer.checked_div(rhs.0).map(Self)
    }

    /// Canonical exact decimal string representation (trims trailing fractional zeros, keeps >=1 decimal place).
    pub fn to_canonical_string(self) -> String {
        let sign = if self.0 < 0 { "-" } else { "" };
        let abs = self.0.unsigned_abs();
        let scale = FIXED_DECIMAL_SCALE as u128;
        let whole = abs / scale;
        let frac = abs % scale;
        if frac == 0 {
            return format!("{sign}{whole}.0");
        }
        let frac_padded = format!("{frac:012}");
        let trimmed = frac_padded.trim_end_matches('0');
        format!("{sign}{whole}.{trimmed}")
    }
}

impl fmt::Display for FixedDecimal {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.to_canonical_string())
    }
}

impl FromStr for FixedDecimal {
    type Err = DomainError;

    fn from_str(raw: &str) -> Result<Self, Self::Err> {
        let s = raw.trim();
        if s.is_empty() {
            return Err(DomainError::Validation("Empty FixedDecimal string".into()));
        }
        let (neg, body) = if let Some(rest) = s.strip_prefix('-') {
            (true, rest)
        } else if let Some(rest) = s.strip_prefix('+') {
            (false, rest)
        } else {
            (false, s)
        };
        if body.is_empty() {
            return Err(DomainError::Validation(format!(
                "Invalid FixedDecimal '{raw}'"
            )));
        }
        let (whole_str, frac_str) = match body.split_once('.') {
            Some((w, f)) => (w, f),
            None => (body, ""),
        };
        if frac_str.len() > 12 {
            return Err(DomainError::Validation(format!(
                "FixedDecimal '{raw}' exceeds 12 fractional digits"
            )));
        }
        if (!whole_str.is_empty() && !whole_str.bytes().all(|b| b.is_ascii_digit()))
            || !frac_str.bytes().all(|b| b.is_ascii_digit())
            || (whole_str.is_empty() && frac_str.is_empty())
        {
            return Err(DomainError::Validation(format!(
                "Non-digit characters in FixedDecimal '{raw}'"
            )));
        }
        let whole: i128 = if whole_str.is_empty() {
            0
        } else {
            whole_str
                .parse::<i128>()
                .map_err(|e| DomainError::Validation(format!("FixedDecimal overflow: {e}")))?
        };
        let mut frac_scaled: i128 = 0;
        if !frac_str.is_empty() {
            let mut padded = String::with_capacity(12);
            padded.push_str(frac_str);
            while padded.len() < 12 {
                padded.push('0');
            }
            frac_scaled = padded
                .parse::<i128>()
                .map_err(|e| DomainError::Validation(format!("FixedDecimal frac error: {e}")))?;
        }
        let abs_scaled = whole
            .checked_mul(FIXED_DECIMAL_SCALE)
            .and_then(|v| v.checked_add(frac_scaled))
            .ok_or_else(|| DomainError::Validation(format!("FixedDecimal overflow on '{raw}'")))?;
        let signed = if neg { -abs_scaled } else { abs_scaled };
        Ok(Self(signed))
    }
}

impl Add for FixedDecimal {
    type Output = Self;
    fn add(self, rhs: Self) -> Self::Output {
        Self(self.0.saturating_add(rhs.0))
    }
}

impl Sub for FixedDecimal {
    type Output = Self;
    fn sub(self, rhs: Self) -> Self::Output {
        Self(self.0.saturating_sub(rhs.0))
    }
}

impl Neg for FixedDecimal {
    type Output = Self;
    fn neg(self) -> Self::Output {
        Self(-self.0)
    }
}

/// Bi-temporal observation window separating domain validity (`valid_at` / `period_end`)
/// from public knowledge availability (`available_at`), structurally preventing lookahead bias.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub struct BiTemporalWindow {
    /// Epoch seconds when the underlying event or reporting period ended.
    pub valid_at: i64,
    /// Epoch seconds when the observation became publicly known / queryable (`>= valid_at`).
    pub available_at: i64,
}

impl BiTemporalWindow {
    pub fn try_new(valid_at: i64, available_at: i64) -> Result<Self, DomainError> {
        let win = Self {
            valid_at,
            available_at,
        };
        win.verify()?;
        Ok(win)
    }

    pub const fn instant(ts: i64) -> Self {
        Self {
            valid_at: ts,
            available_at: ts,
        }
    }

    /// Returns true iff this record was already publicly available at `as_of_ts`.
    #[inline]
    pub const fn is_visible_at(&self, as_of_ts: i64) -> bool {
        self.available_at <= as_of_ts
    }
}

impl DataInvariant for BiTemporalWindow {
    fn verify(&self) -> Result<(), DomainError> {
        if self.available_at < self.valid_at {
            return Err(DomainError::Validation(format!(
                "Bi-temporal violation: available_at ({}) precedes valid_at ({})",
                self.available_at, self.valid_at
            )));
        }
        Ok(())
    }
}

/// Four canonical storage archetypes available to sovereign workbenches.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum StorageArchetype {
    /// Host-managed ACID SQLite (`custos.db` for core, `wb_<id>.sqlite` for specialist packs).
    RelationalSqlite,
    /// Immutable bulk/columnar datasets (`workbenches/<id>/datasets/*`).
    ColumnarDataset,
    /// Derived rebuildable index files (`workbenches/<id>/indexes/*`, safe to delete & rebuild).
    DerivedRebuildableIndex,
    /// Content-addressed proof artifacts (`artifacts/sha256/*`).
    ImmutableCasProof,
}

/// Declarative zero-I/O storage contract owned by each [`crate::contributions::pack::WorkbenchModule`].
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct WorkbenchStorageManifest {
    pub workbench_id: String,
    pub modality: DataModality,
    pub archetypes: Vec<StorageArchetype>,
    /// Dedicated SQLite filename (`None` only for built-in core `assistant` sharing `custos.db`).
    pub isolated_sqlite_file: Option<String>,
    /// True when `indexes/` can be deleted at any time and rebuilt from canonical data.
    pub indexes_rebuildable: bool,
    /// Soft storage quota ceiling in bytes before reaper eviction warnings.
    pub default_quota_bytes: u64,
    /// Preserves `wb_<id>.sqlite` & `datasets/` on normal `uninstall` unless `purge_data` is set.
    pub preserve_data_on_uninstall: bool,
}

impl WorkbenchStorageManifest {
    pub fn uses_archetype(&self, archetype: StorageArchetype) -> bool {
        self.archetypes.contains(&archetype)
    }
}

/// Physical serialization format of a [`DatasetHandle`].
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DatasetFormat {
    NativeColumnarCcf1,
    /// UTF-8 newline-delimited JSON without compression.
    JsonLines,
    ZstdJsonLines,
    Parquet,
    Csv,
    SqliteProjection,
    CasBlob,
}

/// Zero-payload dataset descriptor exchanged across Boss, Bots, JSON-RPC, and Workbenches.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct DatasetHandle {
    pub urr: UniversalResourceRef,
    pub modality: DataModality,
    pub stage: PipelineStage,
    pub format: DatasetFormat,
    pub columns: Vec<InferredColumn>,
    pub temporal_window: Option<BiTemporalWindow>,
    pub row_count: u64,
    pub byte_size: u64,
    #[serde(default)]
    pub provenance: Option<DatasetProvenance>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DatasetProvenance {
    pub consent_granted: bool,
    pub curation_policy: String,
    #[serde(default)]
    pub selected_record_ids: Vec<String>,
    pub selected_record_digests: Vec<String>,
    pub source_session_ids: Vec<String>,
    pub eval_revision: Option<String>,
    pub grader_revision: Option<String>,
}

impl DatasetProvenance {
    pub fn validate(&self) -> Result<(), DomainError> {
        if !self.consent_granted {
            return Err(DomainError::Validation(
                "Dataset provenance requires explicit consent".into(),
            ));
        }
        if self.curation_policy.trim().is_empty() {
            return Err(DomainError::Validation(
                "Dataset provenance requires a curation policy revision".into(),
            ));
        }
        if self.selected_record_ids.len() != self.selected_record_digests.len()
            || self
                .selected_record_ids
                .iter()
                .any(|id| id.trim().is_empty())
            || self
                .selected_record_digests
                .iter()
                .any(|digest| digest.trim().is_empty())
        {
            return Err(DomainError::Validation(
                "Dataset provenance requires a non-empty ID and digest for each selected record"
                    .into(),
            ));
        }
        if self
            .source_session_ids
            .iter()
            .any(|id| id.trim().is_empty())
        {
            return Err(DomainError::Validation(
                "Dataset provenance source session IDs must not be empty".into(),
            ));
        }
        if self.eval_revision.is_some() != self.grader_revision.is_some()
            || self
                .eval_revision
                .as_ref()
                .is_some_and(|revision| revision.trim().is_empty())
            || self
                .grader_revision
                .as_ref()
                .is_some_and(|revision| revision.trim().is_empty())
        {
            return Err(DomainError::Validation(
                "Dataset provenance evaluation and grader revisions must be pinned together".into(),
            ));
        }
        Ok(())
    }
}

impl DatasetHandle {
    #[allow(clippy::too_many_arguments)]
    pub fn new(
        urr: UniversalResourceRef,
        modality: DataModality,
        stage: PipelineStage,
        format: DatasetFormat,
        columns: Vec<InferredColumn>,
        temporal_window: Option<BiTemporalWindow>,
        row_count: u64,
        byte_size: u64,
    ) -> Result<Self, DomainError> {
        if urr.sha256.trim().is_empty() {
            return Err(DomainError::Validation(
                "DatasetHandle URR must carry a non-empty SHA-256 digest".into(),
            ));
        }
        if let Some(win) = &temporal_window {
            win.verify()?;
        }
        Ok(Self {
            urr,
            modality,
            stage,
            format,
            columns,
            temporal_window,
            row_count,
            byte_size,
            provenance: None,
        })
    }

    pub fn with_provenance(mut self, provenance: DatasetProvenance) -> Self {
        self.provenance = Some(provenance);
        self
    }

    pub fn is_visible_at(&self, as_of_ts: i64) -> bool {
        self.temporal_window
            .map(|w| w.is_visible_at(as_of_ts))
            .unwrap_or(true)
    }
}

/// Polymorphic read-only data inspection port implemented by dataset-bearing workbenches.
#[async_trait]
pub trait WorkbenchDataPort: Send + Sync {
    /// Lists registered dataset handles owned by this workbench.
    async fn list_datasets(&self) -> Result<Vec<DatasetHandle>, DomainError>;

    /// Resolves and verifies a single dataset handle by URR or dataset ID.
    async fn inspect_dataset(
        &self,
        dataset_id_or_urr: &str,
    ) -> Result<Option<DatasetHandle>, DomainError>;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fixed_decimal_exact_arithmetic_and_parse_roundtrip() {
        let price = FixedDecimal::from_str("68425.125").unwrap();
        let qty = FixedDecimal::from_str("0.4").unwrap();
        let notional = price.checked_mul(qty).unwrap();
        assert_eq!(notional.to_canonical_string(), "27370.05");

        let fee_rate = FixedDecimal::from_str("0.0005").unwrap();
        let fee = notional.checked_mul(fee_rate).unwrap();
        assert_eq!(fee.to_canonical_string(), "13.685025");

        let net = notional - fee;
        assert_eq!(net.to_canonical_string(), "27356.364975");
        assert_eq!(FixedDecimal::from_str(&net.to_string()).unwrap(), net);
    }

    #[test]
    fn bitemporal_window_rejects_lookahead_inversion() {
        assert!(BiTemporalWindow::try_new(2_000, 1_999).is_err());
        let pit = BiTemporalWindow::try_new(1_000, 1_500).unwrap();
        assert!(!pit.is_visible_at(1_200));
        assert!(pit.is_visible_at(1_500));
    }

    #[test]
    fn dataset_provenance_requires_consent_and_paired_pinned_revisions() {
        let provenance = DatasetProvenance {
            consent_granted: true,
            curation_policy: "curation-v1".into(),
            selected_record_ids: vec!["record-1".into()],
            selected_record_digests: vec!["digest-1".into()],
            source_session_ids: vec!["session-1".into()],
            eval_revision: Some("eval-r1".into()),
            grader_revision: Some("grader-r1".into()),
        };
        assert!(provenance.validate().is_ok());

        let mut unconsented = provenance.clone();
        unconsented.consent_granted = false;
        assert!(unconsented.validate().is_err());

        let mut mismatched_records = provenance.clone();
        mismatched_records.selected_record_ids.clear();
        assert!(mismatched_records.validate().is_err());

        let mut unpaired_revision = provenance;
        unpaired_revision.grader_revision = None;
        assert!(unpaired_revision.validate().is_err());
    }

    #[test]
    fn dataset_handles_without_provenance_remain_readable() {
        let urr = UniversalResourceRef::new("research", "dataset", "legacy", "a".repeat(64));
        let handle = DatasetHandle::new(
            urr,
            DataModality::Science,
            PipelineStage::Silver,
            DatasetFormat::JsonLines,
            Vec::new(),
            None,
            1,
            12,
        )
        .unwrap();
        let mut value = serde_json::to_value(handle).unwrap();
        value.as_object_mut().unwrap().remove("provenance");
        let loaded: DatasetHandle = serde_json::from_value(value).unwrap();
        assert!(loaded.provenance.is_none());
    }
}
