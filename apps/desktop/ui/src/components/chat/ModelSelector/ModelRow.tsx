import React from 'react';
import { ChevronRight, Info, AlertTriangle } from 'lucide-react';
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
}

export const ModelRow: React.FC<ModelRowProps> = ({
  model: m,
  providerKey,
  index,
  isSelected,
  isHovered,
  loadingNativeModel,
  onHover,
  onClick,
}) => {
  return (
    <div
      key={`${providerKey}-${m.baseId || m.id}-${index}`}
      className="relative"
      onMouseEnter={(e) => onHover(e, m)}
    >
      <button
        type="button"
        onClick={() => onClick(m)}
        disabled={loadingNativeModel !== null}
        className={`w-full text-left px-2.5 py-1.5 rounded-lg flex items-center justify-between transition group select-none ${
          isSelected
            ? 'border border-task-done bg-surface-2 text-fg-editor shadow-sm'
            : isHovered
            ? 'bg-surface-2/80 text-fg-editor border border-transparent'
            : 'hover:bg-surface-2/50 text-fg-muted hover:text-fg-editor border border-transparent'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <span className="font-medium text-xs text-fg-editor truncate">
            {m.name}
          </span>

          {/* Current Effort Label */}
          {m.supportsEffort && (
            <span className="text-[11px] text-fg-muted capitalize font-sans shrink-0">
              {m.selectedEffort}
            </span>
          )}

          {/* In RAM / Custom Badge */}
          {m.badge && (
            <span
              className={`px-1.5 py-0.5 rounded text-[9px] font-sans border shrink-0 ${
                m.badge === 'Loaded'
                  ? 'border-task-active/40 bg-task-active/10 text-task-active font-medium'
                  : 'border-border-default bg-surface-2 text-fg-muted'
              }`}
            >
              {m.badge}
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

          {/* Leaving Soon Badge */}
          {m.isLeavingSoon && (
            <span className="flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[9px] font-sans border border-border-default bg-surface-2 text-fg-muted shrink-0">
              Leaving Soon
              <Info size={9} />
            </span>
          )}

          {/* Notice Badge */}
          {m.notice && (
            <span className="flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[9px] font-sans border border-task-blocked/30 bg-task-blocked/10 text-task-blocked shrink-0">
              <AlertTriangle size={9} />
              Notice
              <Info size={9} />
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0 ml-1">
          {/* Chevron Right for Effort Submenu */}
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
