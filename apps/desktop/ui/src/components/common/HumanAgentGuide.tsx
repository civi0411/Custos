import React, { useCallback, useEffect, useRef } from 'react';
import { Bot, Sparkles, UserCheck } from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import { useAppEvent } from '@/lib/appEvents';

/**
 * Automatically refreshes a workbench pane when an Agent run finishes,
 * emits a tool/artifact/outbox update, or mutates workspace state.
 */
export function useAgentSurfaceSync(onRefresh: () => void, enabled: boolean = true) {
  const refreshRef = useRef(onRefresh);
  refreshRef.current = onRefresh;
  const timerRef = useRef<number | null>(null);

  const schedule = useCallback(() => {
    if (!enabled) return;
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      if (!document.hidden) refreshRef.current();
    }, 380);
  }, [enabled]);

  useAppEvent('custos:workspace-mutated', schedule);
  useAppEvent('custos:agent-surface-sync', schedule);

  useEffect(() => {
    if (!enabled) return;
    const unsub = daemonClient.subscribeGlobalEvents((ev) => {
      const t = String(ev?.type || '').toLowerCase();
      if (
        t.includes('completed') ||
        t.includes('updated') ||
        t.includes('saved') ||
        t.includes('created') ||
        t.includes('dispatched') ||
        t.includes('artifact') ||
        t.includes('outbox') ||
        t.includes('run')
      ) {
        schedule();
      }
    });

    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      unsub();
    };
  }, [enabled, schedule]);
}

export interface HumanAgentGuideProps {
  stage?: string;
  title: string;
  summary: string;
  humanRole: string;
  agentRole: string;
  primaryAction?: React.ReactNode;
  askAgentPrompt?: string;
  askAgentLabel?: string;
  onAskAgent?: (draft: string) => void;
  busy?: boolean;
}

/**
 * Standardized SADE empty/onboarding surface explaining:
 * 1) What this pane does in the workflow,
 * 2) How the Human interacts with it, and
 * 3) How the Agent writes/displays data into it live.
 */
export const HumanAgentGuide: React.FC<HumanAgentGuideProps> = ({
  stage,
  title,
  summary,
  humanRole,
  agentRole,
  primaryAction,
  askAgentPrompt,
  askAgentLabel = 'Ask Agent',
  onAskAgent,
  busy = false,
}) => {
  return (
    <div className="flex h-full min-h-[200px] w-full overflow-y-auto p-4">
      <div className="m-auto w-full max-w-lg rounded-2xl border border-border-subtle bg-surface-1/70 p-5 shadow-xs space-y-4">
        <div className="space-y-1 text-left">
          {stage && (
            <span className="inline-block rounded-full border border-border-subtle bg-surface-2 px-2 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wider text-workbench-accent">
              {stage}
            </span>
          )}
          <h3 className="text-[15px] font-semibold text-fg-editor">
            {busy ? `${title}…` : title}
          </h3>
          <p className="text-xs leading-relaxed text-fg-muted">{summary}</p>
        </div>

        {(primaryAction || (onAskAgent && askAgentPrompt)) && (
          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            {primaryAction}
            {onAskAgent && askAgentPrompt && (
              <button
                type="button"
                onClick={() => onAskAgent(askAgentPrompt)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-border-default bg-surface-2 px-3 py-1.5 text-xs font-medium text-fg-editor hover:bg-surface-3 transition cursor-pointer"
              >
                <Sparkles className="size-3.5 text-workbench-accent shrink-0" />
                <span>{askAgentLabel}</span>
              </button>
            )}
          </div>
        )}

        <details className="text-left text-[11px] text-fg-muted">
          <summary className="cursor-pointer select-none font-medium text-fg-subtle hover:text-fg-editor">
            Workflow roles
          </summary>
          <div className="mt-2 grid grid-cols-[repeat(auto-fit,minmax(185px,1fr))] gap-2 text-[11.5px]">
            <div className="rounded-xl border border-border-subtle/80 bg-canvas/70 p-2.5 space-y-1">
              <div className="flex items-center gap-1.5 font-semibold text-fg-editor">
                <UserCheck className="size-3.5 shrink-0 text-task-active" />
                <span>You (Human)</span>
              </div>
              <p className="text-[11px] leading-relaxed text-fg-muted">{humanRole}</p>
            </div>

            <div className="rounded-xl border border-border-subtle/80 bg-canvas/70 p-2.5 space-y-1">
              <div className="flex items-center gap-1.5 font-semibold text-fg-editor">
                <Bot className="size-3.5 shrink-0 text-workbench-accent" />
                <span>Agent (Live Sync)</span>
              </div>
              <p className="text-[11px] leading-relaxed text-fg-muted">{agentRole}</p>
            </div>
          </div>
        </details>
      </div>
    </div>
  );
};
