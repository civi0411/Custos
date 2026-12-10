import React, { useEffect, useState } from 'react';
import { ArrowLeft, Cpu, Save } from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import type { HardwareFitEstimate } from '@/api/gateway_client';
import type { LocalHardwareProfile, LocalModelLoadProfile } from '@/types/domain';
import { ModelMemoryBar } from './ModelMemoryBar';

export interface ModelQuickConfigViewProps {
  modelName: string;
  filePath: string;
  weightBytes: number;
  maxContextLength?: number;
  onBack: () => void;
  onSaveAndLoad: (filePath: string) => Promise<void>;
}

const CONTEXT_PRESETS = [4096, 8192, 16384, 32768, 65536, 131072];

export const ModelQuickConfigView: React.FC<ModelQuickConfigViewProps> = ({
  modelName,
  filePath,
  weightBytes,
  maxContextLength,
  onBack,
  onSaveAndLoad,
}) => {
  const [profile, setProfile] = useState<LocalModelLoadProfile | null>(null);
  const [hardware, setHardware] = useState<LocalHardwareProfile | null>(null);
  const [fitEstimate, setFitEstimate] = useState<HardwareFitEstimate | null>(null);
  const [isEstimating, setIsEstimating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const kvQuant = (profile?.kv_cache_quant ?? 'q8_0') as 'f16' | 'q8_0' | 'q4_0';
  const specMode = (profile?.speculative_mode ?? 'auto') as 'auto' | 'ngram' | 'off';

  useEffect(() => {
    let active = true;
    Promise.all([
      daemonClient.getLocalModelLoadProfile(filePath),
      daemonClient.getLocalHardware().catch(() => null),
    ])
      .then(([profRes, hw]) => {
        if (!active) return;
        setProfile(profRes.profile);
        if (hw) setHardware(hw);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      active = false;
    };
  }, [filePath]);

  useEffect(() => {
    if (!profile) return;
    let active = true;
    setIsEstimating(true);
    const timer = window.setTimeout(() => {
      daemonClient.gateway
        .estimateHardwareFit({
          weightBytes: Math.max(weightBytes, 1),
          contextLength: profile.context_size,
          availableVramBytes: hardware?.metal_vram_limit_bytes,
          availableRamBytes: hardware?.free_ram_bytes,
          kvQuant,
        })
        .then((est) => {
          if (active) {
            setFitEstimate(est);
            setIsEstimating(false);
          }
        })
        .catch(() => {
          if (active) setIsEstimating(false);
        });
    }, 250);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [profile?.context_size, profile?.gpu_mode, profile?.gpu_layers, kvQuant, weightBytes, hardware]);

  const handleApply = async () => {
    if (!profile) return;
    setSaving(true);
    setError(null);
    try {
      const { revision: _r, updated_at: _u, ...desired } = profile;
      await daemonClient.saveLocalModelLoadProfile(desired);
      await onSaveAndLoad(filePath);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const allowedContexts = maxContextLength && maxContextLength > 0
    ? CONTEXT_PRESETS.filter((c) => c <= maxContextLength)
    : CONTEXT_PRESETS;
  const ctxOptions = allowedContexts.length > 0 ? allowedContexts : [profile?.context_size || 8192];

  return (
    <div className="p-2.5 space-y-3 text-xs">
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-border-subtle">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-fg-muted hover:text-fg-editor cursor-pointer"
        >
          <ArrowLeft size={13} />
          <span className="font-medium truncate max-w-[200px]">{modelName}</span>
        </button>
        <span className="inline-flex items-center gap-1 text-[10px] font-mono text-fg-subtle">
          <Cpu size={11} /> Local Config
        </span>
      </div>

      {!profile ? (
        <div className="py-6 text-center text-fg-subtle font-mono text-[11px]">Loading profile…</div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1">
              <span className="text-[10px] font-mono text-fg-muted block">Context Window</span>
              <select
                value={profile.context_size}
                onChange={(e) => setProfile({ ...profile, context_size: Number(e.target.value) })}
                className="w-full rounded-lg border border-border-default bg-surface-2 px-2 py-1 text-[11px] font-mono text-fg-editor outline-none"
              >
                {ctxOptions.map((c) => (
                  <option key={c} value={c}>{Math.round(c / 1024)}k ({c.toLocaleString()})</option>
                ))}
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-[10px] font-mono text-fg-muted block">KV Cache Quant</span>
              <select
                value={kvQuant}
                onChange={(e) => setProfile({ ...profile, kv_cache_quant: e.target.value as 'f16' | 'q8_0' | 'q4_0' })}
                className="w-full rounded-lg border border-border-default bg-surface-2 px-2 py-1 text-[11px] font-mono text-fg-editor outline-none"
              >
                <option value="q8_0">Q8_0 (Balanced)</option>
                <option value="q4_0">Q4_0 (Low VRAM)</option>
                <option value="f16">F16 (Full Precision)</option>
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-[10px] font-mono text-fg-muted block">GPU Offload</span>
              <select
                value={profile.gpu_mode}
                onChange={(e) => setProfile({ ...profile, gpu_mode: e.target.value as LocalModelLoadProfile['gpu_mode'] })}
                className="w-full rounded-lg border border-border-default bg-surface-2 px-2 py-1 text-[11px] font-mono text-fg-editor outline-none"
              >
                <option value="auto">Auto</option>
                <option value="max">Max Layers</option>
                <option value="manual">Manual Layers</option>
                <option value="off">CPU Only</option>
              </select>
            </label>

            {profile.gpu_mode === 'manual' ? (
              <label className="space-y-1">
                <span className="text-[10px] font-mono text-fg-muted block">GPU Layers</span>
                <input
                  type="number"
                  min={0}
                  max={200}
                  value={profile.gpu_layers ?? 32}
                  onChange={(e) => setProfile({ ...profile, gpu_layers: Number(e.target.value) })}
                  className="w-full rounded-lg border border-border-default bg-surface-2 px-2 py-1 text-[11px] font-mono text-fg-editor outline-none"
                />
              </label>
            ) : (
              <label className="flex items-center gap-2 pt-4 text-[11px] font-mono text-fg-muted cursor-pointer">
                <input
                  type="checkbox"
                  checked={profile.flash_attention ?? true}
                  onChange={(e) => setProfile({ ...profile, flash_attention: e.target.checked })}
                  className="accent-fg-editor"
                />
                <span>Flash Attention</span>
              </label>
            )}

            <label className="space-y-1">
              <span className="text-[10px] font-mono text-fg-muted block">Speculative Decode</span>
              <select
                value={specMode}
                onChange={(e) => setProfile({ ...profile, speculative_mode: e.target.value as 'auto' | 'ngram' | 'off' })}
                className="w-full rounded-lg border border-border-default bg-surface-2 px-2 py-1 text-[11px] font-mono text-fg-editor outline-none"
              >
                <option value="auto">Auto (N-gram 0 VRAM)</option>
                <option value="ngram">N-gram Mod</option>
                <option value="off">Off</option>
              </select>
            </label>

            <label className="flex items-center gap-2 pt-4 text-[11px] font-mono text-fg-muted cursor-pointer">
              <input
                type="checkbox"
                checked={profile.vision_enabled ?? true}
                onChange={(e) => setProfile({ ...profile, vision_enabled: e.target.checked })}
                className="accent-fg-editor"
              />
              <span>Vision (mmproj)</span>
            </label>
          </div>

          {fitEstimate && (
            <div className="rounded-lg border border-border-subtle bg-surface-2/50 p-2.5">
              <ModelMemoryBar
                weightBytes={fitEstimate.weight_bytes}
                kvCacheBytes={fitEstimate.kv_cache_bytes}
                overheadBytes={fitEstimate.compute_overhead_bytes}
                availableVramBytes={fitEstimate.available_vram_bytes ?? hardware?.metal_vram_limit_bytes}
                tier={fitEstimate.tier}
                isStale={isEstimating}
              />
            </div>
          )}

          {error && (
            <div className="rounded-md border border-task-failed/30 bg-task-failed/10 px-2 py-1.5 text-[10.5px] font-mono text-task-failed">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onBack}
              className="px-2.5 py-1 rounded-md border border-border-default text-[11px] text-fg-muted hover:text-fg-editor cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleApply()}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-fg-editor text-canvas text-[11px] font-semibold hover:opacity-90 disabled:opacity-50 cursor-pointer"
            >
              <Save size={11} />
              {saving ? 'Applying…' : 'Save & Apply'}
            </button>
          </div>
        </>
      )}
    </div>
  );
};
