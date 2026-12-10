import React from 'react';
import { CalendarClock, FileText, Mail, NotebookPen } from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import type { StageArtifact, StageContribution } from '@/types/stage';

const AssistantDraftPreview: React.FC<{ artifact: StageArtifact }> = ({ artifact }) => {
  const s = artifact.structured || {};
  const recipient = typeof s.recipient === 'string' ? s.recipient : '';
  const subject = typeof s.subject === 'string' ? s.subject : artifact.title;
  const channel = typeof s.kind === 'string' ? s.kind : 'Draft';
  return (
    <div className="space-y-3 p-4 text-[12.5px]">
      <div className="rounded-lg border border-border-subtle bg-surface-1 px-3 py-2.5 space-y-1">
        <div className="flex items-center justify-between gap-2">
          <span className="font-semibold text-fg-editor truncate">{subject}</span>
          <span className="rounded bg-workbench-accent/15 px-1.5 py-0.5 font-mono text-[10px] uppercase text-workbench-accent shrink-0">
            {channel}
          </span>
        </div>
        {recipient && (
          <div className="text-[11px] text-fg-muted">
            <span className="font-medium text-fg-subtle">To:</span> {recipient}
          </div>
        )}
      </div>
      <div className="whitespace-pre-wrap rounded-lg border border-border-subtle/70 bg-surface-0 px-3.5 py-3 leading-relaxed text-fg-editor">
        {artifact.content}
      </div>
    </div>
  );
};

export const assistantStageContribution: StageContribution = {
  workbenchId: 'assistant',
  authorGuidance:
    'Emit structured drafts (assistant.draft), daily briefs (assistant.brief), or schedule proposals (assistant.schedule).',
  domains: [
    {
      domain: 'assistant.draft',
      label: 'Communication Draft',
      icon: Mail,
      badge: (art) => String(art.structured?.kind || 'Draft'),
      render: (art) => <AssistantDraftPreview artifact={art} />,
    },
    {
      domain: 'assistant.brief',
      label: 'Executive Brief',
      icon: FileText,
      badge: () => 'Brief',
    },
    {
      domain: 'assistant.schedule',
      label: 'Automation Schedule',
      icon: CalendarClock,
      badge: (art) => String(art.structured?.cron || 'Schedule'),
    },
  ],
  actions: [
    {
      id: 'save_draft',
      label: 'Save to Drafts',
      appliesTo: ['assistant.draft', 'assistant.brief', 'markdown'],
      risk: 'safe',
      summary: (art) => `Save "${art.title}" into Copilot Drafts`,
      run: async (art, host) => {
        await daemonClient.saveDraft({
          id: `stage-${art.artifactId}`,
          title: art.title,
          kind: String(art.structured?.kind || 'email'),
          content: art.content,
          session_id: art.sessionId,
          task_id: art.taskId,
        });
        host.toast('Saved to Copilot Drafts');
      },
    },
    {
      id: 'queue_outbox_draft',
      label: 'Stage to Outbox',
      appliesTo: ['assistant.draft'],
      risk: 'confirm',
      summary: (art) =>
        `Queue "${art.title}" as a pending Outbox item for explicit Inbox approval (does not send immediately)`,
      run: async (art, host) => {
        await daemonClient.assistant.createOutbox({
          action_type: String(art.structured?.action_type || 'draft_email'),
          task_id: art.taskId,
          recipient: typeof art.structured?.recipient === 'string' ? art.structured.recipient : undefined,
          payload: {
            title: art.title,
            content: art.content,
            artifact_id: art.artifactId,
          },
        });
        host.toast('Queued in Outbox awaiting your approval');
      },
    },
    {
      id: 'save_note_vault',
      label: 'Save Note',
      appliesTo: ['*'],
      risk: 'safe',
      summary: (art) => `Save "${art.title}" to Notes Vault`,
      run: async (art, host) => {
        await daemonClient.saveNote({
          title: art.title,
          content: art.content,
          session_id: art.sessionId,
          task_id: art.taskId,
        });
        host.toast('Saved to Notes Vault');
      },
    },
  ],
  primaryAction: (art) => (art.domain === 'assistant.draft' ? 'save_draft' : 'save_note_vault'),
};

export { NotebookPen };
