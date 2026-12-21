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
    <div className="flex h-full min-h-[200px] w-full overflow-y-auto px-6 py-8">
      <div className="m-auto flex w-full max-w-md flex-col items-center text-center gap-3">
        <div className="space-y-1">
          <h3 className="text-[14px] font-medium text-fg-editor">
            {busy ? `${title}…` : title}
          </h3>
          <p className="text-xs leading-relaxed text-fg-muted">{summary}</p>
        </div>

        {(primaryAction || (onAskAgent && askAgentPrompt)) && (
          <div className="flex flex-wrap items-center justify-center gap-2 pt-0.5">
            {primaryAction}
            {onAskAgent && askAgentPrompt && (
              <button
                type="button"
                onClick={() => onAskAgent(askAgentPrompt)}
                className="inline-flex items-center gap-1.5 rounded-md border border-border-default bg-surface-2 px-3 py-1.5 text-xs font-medium text-fg-editor hover:bg-surface-3 transition cursor-pointer"
              >
                <Sparkles className="size-3.5 text-workbench-accent shrink-0" />
                <span>{askAgentLabel}</span>
              </button>
            )}
          </div>
        )}

        <details className="w-full pt-1 text-center text-[11px] text-fg-muted">
          <summary className="cursor-pointer select-none font-medium text-fg-subtle hover:text-fg-editor">
            How it works
          </summary>
          <div className="mt-2 grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-3 border-t border-border-subtle/50 pt-2.5 text-left text-[11px]">
            <div className="space-y-0.5">
              <div className="flex items-center gap-1.5 font-medium text-fg-editor">
                <UserCheck className="size-3 shrink-0 text-task-active" />
                <span>You (Human)</span>
              </div>
              <p className="leading-relaxed text-fg-muted">{humanRole}</p>
            </div>

            <div className="space-y-0.5">
              <div className="flex items-center gap-1.5 font-medium text-fg-editor">
                <Bot className="size-3 shrink-0 text-workbench-accent" />
                <span>Agent (Live Sync)</span>
              </div>
              <p className="leading-relaxed text-fg-muted">{agentRole}</p>
            </div>
          </div>
        </details>
      </div>
    </div>
  );
};
