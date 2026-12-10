import React from 'react';
import { Copy, GitCommit, Globe, ShieldCheck } from 'lucide-react';
import { stageRegistry } from '@/components/stage/StageRegistry';
import { StageErrorBoundary } from './StageErrorBoundary';
import type { StageArtifact, StageHost } from '@/types/stage';

interface StageLineageTabProps {
  artifact: StageArtifact;
  versions: StageArtifact[];
  enabledWorkbenches: string[];
  host: StageHost;
  onSelectVersion: (ver: number) => void;
}

export const StageLineageTab: React.FC<StageLineageTabProps> = ({
  artifact,
  versions,
  enabledWorkbenches,
  host,
  onSelectVersion,
}) => {
  const dom = stageRegistry.resolveDomain(artifact.domain, enabledWorkbenches);
  const customLineage = dom?.descriptor.lineage?.(artifact, host);

  const metaRows = [
    { label: 'Artifact ID', value: artifact.artifactId },
    { label: 'Domain', value: artifact.domain || `core.${artifact.kind}` },
    { label: 'Workbench', value: artifact.workbenchId || 'assistant' },
    { label: 'CAS SHA-256', value: artifact.casSha256 || 'ephemeral' },
    { label: 'Run / Session', value: artifact.runId || artifact.sessionId || '—' },
    { label: 'Task / Room', value: artifact.taskId || artifact.roomId || '—' },
    { label: 'Author', value: artifact.authorPersonaId ? `${artifact.author} (${artifact.authorPersonaId})` : artifact.author || 'agent' },
    { label: 'Source URI', value: artifact.sourceUrr || '—' },
  ];

  return (
    <div className="flex h-full flex-col gap-3 overflow-y-auto p-3.5 text-[12px]">
      {artifact.digest && (
        <div className="rounded-lg border border-border-subtle bg-surface-1 px-3 py-2">
          <div className="mb-1 flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-fg-muted">
            <ShieldCheck className="size-3.5 text-workbench-accent" />
            <span>Summary Digest</span>
          </div>
          <p className="text-[11.5px] leading-relaxed text-fg-editor">{artifact.digest}</p>
        </div>
      )}

      {customLineage && (
        <StageErrorBoundary fallback={null} resetKey={artifact.key}>
          <div className="rounded-lg border border-border-subtle bg-surface-1 p-3">{customLineage}</div>
        </StageErrorBoundary>
      )}

      <div className="rounded-lg border border-border-subtle bg-surface-1">
        <div className="border-b border-border-subtle px-3 py-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-fg-muted">
          Provenance &amp; Scope Envelope
        </div>
        <div className="divide-y divide-border-subtle/50">
          {metaRows.map((row) => (
            <div key={row.label} className="flex items-center justify-between gap-2 px-3 py-1.5">
              <span className="text-[11px] text-fg-muted shrink-0">{row.label}</span>
              <div className="flex min-w-0 items-center gap-1">
                <span className="truncate font-mono text-[11px] text-fg-editor" title={row.value}>
                  {row.value}
                </span>
                {row.label === 'CAS SHA-256' && artifact.casSha256 && (
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(artifact.casSha256 || '');
                      host.toast('Copied SHA-256');
                    }}
                    className="rounded p-0.5 text-fg-muted hover:bg-surface-2 hover:text-fg-editor cursor-pointer"
                    title="Copy SHA-256"
                  >
                    <Copy className="size-3" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="rounded-lg border border-border-subtle bg-surface-1">
        <div className="flex items-center justify-between border-b border-border-subtle px-3 py-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-fg-muted">
          <span>Version Chain ({versions.length || 1})</span>
          <Globe className="size-3" />
        </div>
        <div className="divide-y divide-border-subtle/50">
          {(versions.length > 0 ? versions : [artifact]).map((v) => {
            const current = v.version === artifact.version;
            return (
              <button
                key={v.key}
                type="button"
                onClick={() => onSelectVersion(v.version)}
                className={`flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left transition cursor-pointer ${
                  current ? 'bg-workbench-accent/15 text-fg-editor' : 'hover:bg-surface-2 text-fg-default'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <GitCommit className="size-3.5 shrink-0 text-workbench-accent" />
                  <span className="font-mono text-[11px] font-semibold">v{v.version}</span>
                  <span className="truncate text-[11px] text-fg-muted">
                    {v.author === 'human' ? 'Human edit' : v.authorPersonaId || 'Agent publish'}
                  </span>
                </div>
                <span className="font-mono text-[10px] text-fg-subtle">
                  {v.casSha256 ? v.casSha256.slice(0, 8) : 'live'}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
