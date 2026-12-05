import React from 'react';
import { ArrowRight, BookOpen } from 'lucide-react';
import { contextMenuService } from '@/components/common/context-menu/ContextMenuService';
import type { Task } from '@/types/domain';
import type { DockOpenTabFn } from '../RightSidebarDockPanels';
import { DockCard as Card, DockHeaderBar, DockSection, copyValue, openMenuFromKeyboard } from './DockPrimitives';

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
  const HeaderBar = ({
    title,
    subtitle,
    splitAction,
  }: {
    title: string;
    subtitle?: string;
    splitAction?: { label: string; title: string; onClick: () => void };
  }) => (
    <DockHeaderBar title={title} subtitle={subtitle} loading={loading} onRefresh={() => { void refresh(); }} splitAction={splitAction} />
  );

  // ── RESEARCH: UNIFIED STUDY PANEL (Sources + Claims in collapsible Orca sections) ──
  if (tabId === 'library' || tabId === 'claims') {
    const criteria = Array.isArray(activeTask?.contract?.criteria) ? activeTask.contract.criteria : [];
    const totalItems = sources.length + claims.length;
    return (
      <div className="space-y-2">
        <HeaderBar
          title={totalItems > 0 ? `${sources.length} sources · ${claims.length} claims` : 'Sources · Claims'}
          subtitle={activeTask?.title || 'Research literature and claims'}
          splitAction={{
            label: 'Findings',
            title: 'Open Findings in split',
            onClick: () => onOpenTab?.('findings', undefined, 'Findings', 'split'),
          }}
        />
        {isWaitingForScope ? (
          <Card icon={BookOpen}><p>Loading research study…</p></Card>
        ) : totalItems === 0 && criteria.length === 0 ? (
          <Card icon={BookOpen}><p>No sources or claims saved yet.</p></Card>
        ) : (
          <div className="space-y-2">
            {sources.length > 0 && (
              <DockSection title="Sources" count={sources.length}>
                {sources.slice(0, 10).map((src) => (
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
                    className="flex h-7 w-full items-center justify-between gap-2 rounded-md px-2 text-left text-[11.5px] hover:bg-surface-2 transition cursor-pointer"
                  >
                    <span className="flex min-w-0 items-center gap-1.5">
                      <BookOpen className="size-3.5 shrink-0 text-research" />
                      <span className="truncate text-fg-editor">{src.title}</span>
                    </span>
                    <span className="shrink-0 font-mono text-[9.5px] uppercase text-fg-subtle">{src.sourceType}</span>
                  </button>
                ))}
              </DockSection>
            )}

            {(claims.length > 0 || criteria.length > 0) && (
              <DockSection title="Claims" count={claims.length}>
                {criteria.length > 0 && (
                  <div className="rounded-md bg-surface-2/40 px-2 py-1.5 text-[11px] text-fg-muted">
                    <span className="font-medium text-fg-editor">{criteria.length} task criteria</span> · verify in Findings
                  </div>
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
                    className="group rounded-md px-2 py-1.5 text-[11px] hover:bg-surface-2/70 transition space-y-1"
                  >
                    <button
                      type="button"
                      onClick={() => onOpenTab?.('findings', `custos://findings?claim=${encodeURIComponent(c.id)}`, 'Findings')}
                      className="block w-full text-left cursor-pointer"
                    >
                      <div className="line-clamp-2 text-fg-editor">{c.statement}</div>
                    </button>
                    <div className="flex items-center justify-between text-[9.5px] font-mono text-fg-subtle">
                      <span>{c.level}</span>
                      <button
                        type="button"
                        disabled={loading}
                        onClick={() => onHandoffClaim(c.id, c.statement)}
                        className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-fg-muted opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-surface-3 hover:text-fg-editor transition cursor-pointer"
                        title="Handoff claim to Coding"
                      >
                        Handoff <ArrowRight className="size-2.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </DockSection>
            )}
          </div>
        )}
      </div>
    );
  }

  return null;
};
