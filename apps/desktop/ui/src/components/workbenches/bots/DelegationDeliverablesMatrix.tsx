import React from 'react';
import { ArrowUpRight, Bot } from 'lucide-react';
import { studioHandoffRouter } from '@/architecture/studioHandoff';
import { useOptionalStage } from '@/components/stage/StageContext';
import type { OrcaTabId } from '@/components/workbenches/OrcaTabbedContainer';
import type { BotDelegationItem } from './BotDelegationRow';

export interface DelegationDeliverableRow {
  id: string;
  personaId: string;
  workbenchId: string;
  kind: string;
  title: string;
  routeTab: OrcaTabId;
  resourceId?: string;
  metricSummary?: string;
}

export interface DelegationDeliverablesMatrixProps {
  items: BotDelegationItem[];
  deliverables?: DelegationDeliverableRow[];
  onOpenTab?: (type: OrcaTabId, url?: string, title?: string) => void;
  onJumpToBot?: (personaId: string) => void;
}

export function normalizeDeliverableRows(rawList: unknown): DelegationDeliverableRow[] {
  if (!Array.isArray(rawList)) return [];
  const out: DelegationDeliverableRow[] = [];
  rawList.forEach((raw, idx) => {
    if (!raw || typeof raw !== 'object') return;
    const obj = raw as Record<string, any>;
    const wb = String(obj.workbench_id || obj.workbenchId || 'copilot');
    const tab = String(obj.route_tab || obj.routeTab || 'conversation') as OrcaTabId;
    const title = String(obj.title || obj.kind || 'Deliverable');
    out.push({
      id: String(obj.id || `deliv-${idx}`),
      personaId: String(obj.persona_id || obj.personaId || 'bot'),
      workbenchId: wb,
      kind: String(obj.kind || 'output'),
      title,
      routeTab: tab,
      resourceId: typeof obj.resource_id === 'string' ? obj.resource_id : typeof obj.resourceId === 'string' ? obj.resourceId : undefined,
      metricSummary: typeof obj.metric_summary === 'string' ? obj.metric_summary : undefined,
    });
  });
  return out;
}

function buildTabUrl(tab: OrcaTabId, resourceId?: string): string | undefined {
  if (!resourceId) return undefined;
  if (tab === 'tearsheet' || tab === 'alpha' || tab === 'risk_audit' || tab === 'execution') {
    return `custos://resource/${tab}?strategy=${encodeURIComponent(resourceId)}`;
  }
  if (tab === 'findings') return `custos://resource/findings?claim=${encodeURIComponent(resourceId)}`;
  if (tab === 'literature') return `custos://resource/literature?source=${encodeURIComponent(resourceId)}`;
  if (tab === 'artifacts') return `custos://resource/artifacts?artifact=${encodeURIComponent(resourceId)}`;
  if (tab === 'files') return `custos://file?path=${encodeURIComponent(resourceId)}`;
  return `custos://resource/${tab}`;
}

export const DelegationDeliverablesMatrix: React.FC<DelegationDeliverablesMatrixProps> = ({
  items,
  deliverables = [],
  onOpenTab,
  onJumpToBot,
}) => {
  const stage = useOptionalStage();
  const rows: DelegationDeliverableRow[] = [...deliverables];
  if (rows.length === 0) {
    items.forEach((it) => {
      it.deliverables?.forEach((d, idx) => {
        rows.push({
          id: `${it.id}-d-${idx}`,
          personaId: it.personaId,
          workbenchId: d.workbenchId,
          kind: d.kind,
          title: d.title,
          routeTab: d.routeTab as OrcaTabId,
          resourceId: d.resourceId,
          metricSummary: it.executionProof?.domainMetrics
            ? `${it.executionProof.domainMetrics} checks`
            : undefined,
        });
      });
    });
  }

  if (rows.length === 0) return null;

  const openDeliverable = (row: DelegationDeliverableRow) => {
    if (
      stage &&
      row.resourceId &&
      (row.routeTab === 'artifacts' || row.routeTab === 'stage' || row.kind === 'publish_artifact' || row.kind === 'artifact')
    ) {
      void stage.open({
        source: 'version',
        id: row.resourceId,
        title: row.title,
        workbenchId: row.workbenchId,
      });
      return;
    }
    const url = buildTabUrl(row.routeTab, row.resourceId);
    if (onOpenTab) {
      onOpenTab(row.routeTab, url, row.title);
      return;
    }
    const workbench =
      row.workbenchId === 'coding'
        ? 'engineering'
        : row.workbenchId === 'assistant'
          ? 'copilot'
          : (row.workbenchId as any);
    studioHandoffRouter.dispatch({
      workbench,
      tab: row.routeTab,
      url,
      title: row.title,
      resourceId: row.resourceId,
      placement: 'split',
    });
  };

  return (
    <div className="rounded-lg border border-border-subtle bg-surface-1/70 overflow-hidden text-[11px]">
      <div className="flex items-center justify-between border-b border-border-subtle/70 bg-surface-2/40 px-3 py-1.5">
        <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-fg-muted">
          Domain Deliverables ({rows.length})
        </span>
      </div>
      <div className="divide-y divide-border-subtle/50">
        {rows.map((row) => (
          <div key={row.id} className="flex items-center justify-between gap-2 px-3 py-1.5 hover:bg-surface-2/40">
            <div className="flex items-center gap-2 min-w-0">
              <span className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[9.5px] uppercase text-fg-muted shrink-0">
                {row.workbenchId}
              </span>
              {row.personaId !== 'bot' && (
                <button
                  type="button"
                  onClick={() => onJumpToBot?.(row.personaId)}
                  className="inline-flex items-center gap-0.5 font-mono text-[10px] text-workbench-accent hover:underline cursor-pointer shrink-0"
                >
                  <Bot className="size-3" />@{row.personaId}
                </button>
              )}
              <span className="truncate font-medium text-fg-editor">{row.title}</span>
              {row.metricSummary && (
                <span className="font-mono text-[10px] text-task-active shrink-0">{row.metricSummary}</span>
              )}
            </div>
            <button
              type="button"
              onClick={() => openDeliverable(row)}
              className="inline-flex items-center gap-1 rounded border border-workbench-accent/40 bg-workbench-accent/10 px-2 py-0.5 text-[10px] font-medium text-workbench-accent hover:bg-workbench-accent/20 cursor-pointer shrink-0"
            >
              <span>Inspect</span>
              <ArrowUpRight className="size-3" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
};
