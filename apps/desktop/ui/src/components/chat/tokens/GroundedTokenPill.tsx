import React from 'react';
import { AlertTriangle, CheckCircle2, Loader2 } from 'lucide-react';
import { groundedTokenRegistry, type GroundedTokenHost, type GroundedTokenSummary } from './GroundedTokenRegistry';
import type { GroundedTokenKind, ParsedGroundedToken } from './remarkGroundedTokens';
import { tokenCacheKey } from './useGroundedTokenBatch';

interface GroundedTokenPillProps {
  kind: GroundedTokenKind;
  id: string;
  strategy?: string;
  keyAttr?: string;
  path?: string;
  line?: number;
  version?: number;
  label?: string;
  streaming?: boolean;
  resolvedMap?: Record<string, GroundedTokenSummary>;
  host?: GroundedTokenHost;
}

export const GroundedTokenPill: React.FC<GroundedTokenPillProps> = ({
  kind,
  id,
  strategy,
  keyAttr,
  path,
  line,
  version,
  label,
  streaming,
  resolvedMap,
  host,
}) => {
  if (streaming) {
    return (
      <span className="inline-flex items-center gap-1 rounded border border-border-subtle bg-surface-2/60 px-1.5 py-0.5 align-baseline font-mono text-[11px] text-fg-muted animate-pulse">
        <Loader2 className="size-3 animate-spin" />
        <span>{label || 'Resolving…'}</span>
      </span>
    );
  }

  const parsed: ParsedGroundedToken = { kind, id, strategy, key: keyAttr, path, line, version, label };
  const summary = resolvedMap?.[tokenCacheKey(kind, id, keyAttr, version, line)];
  const handler = groundedTokenRegistry.get(kind);
  const Icon = handler?.icon;

  // Anti-spoofing: for metrics, always render DB value instead of trusting agent label text
  const displayText =
    kind === 'metric'
      ? summary?.db_display_value || `${keyAttr || 'metric'} (${id})`
      : summary?.title || label || path || id;

  const isMismatch = Boolean(summary?.label_mismatch);
  const isUnverified = summary ? !summary.verified : false;
  const toneClass = isMismatch || isUnverified
    ? 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300'
    : 'border-workbench-accent/30 bg-workbench-accent/10 text-fg-editor hover:bg-workbench-accent/20';

  return (
    <button
      type="button"
      onClick={() => groundedTokenRegistry.open(parsed, summary, host || {})}
      onContextMenu={(e) => {
        if (!host?.askWhyAnchor) return;
        e.preventDefault();
        host.askWhyAnchor(groundedTokenRegistry.toAnchor(parsed), displayText);
      }}
      title={
        isMismatch
          ? `DB value (${summary?.db_display_value}) differs from agent label "${label}". Right-click to Ask Why.`
          : summary
            ? `${summary.status.toUpperCase()} · ${displayText} (Click to open, Right-click to Ask Why)`
            : `${kind}: ${displayText}`
      }
      className={`mx-0.5 inline-flex items-center gap-1 rounded border px-1.5 py-0.5 align-baseline text-[11.5px] font-medium transition cursor-pointer ${toneClass}`}
    >
      {Icon && <Icon className="size-3 shrink-0" />}
      <span className="max-w-[220px] truncate">{displayText}</span>
      {summary?.badge && kind !== 'metric' && (
        <span className="rounded bg-surface-0/70 px-1 font-mono text-[10px] text-fg-muted">
          {summary.badge}
        </span>
      )}
      {isMismatch || isUnverified ? (
        <AlertTriangle className="size-3 shrink-0 text-amber-400" />
      ) : summary?.verified ? (
        <CheckCircle2 className="size-2.5 shrink-0 text-emerald-400/90" />
      ) : null}
    </button>
  );
};
