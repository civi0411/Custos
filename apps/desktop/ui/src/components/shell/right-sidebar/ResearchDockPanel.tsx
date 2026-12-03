import React from 'react';
import { ArrowRight, BookOpen, ListChecks } from 'lucide-react';
import { contextMenuService } from '@/components/common/context-menu/ContextMenuService';
import type { Task } from '@/types/domain';
import type { DockOpenTabFn } from '../RightSidebarDockPanels';
import { DockCard as Card, DockHeaderBar, copyValue, openMenuFromKeyboard } from './DockPrimitives';

interface ResearchDockPanelProps {
  tabId: 'library' | 'claims';
  activeTask?: Task | null;
  onOpenTab?: DockOpenTabFn;
  loading: boolean;
  hasCurrentData?: boolean;
  refresh: () => Promise<void>;
  sources: Array<{ id: string; title: string; sourceType: string }>;
  claims: Array<{ id: string; statement: string; level: string }>;
  onHandoffClaim: (id: string, statement: string) => void;
}

export const ResearchDockPanel: React.FC<ResearchDockPanelProps> = (props) => {
  const { tabId, activeTask, onOpenTab, loading, hasCurrentData = true, refresh, sources, claims, onHandoffClaim } = props;
  const isWaitingForScope = loading && !hasCurrentData;
  const HeaderBar = ({ title, subtitle }: { title: string; subtitle?: string }) => (
    <DockHeaderBar title={title} subtitle={subtitle} loading={loading} onRefresh={() => { void refresh(); }} />
  );
  // ── RESEARCH: LIBRARY (Sources + Study Files) ──
  if (tabId === 'library') {
    return (
      <div className="space-y-3">
        <HeaderBar title={`Sources (${sources.length})`} subtitle="Research literature and citations" />
        <div className="space-y-1">
          <div className="px-1 text-[10px] font-semibold uppercase tracking-wider text-fg-subtle">Sources ({sources.length})</div>
          {isWaitingForScope ? (
            <Card><p className="text-[11px] text-fg-muted">Loading research sources…</p></Card>
          ) : sources.length === 0 ? (
            <Card><p className="text-[11px] text-fg-muted">No research sources saved yet.</p></Card>
          ) : (
            sources.slice(0, 10).map((src) => (
              <button
                key={src.id}
                type="button"
                onClick={() => onOpenTab?.('literature', `custos://literature?source=${encodeURIComponent(src.id)}`, src.title)}
                onKeyDown={openMenuFromKeyboard}
                onContextMenu={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  const url = `custos://literature?source=${encodeURIComponent(src.id)}`;
                  contextMenuService.open(event.clientX, event.clientY, [
                    { id: 'open-source', label: 'Open Source', execute: () => onOpenTab?.('literature', url, src.title) },
                    { id: 'open-source-split', label: 'Open Source in Split', execute: () => onOpenTab?.('literature', url, src.title, 'split') },
                    { id: 'copy-source-id', label: 'Copy Source ID', separatorBefore: true, execute: copyValue(src.id) },
                  ], src, event.currentTarget);
                }}
                className="flex w-full items-center justify-between gap-2 rounded-md border border-border-subtle bg-surface-2/30 px-2.5 py-1.5 text-left text-[11px] hover:bg-surface-2 cursor-pointer"
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  <BookOpen className="size-3.5 shrink-0 text-research" />
                  <span className="truncate text-fg-editor">{src.title}</span>
                </span>
                <span className="shrink-0 font-mono text-[9.5px] uppercase text-fg-muted">{src.sourceType}</span>
              </button>
            ))
          )}
        </div>
      </div>
    );
  }

  // ── RESEARCH: CLAIMS ──
  if (tabId === 'claims') {
    const criteria = Array.isArray(activeTask?.contract?.criteria) ? activeTask.contract.criteria : [];
    return (
      <div className="space-y-2.5">
        <HeaderBar title={`Claims (${claims.length})`} subtitle={activeTask?.title} />
        {isWaitingForScope ? (
          <Card><p className="text-[11px] text-fg-muted">Loading research claims…</p></Card>
        ) : (
        <>
        {criteria.length > 0 && (
          <Card>
            <div className="mb-1 text-[10px] font-medium uppercase text-fg-muted">Task Criteria ({criteria.length})</div>
            <p className="text-[11px] text-fg-muted">Recorded on active task; verify outcomes in Findings.</p>
          </Card>
        )}
        {claims.slice(0, 8).map((c) => (
          <div
            key={c.id}
            role="group"
            aria-label={`Claim: ${c.statement}`}
            tabIndex={0}
            onKeyDown={openMenuFromKeyboard}
            onContextMenu={(event) => {
              event.preventDefault();
              event.stopPropagation();
              const url = `custos://findings?claim=${encodeURIComponent(c.id)}`;
              contextMenuService.open(event.clientX, event.clientY, [
                { id: 'open-finding', label: 'Open Finding', execute: () => onOpenTab?.('findings', url, 'Findings') },
                { id: 'open-finding-split', label: 'Open Finding in Split', execute: () => onOpenTab?.('findings', url, 'Findings', 'split') },
                { id: 'copy-claim-id', label: 'Copy Claim ID', separatorBefore: true, execute: copyValue(c.id) },
              ], c, event.currentTarget);
            }}
            className="rounded-md border border-border-subtle bg-surface-2/30 p-2 text-[11px] space-y-1.5"
          >
            <button
              type="button"
              onClick={() => onOpenTab?.('findings', `custos://findings?claim=${encodeURIComponent(c.id)}`, 'Findings')}
              className="block w-full text-left hover:underline cursor-pointer"
            >
              <div className="line-clamp-2 text-fg-editor">{c.statement}</div>
            </button>
            <div className="flex items-center justify-between text-[9.5px] font-mono text-fg-muted">
              <span>{c.level}</span>
              <button
                type="button"
                disabled={loading}
                onClick={() => onHandoffClaim(c.id, c.statement)}
                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-fg-editor hover:bg-surface-2 cursor-pointer"
                title="Handoff claim to Engineering"
              >
                Handoff <ArrowRight className="size-2.5" />
              </button>
            </div>
          </div>
        ))}
        <button
          type="button"
          onClick={() => onOpenTab?.('findings', undefined, 'Findings', 'split')}
          className="flex w-full items-center justify-center gap-1.5 rounded-md border border-border-default bg-surface-2/50 py-1.5 text-[11px] text-fg-editor hover:bg-surface-2 cursor-pointer"
        >
          <ListChecks className="size-3.5" /> Open Findings in Split
        </button>
        </>
        )}
      </div>
    );
  }


  return null;
};
