import React, { useState } from 'react';
import { Check, Copy, FileText, Send } from 'lucide-react';
import type { ChatMessage, Session } from '@/types';
import type { ActiveWorkbench } from '@/types/workbench';
import type { OrcaTabId } from '@/components/workbenches/OrcaTabbedContainer';
import { daemonClient } from '@/api/daemon_client';
import type { AgentActivity } from './AgentActionCard';
import { AgentThinkingPulse } from './AgentIntelligenceTrace';
import { IntelligenceTurnView } from './intelligence/IntelligenceTurnView';
import type { IntelligenceItem, UiSurfaceEnvelope } from '@/architecture/chatIntelligenceRegistry';
import { ConversationMarkdown } from './ConversationMarkdown';
import { MessageTimingPill } from './MessageTimingPill';
import { ArtifactChipCard, type ArtifactRecord } from './artifacts';
import { WorkbenchOwlIcon } from '@/components/workbenches/WorkbenchMascotIcon';
import { contextMenuService } from '@/components/common/context-menu/ContextMenuService';

interface ConversationMessageRowProps {
  msg: ChatMessage;
  index: number;
  session: Partial<Session>;
  mode: ActiveWorkbench;
  text: string;
  runStatus?: string;
  activities?: AgentActivity[];
  uiSurfaces?: UiSurfaceEnvelope[];
  artifacts?: ArtifactRecord[];
  activeArtifactKey?: string | null;
  onOpenArtifact?: (artifact: ArtifactRecord) => void;
  liveError?: string;
  activeLiveRunId?: string;
  onOpenTab?: (id: OrcaTabId, url?: string, title?: string) => void;
  onShowToast?: (msg: string) => void;
  onForwardAnswer: (answer: string) => void;
}

