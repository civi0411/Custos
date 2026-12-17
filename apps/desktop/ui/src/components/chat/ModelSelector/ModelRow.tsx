import React from 'react';
import { ChevronRight, Info, AlertTriangle, Check, Loader2, SlidersHorizontal, PowerOff } from 'lucide-react';
import type { UnifiedModelItem } from './types';

export interface ModelRowProps {
  model: UnifiedModelItem;
  providerKey: string;
  index: number;
  isSelected: boolean;
  isHovered: boolean;
  loadingNativeModel: string | null;
  onHover: (e: React.MouseEvent<HTMLDivElement>, model: UnifiedModelItem) => void;
  onClick: (model: UnifiedModelItem) => void;
  onConfigureLocal?: (model: UnifiedModelItem) => void;
  onUnloadLocal?: (model: UnifiedModelItem) => void;
}

const COMPAT_PILL: Record<'green' | 'yellow' | 'red', { label: string; cls: string }> = {
  green: { label: 'Fit', cls: 'border-task-active/35 bg-task-active/10 text-task-active' },
  yellow: { label: 'Tight', cls: 'border-task-blocked/35 bg-task-blocked/10 text-task-blocked' },
  red: { label: 'Over', cls: 'border-task-failed/35 bg-task-failed/10 text-task-failed' },
};

export const ModelRow: React.FC<ModelRowProps> = ({
  model: m,
  providerKey,
  index,
  isSelected,
  isHovered,
  loadingNativeModel,
  onHover,
  onClick,
  onConfigureLocal,
  onUnloadLocal,
}) => {
  const isThisLoading = loadingNativeModel === m.id;
  const isLocalNative = Boolean(m.localFilePath);
  const compat = m.compatibility ? COMPAT_PILL[m.compatibility] : null;
  const inferenceTier =
    isLocalNative || m.provider === 'local' || m.provider === 'lmstudio'
      ? 'Local'
      : m.id.toLowerCase().includes('enclave')
        ? 'Enclave'
        : 'External';

  return (
    <div
      key={`${providerKey}-${m.baseId || m.id}-${index}`}
      className="relative group"
      onMouseEnter={(e) => onHover(e, m)}
    >
      <button
        type="button"
        onClick={() => onClick(m)}
        disabled={isThisLoading}
        className={`w-full text-left px-2 py-1.5 rounded-lg flex items-center justify-between transition select-none cursor-pointer ${
          isSelected
            ? 'border border-task-done bg-surface-2 text-fg-editor shadow-sm'
            : isHovered
            ? 'bg-surface-2/80 text-fg-editor border border-transparent'
            : 'hover:bg-surface-2/50 text-fg-muted hover:text-fg-editor border border-transparent'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0 flex-1">
          {/* Fixed 38px-class aligned status/icon gutter so model names align cleanly */}
          <span className="w-[38px] shrink-0 flex items-center justify-center">
            {isThisLoading ? (
              <Loader2 size={12} className="animate-spin text-task-done" />
            ) : m.isLoaded ? (
              <span className="px-1 py-0.5 rounded text-[8.5px] font-mono border border-task-active/40 bg-task-active/15 text-task-active leading-none">
                VRAM
              </span>
            ) : isSelected ? (
              <Check size={12} className="text-task-done" />
            ) : m.badge ? (
              <span className="px-1 py-0.5 rounded text-[8.5px] font-mono border border-border-default bg-surface-2 text-fg-muted leading-none">
                {m.badge}
              </span>
            ) : (
              <span className="size-1.5 rounded-full bg-border-default" />
            )}
          </span>

          <span className="font-medium text-xs text-fg-editor truncate">
            {m.name}
          </span>

          {/* Quantization / Fit / Context compact chips */}
          {m.quantization && (
            <span className="px-1 py-0.5 rounded text-[9px] font-mono bg-surface-2 text-fg-subtle border border-border-subtle shrink-0">
              {m.quantization}
            </span>
          )}
          {compat && !m.isLoaded && (
            <span className={`px-1 py-0.5 rounded text-[9px] font-mono border shrink-0 ${compat.cls}`}>
              {compat.label}
            </span>
          )}
          {m.contextWindow && (
            <span className="text-[9.5px] font-mono text-fg-subtle shrink-0 tabular-nums">
              {m.contextWindow}
            </span>
          )}
          <span
            className={`px-1 py-0.5 rounded text-[8.5px] font-mono border shrink-0 ${
              inferenceTier === 'Local'
                ? 'border-task-active/30 bg-task-active/10 text-task-active'
                : inferenceTier === 'Enclave'
                  ? 'border-research/35 bg-research/10 text-research'
                  : 'border-border-subtle bg-surface-2 text-fg-subtle'
            }`}
            title={`Inference Tier: ${inferenceTier}`}
          >
            {inferenceTier}
          </span>

          {/* Current Effort Label */}
          {m.supportsEffort && (
            <span className="text-[11px] text-fg-muted capitalize font-sans shrink-0">
              {m.selectedEffort}
            </span>
          )}

          {/* Multi-account Pool Badge */}
          {new Set(m.routes.map((r) => r.accountId)).size > 1 && (
            <span
              className="px-1.5 py-0.5 rounded text-[9px] font-sans border border-research/40 bg-research/15 text-research font-medium shrink-0 flex items-center gap-1"
              title={`${new Set(m.routes.map((r) => r.accountId)).size} accounts pooled with automatic 429 failover`}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-research animate-pulse" />
              {new Set(m.routes.map((r) => r.accountId)).size}x Pool
            </span>
          )}

          {/* Leaving Soon / Notice Badges */}
          {m.isLeavingSoon && (
            <span className="flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[9px] font-sans border border-border-default bg-surface-2 text-fg-muted shrink-0">
              Leaving Soon <Info size={9} />
            </span>
          )}
          {m.notice && (
            <span className="flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[9px] font-sans border border-task-blocked/30 bg-task-blocked/10 text-task-blocked shrink-0">
              <AlertTriangle size={9} /> Notice
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0 ml-1">
          {isLocalNative && onConfigureLocal && (
            <span
              role="button"
              tabIndex={0}
              title="Configure VRAM / Context"
              onClick={(e) => {
                e.stopPropagation();
                onConfigureLocal(m);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  e.stopPropagation();
                  onConfigureLocal(m);
                }
              }}
              className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-1 rounded hover:bg-surface-3 text-fg-subtle hover:text-fg-editor transition cursor-pointer"
            >
              <SlidersHorizontal size={11} />
            </span>
          )}
          {isLocalNative && m.isLoaded && onUnloadLocal && (
            <span
              role="button"
              tabIndex={0}
              title="Eject from VRAM"
              onClick={(e) => {
                e.stopPropagation();
                onUnloadLocal(m);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  e.stopPropagation();
                  onUnloadLocal(m);
                }
              }}
              className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-1 rounded hover:bg-task-failed/15 text-fg-subtle hover:text-task-failed transition cursor-pointer"
            >
              <PowerOff size={11} />
            </span>
          )}
          {m.supportsEffort && (
            <ChevronRight
              size={13}
              className={`transition text-fg-subtle group-hover:text-fg-editor ${
                isHovered ? 'translate-x-0.5 text-task-done' : ''
              }`}
            />
          )}
        </div>
      </button>
    </div>
  );
};
