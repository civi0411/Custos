//! Pure Zero-I/O execution cost, square-root market-impact & participation-cap model (`T2.8`).

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "mode", rename_all = "snake_case")]
pub enum ExecutionCostModel {
    /// Constant slippage in basis points (legacy preset).
    FlatBps { slippage_bps: f64 },
    /// Almgren-Chriss-style square-root market impact:
    /// `bps = base_bps + 10_000 * impact_coeff * bar_sigma * sqrt(qty / adv)`.
    SquareRootImpact {
        base_bps: f64,
        impact_coeff: f64,
        max_participation_pct: f64,
    },
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ExecutionImpactEstimate {
    pub slippage_bps: f64,
    pub participation_pct: Option<f64>,
    pub exceeds_participation_cap: bool,
    pub warning: Option<String>,
}

impl Default for ExecutionCostModel {
    fn default() -> Self {
        Self::FlatBps { slippage_bps: 2.0 }
    }
}

impl ExecutionCostModel {
    /// Estimates one-way slippage in bps and flags liquidity/participation breaches.
    pub fn estimate(
        &self,
        order_qty: f64,
        adv: Option<f64>,
        bar_sigma: Option<f64>,
        bar_volume: Option<f64>,
    ) -> ExecutionImpactEstimate {
        let qty = order_qty.abs();
        match self {
            Self::FlatBps { slippage_bps } => ExecutionImpactEstimate {
                slippage_bps: if slippage_bps.is_finite() {
                    slippage_bps.max(0.0)
                } else {
                    0.0
                },
                participation_pct: bar_volume
                    .filter(|v| v.is_finite() && *v > 0.0)
                    .map(|v| (qty / v) * 100.0),
                exceeds_participation_cap: false,
                warning: None,
            },
            Self::SquareRootImpact {
                base_bps,
                impact_coeff,
                max_participation_pct,
            } => {
                let base = if base_bps.is_finite() {
                    base_bps.max(0.0)
                } else {
                    0.0
                };
                let impact = match (adv, bar_sigma) {
                    (Some(a), Some(sig))
                        if a.is_finite() && a > 0.0 && sig.is_finite() && sig >= 0.0 =>
                    {
                        10_000.0 * impact_coeff.max(0.0) * sig * (qty / a).sqrt()
                    }
                    _ => 0.0,
                };
                let participation_pct = bar_volume
                    .filter(|v| v.is_finite() && *v > 0.0)
                    .map(|v| (qty / v) * 100.0);
                let exceeds = max_participation_pct.is_finite()
                    && *max_participation_pct > 0.0
                    && participation_pct.is_some_and(|p| p > *max_participation_pct);
                let warning = if exceeds {
                    Some(format!(
                        "Order participation {:.2}% exceeds bar cap {:.2}% — liquidity/partial-fill risk",
                        participation_pct.unwrap_or(0.0),
                        max_participation_pct
                    ))
                } else {
                    None
                };
                ExecutionImpactEstimate {
                    slippage_bps: base + impact,
                    participation_pct,
                    exceeds_participation_cap: exceeds,
                    warning,
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn square_root_impact_scales_with_size_and_flags_participation_cap() {
        let model = ExecutionCostModel::SquareRootImpact {
            base_bps: 1.5,
            impact_coeff: 0.5,
            max_participation_pct: 10.0,
        };
        let small = model.estimate(100.0, Some(100_000.0), Some(0.02), Some(5_000.0));
        let large = model.estimate(2_000.0, Some(100_000.0), Some(0.02), Some(5_000.0));
        assert!(large.slippage_bps > small.slippage_bps);
        assert!(!small.exceeds_participation_cap);
        assert!(large.exceeds_participation_cap);
        assert!(large.warning.is_some());
    }
}