export const ConversationMessageRow: React.FC<ConversationMessageRowProps> = React.memo(({
  msg,
  index,
  session,
  mode,
  text,
  runStatus,
  activities,
  uiSurfaces,
  artifacts,
  activeArtifactKey,
  onOpenArtifact,
  liveError,
  activeLiveRunId,
  onOpenTab,
  onShowToast,
  onForwardAnswer,
}) => {
  const [copied, setCopied] = useState(false);
  const isUser = msg.role === 'user';
  const isStreaming = Boolean(
    msg.runId && !['completed', 'failed', 'cancelled', 'interrupted'].includes(runStatus || ''),
  );

  const handleApprove = (item: IntelligenceItem, actionId: string) => {
    const reqId = (item.payload as any)?.request_id;
    const isHook = Boolean(reqId) || actionId.startsWith('hookperm');
    const resolvedId = String(reqId || actionId);
    const reqPromise = isHook
      ? daemonClient.resolveHookPermission(resolvedId, true)
      : daemonClient.approveOutbox(resolvedId).then(() => daemonClient.dispatchOutbox(resolvedId));
    return reqPromise
      .then(() => {
        onShowToast?.('Action approved');
        window.dispatchEvent(new CustomEvent('custos:workspace-mutated'));
      })
      .catch((err) => {
        onShowToast?.(String(err));
        throw err;
      });
  };

  const handleReject = (item: IntelligenceItem, actionId: string) => {
    const reqId = (item.payload as any)?.request_id;
    const isHook = Boolean(reqId) || actionId.startsWith('hookperm');
    const resolvedId = String(reqId || actionId);
    const reqPromise = isHook
      ? daemonClient.resolveHookPermission(resolvedId, false, 'Rejected by owner')
      : daemonClient.rejectOutbox(resolvedId);
    return reqPromise
      .then(() => {
        onShowToast?.('Action rejected');
        window.dispatchEvent(new CustomEvent('custos:workspace-mutated'));
      })
      .catch((err: unknown) => {
        onShowToast?.(String(err));
        throw err;
      });
  };

  const openMessageMenu = (x: number, y: number, targetEl: HTMLElement) => {
    contextMenuService.open(x, y, [
      {
        id: 'copy-message',
        label: 'Copy Message',
        isEnabled: () => Boolean(text),
        execute: async () => {
          if (navigator.clipboard?.writeText && text) {
            await navigator.clipboard.writeText(text);
            onShowToast?.('Copied message');
          }
        },
      },
    ], msg, targetEl);
  };

  if (isUser) {
    return (
      <div
        aria-label="User message"
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          openMessageMenu(e.clientX, e.clientY, e.currentTarget);
        }}
        className="conversation-user-message space-y-2"
      >
        <div className="conversation-markdown text-[14px] leading-[1.6] text-fg-editor space-y-2.5 min-w-0 break-words [overflow-wrap:anywhere]">
          {text && <ConversationMarkdown text={text} isStreaming={false} />}
        </div>
      </div>
    );
  }

  return (
    <div
      aria-label="Agent message"
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        openMessageMenu(e.clientX, e.clientY, e.currentTarget);
      }}
      className="group flex items-start gap-3 min-w-0"
    >
      <div className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-lg border border-border-subtle bg-surface-1">
        <WorkbenchOwlIcon workbench={mode} className="size-4" />
      </div>
      <div className="flex-1 min-w-0 space-y-2">
        <div className="flex items-center gap-2 text-[11px]">
          <span className="font-semibold text-fg-editor">{msg.author || 'Custos'}</span>
          <MessageTimingPill duration={msg.duration} badge={msg.badge} />
        </div>

        {((activities && activities.length > 0) || (uiSurfaces && uiSurfaces.length > 0)) && (
          <IntelligenceTurnView
            activities={activities}
            uiSurfaces={uiSurfaces}
            runId={msg.runId || String(index)}
            runStatus={runStatus}
            callbacks={{
              mode,
              onOpenTab,
              onApproveAction: handleApprove,
              onRejectAction: handleReject,
              onHandoffToCoding: (claimId, statement) =>
                daemonClient.handoffClaimToCoding(claimId, statement)
                  .then(() => onShowToast?.('Scientific claim handed off to Coding'))
                  .catch((err) => onShowToast?.(String(err))),
              onSendAnswer: (answer) => {
                if (activeLiveRunId && session.nativeHarnessId) {
                  daemonClient.steerHarness(session.nativeHarnessId, activeLiveRunId, answer)
                    .then(() => onShowToast?.('Answer forwarded to Agent'))
                    .catch((err) => onShowToast?.(`Failed to forward answer to Agent: ${err?.message || err}`));
                } else {
                  onForwardAnswer(answer);
                }
              },
            }}
          />
        )}

        <div className="conversation-markdown text-[14.5px] leading-[1.72] text-fg-editor space-y-3 min-w-0 break-words [overflow-wrap:anywhere]">
          {text && <ConversationMarkdown text={text} isStreaming={isStreaming} />}
          {!text && isStreaming && <AgentThinkingPulse runStatus={runStatus} />}
          {onOpenArtifact && artifacts && artifacts.length > 0 && (
            <div className="space-y-1.5 pt-1">
              {artifacts.map((art) => (
                <ArtifactChipCard
                  key={art.key}
                  artifact={art}
                  active={activeArtifactKey === art.key}
                  onOpen={onOpenArtifact}
                />
              ))}
            </div>
          )}
          {liveError && (
            <p role="alert" className="rounded-lg border border-task-blocked/30 bg-task-blocked/10 px-3 py-2 text-xs text-task-blocked">
              {liveError}
            </p>
          )}
        </div>

        {text && (
          <div className="flex items-center gap-0.5 pt-0.5 text-fg-subtle opacity-45 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(text);
                setCopied(true);
                window.setTimeout(() => setCopied(false), 1500);
              }}
              className="inline-flex size-7 items-center justify-center rounded-md hover:bg-surface-2 hover:text-fg-editor transition cursor-pointer"
              title="Copy response"
              aria-label="Copy response"
            >
              {copied ? <Check className="size-3.5 text-task-active" /> : <Copy className="size-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => {
                void daemonClient.saveNote({
                  title: text.split('\n')[0].replace(/^#+\s*/, '').slice(0, 60) || 'Copilot Note',
                  content: text,
                  session_id: session.sessionId || session.id,
                }).then(() => {
                  onShowToast?.('Saved response to Notes');
                  onOpenTab?.('notes', 'custos://resource/notes', 'Notes');
                }).catch((err) => onShowToast?.(String(err)));
              }}
              className="inline-flex size-7 items-center justify-center rounded-md hover:bg-surface-2 hover:text-fg-editor transition cursor-pointer"
              title="Save response to Notes"
              aria-label="Save response to Notes"
            >
              <FileText className="size-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                void daemonClient.saveDraft({
                  title: text.split('\n')[0].replace(/^#+\s*/, '').slice(0, 60) || 'Copilot Draft',
                  kind: 'document',
                  content: text,
                  session_id: session.sessionId || session.id,
                }).then(() => {
                  onShowToast?.('Saved response to Drafts');
                  onOpenTab?.('drafts', 'custos://resource/drafts', 'Drafts');
                }).catch((err) => onShowToast?.(String(err)));
              }}
              className="inline-flex size-7 items-center justify-center rounded-md hover:bg-surface-2 hover:text-fg-editor transition cursor-pointer"
              title="Save response to Drafts"
              aria-label="Save response to Drafts"
            >
              <Send className="size-3.5" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
});
