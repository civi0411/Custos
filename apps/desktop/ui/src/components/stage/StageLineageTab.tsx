import React, { useState } from 'react';
import { Copy, GitCommit, Globe, MessageSquarePlus, RotateCcw, ShieldCheck } from 'lucide-react';
import { stageRegistry } from '@/components/stage/StageRegistry';
import { daemonClient } from '@/api/daemon_client';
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
  const [subthreadOpen, setSubthreadOpen] = useState(false);
  const [subthreadPrompt, setSubthreadPrompt] = useState('');
  const [rewinding, setRewinding] = useState(false);
  const [rewindPreview, setRewindPreview] = useState<{
    touched: number;
    conflicts: number;
  } | null>(null);

  const handleDryRunRewind = async () => {
    if (!artifact.sessionId || rewinding) return;
    setRewinding(true);
    try {
      const report = await daemonClient.gateway.rewindSession(artifact.sessionId, [], { dryRun: true });
      const touched = report.restored_paths.length + report.removed_paths.length;
      setRewindPreview({ touched, conflicts: report.conflicts.length });
      if (report.conflicts.length > 0) {
        host.toast(`Rewind blocked: ${report.conflicts.length} conflict(s) detected`);
      } else {
        host.toast(`Rewind preview ready (${touched} file(s) reversible)`);
      }
    } catch (err) {
      host.toast(`Rewind check failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setRewinding(false);
    }
  };

  const handleConfirmRewind = async () => {
    if (!artifact.sessionId || rewinding) return;
    setRewinding(true);
    try {
      const report = await daemonClient.gateway.rewindSession(artifact.sessionId, [], { dryRun: false });
      const touched = report.restored_paths.length + report.removed_paths.length;
      setRewindPreview(null);
      window.dispatchEvent(new CustomEvent('custos:workspace-mutated'));
      host.toast(`Rewound ${touched} file(s) safely`);
    } catch (err) {
      host.toast(`Rewind failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setRewinding(false);
    }
  };

  const handleSendSubthread = () => {
    const q = subthreadPrompt.trim();
    if (!q) return;
    const anchor = `[ISOLATED_VERIFICATION_SUBTHREAD artifact="${artifact.artifactId}" version="v${artifact.version}" sha="${artifact.casSha256 || 'live'}" run="${artifact.runId || 'none'}"]\n${q}`;
    host.askAgent(anchor, artifact.sessionId);
    setSubthreadPrompt('');
    setSubthreadOpen(false);
    host.toast('Opened verification subthread');
  };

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
          <span>Causal Anchor &amp; Version DAG ({versions.length || 1})</span>
          <div className="flex items-center gap-1.5">
            {artifact.sessionId && (
              <>
                <button
                  type="button"
                  onClick={() => void handleDryRunRewind()}
                  disabled={rewinding}
                  className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium text-fg-default hover:bg-surface-2 cursor-pointer"
                  title="Preview conflict-safe rewind for this session"
                >
                  <RotateCcw className="size-3" />
                  <span>Rewind Check</span>
                </button>
                {rewindPreview && rewindPreview.conflicts === 0 && (
                  <button
                    type="button"
                    onClick={() => void handleConfirmRewind()}
                    disabled={rewinding}
                    className="inline-flex items-center gap-1 rounded bg-task-active/15 px-1.5 py-0.5 text-[10px] font-semibold text-task-active hover:bg-task-active/25 cursor-pointer"
                  >
                    Apply Rewind ({rewindPreview.touched})
                  </button>
                )}
              </>
            )}
            <button
              type="button"
              onClick={() => setSubthreadOpen((v) => !v)}
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium text-workbench-accent hover:bg-workbench-accent/10 cursor-pointer"
              title="Interrogate this artifact version in an isolated subthread"
            >
              <MessageSquarePlus className="size-3" />
              <span>Verify Subthread</span>
            </button>
            <Globe className="size-3" />
          </div>
        </div>
        {subthreadOpen && (
          <div className="border-b border-border-subtle bg-surface-2/60 p-2.5 space-y-2">
            <textarea
              value={subthreadPrompt}
              onChange={(e) => setSubthreadPrompt(e.target.value)}
              rows={2}
              placeholder={`Ask why v${artifact.version} was produced or request an isolated check...`}
              className="w-full rounded border border-border-subtle bg-surface-1 px-2 py-1.5 text-[11.5px] text-fg-editor focus:outline-none"
            />
            <div className="flex justify-end gap-1.5">
              <button
                type="button"
                onClick={() => setSubthreadOpen(false)}
                className="rounded px-2 py-1 text-[11px] text-fg-muted hover:bg-surface-2 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSendSubthread}
                className="rounded bg-workbench-accent px-2.5 py-1 text-[11px] font-medium text-white cursor-pointer"
              >
                Ask Subthread
              </button>
            </div>
          </div>
        )}
        <div className="divide-y divide-border-subtle/50">
          {(versions.length > 0 ? versions : [artifact]).map((v, idx, arr) => {
            const current = v.version === artifact.version;
            const branchGlyph = idx === arr.length - 1 ? '└─' : '├─';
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
                  <span className="font-mono text-[10px] text-fg-subtle">{branchGlyph}</span>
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
