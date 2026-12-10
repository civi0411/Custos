//! Analytical 5-Path KV-Cache Estimator, `-ot` FFN/MoE Weight-Spill Planner, and LRU Slot Eviction.

use std::path::Path;

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum KvQuantKind {
    F16,
    Q8_0,
    Q4_0,
}

impl KvQuantKind {
    pub fn from_label(label: Option<&str>) -> Self {
        match label.map(|s| s.trim().to_ascii_lowercase()).as_deref() {
            Some("q4_0") | Some("q4") => Self::Q4_0,
            Some("q8_0") | Some("q8") => Self::Q8_0,
            _ => Self::F16,
        }
    }

    pub fn bytes_per_element(self) -> f64 {
        match self {
            Self::F16 => 2.0,
            Self::Q8_0 => 34.0 / 32.0,
            Self::Q4_0 => 18.0 / 32.0,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum HardwareFitTier {
    FullGpu,
    PartialOffload,
    CpuOnly,
    ExceedsMemory,
    UnknownHardware,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModelMemorySpec {
    pub total_weight_bytes: u64,
    pub num_layers: u32,
    pub num_kv_heads: u32,
    pub head_dim: u32,
    pub context_length: u32,
    pub parallel_slots: u32,
    pub is_moe: bool,
    pub sliding_window: Option<u32>,
    pub mla_kv_lora_rank: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HardwareFitEstimate {
    pub tier: HardwareFitTier,
    pub weight_bytes: u64,
    pub kv_cache_bytes: u64,
    pub compute_overhead_bytes: u64,
    pub total_required_bytes: u64,
    pub available_vram_bytes: Option<u64>,
    /// Recommended `llama-server` `-ot` FFN/MoE weight-spill flags keeping KV cache GPU-resident.
    pub recommended_ot_flags: Vec<String>,
}

#[derive(Debug, Clone)]
pub struct ResidentSlotSummary {
    pub slot_id: String,
    pub active_generations: u32,
    pub last_used_ms: i64,
    pub planned_vram_mib: u64,
}

pub struct OffloadPlacementPlanner;

impl OffloadPlacementPlanner {
    /// 256-cell aligned KV cache estimator supporting Standard GQA, SWA, and DeepSeek MLA.
    pub fn estimate_kv_cache_bytes(
        spec: &ModelMemorySpec,
        k_quant: KvQuantKind,
        v_quant: KvQuantKind,
    ) -> u64 {
        let slots = spec.parallel_slots.max(1) as u64;
        let ctx_aligned = ((spec.context_length as u64).div_ceil(256)) * 256;
        let total_cells = if let Some(swa) = spec.sliding_window {
            let swa_cells = ((swa as u64 + 512).min(ctx_aligned).div_ceil(256)) * 256;
            swa_cells * slots
        } else {
            ctx_aligned * slots
        };

        let bytes_per_layer = if let Some(lora_rank) = spec.mla_kv_lora_rank {
            let dim = (lora_rank as f64) + (spec.head_dim as f64 / 2.0);
            (total_cells as f64) * dim * k_quant.bytes_per_element()
        } else {
            let kv_width = (spec.num_kv_heads as f64) * (spec.head_dim as f64);
            (total_cells as f64)
                * kv_width
                * (k_quant.bytes_per_element() + v_quant.bytes_per_element())
        };

        ((spec.num_layers as f64) * bytes_per_layer).ceil() as u64
    }

    /// Evaluates hardware fit and plans `-ot` FFN/MoE weight spilling (preserving GPU KV cache).
    pub fn plan(
        spec: &ModelMemorySpec,
        available_vram_bytes: Option<u64>,
        available_ram_bytes: Option<u64>,
        k_quant: KvQuantKind,
        v_quant: KvQuantKind,
    ) -> HardwareFitEstimate {
        let kv_bytes = Self::estimate_kv_cache_bytes(spec, k_quant, v_quant);
        let compute_overhead = 512 * 1024 * 1024u64;
        let total_required = spec
            .total_weight_bytes
            .saturating_add(kv_bytes)
            .saturating_add(compute_overhead);

        let Some(vram) = available_vram_bytes else {
            return HardwareFitEstimate {
                tier: HardwareFitTier::UnknownHardware,
                weight_bytes: spec.total_weight_bytes,
                kv_cache_bytes: kv_bytes,
                compute_overhead_bytes: compute_overhead,
                total_required_bytes: total_required,
                available_vram_bytes: None,
                recommended_ot_flags: Vec::new(),
            };
        };

        let reserve = 1_536 * 1024 * 1024u64; // 1.5 GiB driver headroom
        let usable_vram = vram.saturating_sub(reserve);
        if total_required <= usable_vram {
            return HardwareFitEstimate {
                tier: HardwareFitTier::FullGpu,
                weight_bytes: spec.total_weight_bytes,
                kv_cache_bytes: kv_bytes,
                compute_overhead_bytes: compute_overhead,
                total_required_bytes: total_required,
                available_vram_bytes: Some(vram),
                recommended_ot_flags: Vec::new(),
            };
        }

        // Keep KV cache + compute on GPU and spill FFN/MoE weights via `-ot` if host RAM permits.
        let shortfall = total_required.saturating_sub(usable_vram);
        let per_layer_weight = spec.total_weight_bytes / (spec.num_layers.max(1) as u64);
        let spill_layers = shortfall
            .div_ceil(per_layer_weight.max(1))
            .min(spec.num_layers as u64) as u32;
        let mut ot_flags = Vec::new();
        if spill_layers > 0 && kv_bytes.saturating_add(compute_overhead) < usable_vram {
            let start_layer = spec.num_layers.saturating_sub(spill_layers);
            let pattern = if spec.is_moe {
                format!(
                    "^blk\\.({}..{})\\.ffn_(up|gate|down|gate_up)_(exps|chexps)\\.weight$=CPU",
                    start_layer,
                    spec.num_layers.saturating_sub(1)
                )
            } else {
                format!(
                    "^blk\\.({}..{})\\.ffn_(up|gate|down)\\.weight$=CPU",
                    start_layer,
                    spec.num_layers.saturating_sub(1)
                )
            };
            ot_flags.push(pattern);
            let tier = if available_ram_bytes.is_none_or(|ram| ram >= shortfall) {
                HardwareFitTier::PartialOffload
            } else {
                HardwareFitTier::ExceedsMemory
            };
            return HardwareFitEstimate {
                tier,
                weight_bytes: spec.total_weight_bytes,
                kv_cache_bytes: kv_bytes,
                compute_overhead_bytes: compute_overhead,
                total_required_bytes: total_required,
                available_vram_bytes: Some(vram),
                recommended_ot_flags: ot_flags,
            };
        }

        let tier = if available_ram_bytes.is_some_and(|ram| ram >= total_required) {
            HardwareFitTier::CpuOnly
        } else {
            HardwareFitTier::ExceedsMemory
        };
        HardwareFitEstimate {
            tier,
            weight_bytes: spec.total_weight_bytes,
            kv_cache_bytes: kv_bytes,
            compute_overhead_bytes: compute_overhead,
            total_required_bytes: total_required,
            available_vram_bytes: Some(vram),
            recommended_ot_flags: Vec::new(),
        }
    }

    /// Selects idle slots by oldest `last_used_ms` until `freed >= short_mib`.
    pub fn select_lru_eviction_victims(
        slots: &[ResidentSlotSummary],
        exclude_slot_id: &str,
        short_mib: u64,
    ) -> Vec<String> {
        if short_mib == 0 {
            return Vec::new();
        }
        let mut idle: Vec<&ResidentSlotSummary> = slots
            .iter()
            .filter(|s| s.slot_id != exclude_slot_id && s.active_generations == 0)
            .collect();
        idle.sort_by_key(|s| s.last_used_ms);
        let mut freed = 0u64;
        let mut victims = Vec::new();
        for s in idle {
            victims.push(s.slot_id.clone());
            freed = freed.saturating_add(s.planned_vram_mib);
            if freed >= short_mib {
                return victims;
            }
        }
        Vec::new()
    }

    /// Evaluates hardware fit and `-ot` spill flags for a local model file on disk.
    pub fn estimate_from_path(
        model_path: &Path,
        context_size: usize,
        parallel_slots: u32,
        kv_quant: Option<&str>,
    ) -> HardwareFitEstimate {
        let hw = crate::models::local::local_inference::discovery::metal_probe::probe_local_hardware();
        let file_bytes = std::fs::metadata(model_path).map(|m| m.len()).unwrap_or(0);
        let inspect =
            crate::models::local::local_inference::discovery::gguf_inspector::inspect_gguf_file(
                model_path,
                "runtime",
                &hw,
            )
            .ok();
        let ctx_len = if context_size > 0 {
            context_size.min(u32::MAX as usize) as u32
        } else {
            inspect
                .as_ref()
                .map(|i| i.context_length.min(u32::MAX as u64) as u32)
                .filter(|&c| c > 0)
                .unwrap_or(4096)
        };
        let name_lower = model_path.to_string_lossy().to_ascii_lowercase();
        let spec = ModelMemorySpec {
            total_weight_bytes: inspect
                .as_ref()
                .map(|i| i.file_size_bytes)
                .filter(|&b| b > 0)
                .unwrap_or(file_bytes),
            num_layers: 32,
            num_kv_heads: 8,
            head_dim: 128,
            context_length: ctx_len.max(512),
            parallel_slots: parallel_slots.max(1),
            is_moe: name_lower.contains("moe")
                || name_lower.contains("mixtral")
                || name_lower.contains("deepseek")
                || name_lower.contains("qwen3-30b")
                || name_lower.contains("qwen3-235b"),
            sliding_window: None,
            mla_kv_lora_rank: if name_lower.contains("deepseek") {
                Some(512)
            } else {
                None
            },
        };
        let kv = KvQuantKind::from_label(kv_quant);
        Self::plan(
            &spec,
            Some(hw.metal_vram_limit_bytes),
            Some(hw.free_ram_bytes),
            kv,
            kv,
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn plans_ot_weight_spill_instead_of_cpu_kv_eviction() {
        let spec = ModelMemorySpec {
            total_weight_bytes: 18 * 1024 * 1024 * 1024,
            num_layers: 32,
            num_kv_heads: 8,
            head_dim: 128,
            context_length: 8192,
            parallel_slots: 1,
            is_moe: true,
            sliding_window: None,
            mla_kv_lora_rank: None,
        };
        let plan = OffloadPlacementPlanner::plan(
            &spec,
            Some(16 * 1024 * 1024 * 1024),
            Some(64 * 1024 * 1024 * 1024),
            KvQuantKind::Q8_0,
            KvQuantKind::Q8_0,
        );
        assert_eq!(plan.tier, HardwareFitTier::PartialOffload);
        assert_eq!(plan.recommended_ot_flags.len(), 1);
        assert!(plan.recommended_ot_flags[0].contains("exps"));
    }

    #[test]
    fn lru_evictor_selects_oldest_idle_slots_to_cover_shortfall() {
        let slots = vec![
            ResidentSlotSummary {
                slot_id: "s_active".into(),
                active_generations: 1,
                last_used_ms: 1,
                planned_vram_mib: 8000,
            },
            ResidentSlotSummary {
                slot_id: "s_old".into(),
                active_generations: 0,
                last_used_ms: 10,
                planned_vram_mib: 4000,
            },
            ResidentSlotSummary {
                slot_id: "s_mid".into(),
                active_generations: 0,
                last_used_ms: 20,
                planned_vram_mib: 4000,
            },
        ];
        let victims = OffloadPlacementPlanner::select_lru_eviction_victims(&slots, "s_new", 6000);
        assert_eq!(victims, vec!["s_old", "s_mid"]);
    }
}
