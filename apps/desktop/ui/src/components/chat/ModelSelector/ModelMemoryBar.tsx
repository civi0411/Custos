import React from 'react';
import type { HardwareFitEstimate } from '@/api/gateway_client';

export interface ModelMemoryBarProps {
  weightBytes: number;
  kvCacheBytes: number;
  overheadBytes: number;
  availableVramBytes?: number | null;
  tier?: HardwareFitEstimate['tier'];
  isStale?: boolean;
  compact?: boolean;
}

function fmtGb(bytes: number): string {
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)}G`;
}

const TIER_META: Record<
  HardwareFitEstimate['tier'],
  { label: string; badgeClass: string }
> = {
  full_gpu: { label: 'Full GPU', badgeClass: 'border-task-active/35 bg-task-active/10 text-task-active' },
  partial_offload: { label: 'Partial GPU', badgeClass: 'border-task-blocked/35 bg-task-blocked/10 text-task-blocked' },
  cpu_only: { label: 'CPU Offload', badgeClass: 'border-border-default bg-surface-2 text-fg-muted' },
  exceeds_memory: { label: 'Exceeds RAM', badgeClass: 'border-task-failed/35 bg-task-failed/10 text-task-failed' },
  unknown_hardware: { label: 'Est.', badgeClass: 'border-border-default bg-surface-2 text-fg-subtle' },
};

export const ModelMemoryBar: React.FC<ModelMemoryBarProps> = ({
  weightBytes,
  kvCacheBytes,
  overheadBytes,
  availableVramBytes,
  tier = 'unknown_hardware',
  isStale = false,
  compact = false,
}) => {
  const totalRequired = weightBytes + kvCacheBytes + overheadBytes;
  const capacity = availableVramBytes && availableVramBytes > 0 ? availableVramBytes : Math.max(totalRequired, 1);
  const wPct = Math.min(100, (weightBytes / capacity) * 100);
  const kvPct = Math.min(Math.max(0, 100 - wPct), (kvCacheBytes / capacity) * 100);
  const ovPct = Math.min(Math.max(0, 100 - wPct - kvPct), (overheadBytes / capacity) * 100);
  const exceeds = Boolean(availableVramBytes && availableVramBytes > 0 && totalRequired > availableVramBytes);
  const meta = TIER_META[tier] ?? TIER_META.unknown_hardware;

  return (
    <div className={`space-y-1.5 transition-opacity duration-150 ${isStale ? 'opacity-50' : 'opacity-100'}`}>
      <div className="flex items-center justify-between gap-2 text-[10px] font-mono tabular-nums">
        <span className="text-fg-muted">
          VRAM <strong className="text-fg-editor">{fmtGb(totalRequired)}</strong>
          {availableVramBytes ? ` / ${fmtGb(availableVramBytes)}` : ''}
        </span>
        <span className={`px-1.5 py-0.5 rounded border text-[9px] ${meta.badgeClass}`}>
          {meta.label}
        </span>
      </div>

      <div
        className={`w-full rounded-full bg-canvas overflow-hidden flex ${compact ? 'h-1.5' : 'h-2'} ${
          exceeds ? 'ring-1 ring-task-failed/60' : 'border border-border-subtle/70'
        }`}
        title={`Weights ${fmtGb(weightBytes)} · KV Cache ${fmtGb(kvCacheBytes)} · Compute ${fmtGb(overheadBytes)}`}
      >
        <div className="bg-task-active/80 h-full transition-all duration-150" style={{ width: `${wPct}%` }} />
        <div className="bg-research/80 h-full transition-all duration-150" style={{ width: `${kvPct}%` }} />
        <div className="bg-task-blocked/80 h-full transition-all duration-150" style={{ width: `${ovPct}%` }} />
      </div>

      {!compact && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[9.5px] font-mono text-fg-subtle tabular-nums">
          <span className="inline-flex items-center gap-1">
            <span className="size-1.5 rounded-full bg-task-active/80" /> Weights {fmtGb(weightBytes)}
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="size-1.5 rounded-full bg-research/80" /> KV {fmtGb(kvCacheBytes)}
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="size-1.5 rounded-full bg-task-blocked/80" /> Ops {fmtGb(overheadBytes)}
          </span>
        </div>
      )}
    </div>
  );
};
