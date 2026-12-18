import React from 'react';
import { Bot, Pin, Sparkles } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { daemonClient } from '@/api/daemon_client';
import { buildBossRoomRoute } from '@/architecture/bossNavigation';
import type { OrcaTabId } from '@/components/workbenches/OrcaTabbedContainer';
import { JobActionButton } from './JobActionButton';
import { Tooltip } from './Tooltip';

export interface ArtifactSteerAction {
  id: string;
  label: string;
  prompt: string;
  icon?: React.ElementType;
  disabled?: boolean;
  tooltip?: string;
}

export interface ArtifactJobSpec {
  jobId: string;
  label: string;
  icon?: React.ElementType;
  getInputs: () => Record<string, unknown> | null;
  navigateOnSuccess?: OrcaTabId;
  readyTooltip?: string;
  notReadyTooltip?: string;
  lens?: 'coding' | 'research' | 'assistant' | 'quant';
}

export interface ArtifactAgentBarProps {
  title?: string;
  sessionId?: string;
  workspaceId?: string;
  sourceTabId?: OrcaTabId;
  steerActions?: ArtifactSteerAction[];
  jobActions?: ArtifactJobSpec[];
  onAskAgent?: (draft: string, sessionId?: string) => void;
  onNavigate?: (targetTab: OrcaTabId) => void;
  onShowToast?: (msg: string) => void;
  delegatePersonaId?: string;
  delegatePrompt?: string;
  pinSummary?: { kind?: string; title: string; content: string };
  extraActions?: React.ReactNode;
  className?: string;
}

/**
 * Unified Graphite JetBlack contextual steering & governed job bar attached
 * directly to populated workbench artifacts (Human points at artifact -> Agent deepens).
 */
export const ArtifactAgentBar: React.FC<ArtifactAgentBarProps> = ({
  title = 'Co-create with Agent',
  sessionId,
  workspaceId,
  sourceTabId,
  steerActions = [],
  jobActions = [],
  onAskAgent,
  onNavigate,
  onShowToast,
  delegatePersonaId = 'boss',
  delegatePrompt,
  pinSummary,
  extraActions,
  className = '',
}) => {
  const navigate = useNavigate();
  const visibleSteers = onAskAgent ? steerActions : [];
  if (visibleSteers.length === 0 && jobActions.length === 0 && !delegatePrompt && !pinSummary) return null;

  return (
    <div
      className={`flex flex-wrap items-center gap-1.5 rounded-lg border border-border-subtle bg-surface-1/80 px-2.5 py-1.5 text-xs ${className}`}
    >
      <span className="inline-flex items-center gap-1 text-[10px] font-mono uppercase tracking-wider text-fg-subtle mr-1">
        <Sparkles className="h-3 w-3 text-workbench-accent shrink-0" />
        {title}
      </span>

      {jobActions.map((job) => (
        <JobActionButton
          key={job.jobId}
          jobId={job.jobId}
          label={job.label}
          icon={job.icon}
          getInputs={job.getInputs}
          sessionId={sessionId}
          workspaceId={workspaceId}
          sourceTabId={sourceTabId}
          navigateOnSuccess={job.navigateOnSuccess}
          onNavigate={onNavigate}
          readyTooltip={job.readyTooltip}
          notReadyTooltip={job.notReadyTooltip}
          onShowToast={onShowToast}
          lens={job.lens}
          variant="toolbar"
          size="sm"
        />
      ))}

      {visibleSteers.map((action, idx) => {
        const Icon = action.icon || Sparkles;
        const btn = (
          <button
            key={action.id}
            type="button"
            disabled={action.disabled}
            onClick={(e) => {
              e.stopPropagation();
              if (!action.disabled) onAskAgent?.(action.prompt, sessionId);
            }}
            className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs font-medium transition disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${
              idx === 0
                ? 'border-workbench-accent/40 bg-workbench-accent/12 text-workbench-accent hover:bg-workbench-accent/20'
                : 'border-border-subtle bg-surface-2/80 text-fg-editor hover:border-workbench-accent/40 hover:text-workbench-accent'
            }`}
          >
            <Icon className="h-3.5 w-3.5 text-workbench-accent shrink-0" />
            <span>{action.label}</span>
          </button>
        );
        return action.tooltip ? (
          <Tooltip key={action.id} content={action.tooltip}>
            {btn}
          </Tooltip>
        ) : (
          btn
        );
      })}

      {(delegatePrompt || visibleSteers[0]?.prompt) && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            navigate(
              buildBossRoomRoute({
                personaId: delegatePersonaId,
                workspaceId,
                prompt: delegatePrompt || visibleSteers[0]?.prompt,
              }),
            );
          }}
          className="inline-flex items-center gap-1 rounded-md border border-transparent px-2 py-1 text-xs font-medium text-fg-muted hover:border-border-subtle hover:bg-surface-2 hover:text-fg-editor cursor-pointer"
        >
          <Bot className="h-3.5 w-3.5 text-workbench-accent shrink-0" />
          <span>@{delegatePersonaId}</span>
        </button>
      )}

      {pinSummary && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            void daemonClient.shared
              .publishBlackboardArtifact({
                kind: pinSummary.kind || 'PlanSpec',
                title: pinSummary.title,
                summary: pinSummary.content.slice(0, 180),
                content: pinSummary.content,
                workspace_id: workspaceId,
              })
              .then(() => onShowToast?.(`Pinned "${pinSummary.title}" to Blackboard.`))
              .catch((err: unknown) => onShowToast?.(err instanceof Error ? err.message : String(err)));
          }}
          className="inline-flex items-center gap-1 rounded-md border border-transparent px-2 py-1 text-xs font-medium text-fg-muted hover:border-border-subtle hover:bg-surface-2 hover:text-fg-editor cursor-pointer"
        >
          <Pin className="h-3.5 w-3.5 shrink-0" />
          <span>Pin</span>
        </button>
      )}
      {extraActions}
    </div>
  );
};

export default ArtifactAgentBar;
