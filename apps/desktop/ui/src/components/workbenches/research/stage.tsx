import React from 'react';
import { BarChart3, FlaskConical, ShieldCheck, Table2 } from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import type { StageArtifact, StageContribution } from '@/types/stage';

const ResearchClaimPreview: React.FC<{ artifact: StageArtifact }> = ({ artifact }) => {
  const s = artifact.structured || {};
  const level = String(s.level || 'L1_EXTRACTED');
  const statement = typeof s.statement === 'string' && s.statement.trim() ? s.statement : artifact.digest || artifact.title;
  const links: unknown[] = Array.isArray(s.evidence_links) ? s.evidence_links : [];
  return (
    <div className="space-y-3 p-4 text-[12.5px]">
      <div className="rounded-lg border border-border-subtle bg-surface-1 px-3 py-2.5 space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono text-[10px] uppercase tracking-wider text-fg-muted">Research Claim</span>
          <span className="rounded bg-workbench-accent/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-workbench-accent">
            {level}
          </span>
        </div>
        <div className="font-medium leading-relaxed text-fg-editor">{statement}</div>
        {links.length > 0 && (
          <div className="text-[11px] text-fg-muted">{links.length} linked evidence passage(s)</div>
        )}
      </div>
      {artifact.content.trim() && (
        <div className="whitespace-pre-wrap rounded-lg border border-border-subtle/70 bg-surface-0 px-3.5 py-3 leading-relaxed text-fg-editor">
          {artifact.content}
        </div>
      )}
    </div>
  );
};

export const researchStageContribution: StageContribution = {
  workbenchId: 'research',
  authorGuidance:
    'Emit research.evidence_table (CSV/matrix), research.chart (metrics plot), research.synthesis (handoff memo), or research.claim.',
  domains: [
    {
      domain: 'research.evidence_table',
      label: 'Evidence Table',
      icon: Table2,
      badge: () => 'Evidence',
    },
    {
      domain: 'research.chart',
      label: 'Experiment Plot',
      icon: BarChart3,
      badge: () => 'Chart',
    },
    {
      domain: 'research.synthesis',
      label: 'Synthesis & Spec',
      icon: FlaskConical,
      badge: () => 'Synthesis',
    },
    {
      domain: 'research.claim',
      label: 'Verified Claim',
      icon: ShieldCheck,
      badge: (art) => String(art.structured?.level || 'Claim'),
      render: (art) => <ResearchClaimPreview artifact={art} />,
    },
  ],
  actions: [
    {
      id: 'promote_claim',
      label: 'Promote to Claim',
      appliesTo: ['research.evidence_table', 'research.claim', 'research.chart', 'csv', 'markdown'],
      risk: 'confirm',
      summary: (art) => `Record "${art.title}" in the Research Claims Ledger`,
      run: async (art, host) => {
        await daemonClient.saveResearchClaim({
          id: `claim-${art.artifactId}`,
          statement: art.digest || `${art.title}: ${art.content.slice(0, 240)}`,
          level: 'L1_EXTRACTED' as any,
          createdAt: Math.floor(Date.now() / 1000),
          evidenceLinks: [
            {
              id: `ev-${art.artifactId}`,
              sourceId: art.sourceUrr || art.artifactId,
              relation: 'SUPPORTS' as any,
              excerpt: art.content.slice(0, 200),
            },
          ],
          taskId: art.taskId,
          workspaceId: art.workspaceId,
        } as any);
        host.toast('Promoted to Research Claims');
      },
    },
    {
      id: 'handoff_to_coding',
      label: 'Handoff to Coding',
      appliesTo: ['research.synthesis', 'research.claim', 'markdown'],
      risk: 'confirm',
      summary: (art) => `Create an Engineering implementation task from "${art.title}"`,
      run: async (art, host) => {
        await daemonClient.handoffClaimToCoding(art.artifactId, art.digest || art.title);
        host.toast('Handed off synthesis to Coding Workbench');
      },
    },
    {
      id: 'save_research_note',
      label: 'Save to Study Notes',
      appliesTo: ['*'],
      risk: 'safe',
      summary: (art) => `Archive "${art.title}" in Study Notes`,
      run: async (art, host) => {
        await daemonClient.saveNote({
          title: art.title,
          content: art.content,
          session_id: art.sessionId,
          task_id: art.taskId,
          tags: ['research', 'stage'],
        });
        host.toast('Saved to Study Notes');
      },
    },
  ],
  primaryAction: (art) => (art.domain === 'research.synthesis' ? 'handoff_to_coding' : 'promote_claim'),
};
