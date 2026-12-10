import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Brain, Check, ChevronLeft, FolderGit2, GitBranch, Loader2, Settings, Trash2, X } from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import { buildBossRoomRoute, toBotsPaneUrl } from '@/architecture/bossNavigation';
import { contextMenuService } from '@/components/common/context-menu/ContextMenuService';
import { BotAvatar } from '@/components/workbenches/bots/BotAvatar';
import { BotEditor } from '@/components/workbenches/bots/BotEditor';
import type { OrcaTabId } from '@/components/workbenches/OrcaTabbedContainer';
import { useGovernance } from '@/context/GovernanceContext';
import { DockCard as Card, DockHeaderBar as HeaderBar, copyValue, openMenuFromKeyboard } from './DockPrimitives';

interface BotItem {
  id: string;
  kind?: string;
  title?: string;
  summary?: string;
  bucket?: string;
  status?: string;
  persona_id?: string;
  ask_questions?: any[];
  payload_json?: Record<string, any>;
}

function isActionableApproval(item: BotItem): boolean {
  const k = String(item.kind || '').toLowerCase();
  return k === 'permit_approval' || k === 'memory_proposal' || k === 'hook_permission';
}

export const BotCompanionPanel: React.FC<{
  inspectedTabUrl?: string;
  botItems: BotItem[];
  isWaitingForScope: boolean;
  loading: boolean;
  onRefresh: () => void;
  onResolveBotItem: (itemId: string, decision: 'accept' | 'dismiss' | 'start' | 'answer', selectedOptions?: string[]) => void;
  onOpenWorkspaceInStudio?: (workspaceId?: string) => void;
  onOpenTab?: (id: OrcaTabId, customUrl?: string, customTitle?: string, placement?: 'primary' | 'split') => void;
}> = ({ inspectedTabUrl, botItems, isWaitingForScope, loading, onRefresh, onResolveBotItem, onOpenWorkspaceInStudio, onOpenTab }) => {
  const navigate = useNavigate();
  const { personas, refresh: refreshGov } = useGovernance();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [personaFacts, setPersonaFacts] = useState<Array<{ id: string; subject: string; predicate: string; object: string }>>([]);

  const { activePersonaId, isCreateNew } = useMemo(() => {
    if (!inspectedTabUrl || !inspectedTabUrl.includes('?')) {
      const boss = personas.find((p) => p.role_tier === 'boss' || p.id === 'boss');
      return { activePersonaId: boss?.id ?? personas[0]?.id ?? null, isCreateNew: false };
    }
    const params = new URLSearchParams(inspectedTabUrl.slice(inspectedTabUrl.indexOf('?') + 1));
    return {
      activePersonaId: params.get('persona') || null,
      isCreateNew: params.get('new') === '1',
    };
  }, [inspectedTabUrl, personas]);

  const activePersona = useMemo(
    () => (activePersonaId ? personas.find((p) => p.id === activePersonaId) ?? null : null),
    [activePersonaId, personas],
  );
  const isBoss = Boolean(activePersona && (activePersona.role_tier === 'boss' || activePersona.id === 'boss'));
  const needsYouItems = useMemo(() => botItems.filter((i) => i.bucket === 'needs_you'), [botItems]);
  const workingItems = useMemo(() => botItems.filter((i) => i.bucket === 'working'), [botItems]);
  const upNextItems = useMemo(() => botItems.filter((i) => i.bucket === 'up_next'), [botItems]);
  const handledItems = useMemo(() => botItems.filter((i) => i.bucket === 'handled'), [botItems]);
  const activeCount = needsYouItems.length + workingItems.length + upNextItems.length;

  const nonQuestionNeedsYou = useMemo(
    () =>
      needsYouItems.filter(
        (i) => isActionableApproval(i) && (!Array.isArray(i.ask_questions) || i.ask_questions.length === 0),
      ),
    [needsYouItems],
  );

  useEffect(() => {
    setSettingsOpen(false);
  }, [activePersonaId]);

  useEffect(() => {
    if (!activePersonaId) {
      setPersonaFacts([]);
      return;
    }
    let cancelled = false;
    const scopeKey = activePersona?.memory_scope?.trim() || `persona:${activePersonaId}`;
    daemonClient
      .listMemoryFacts(20, scopeKey)
      .then((res: any) => {
        if (!cancelled) setPersonaFacts(res?.facts ?? []);
      })
      .catch(() => {
        if (!cancelled) setPersonaFacts([]);
      });
    return () => { cancelled = true; };
  }, [activePersonaId, activePersona?.memory_scope]);

  if (settingsOpen && activePersona) {
    return (
      <div className="space-y-2">
        <button
          type="button"
          onClick={() => setSettingsOpen(false)}
          className="inline-flex items-center gap-1 text-[11px] text-fg-muted hover:text-fg-editor cursor-pointer"
        >
          <ChevronLeft className="size-3.5" />
          <span>Back to {activePersona.name}</span>
        </button>
        <div className="rounded-lg border border-border-subtle bg-surface-1 overflow-hidden">
          <BotEditor
            templates={[]}
            initialPersona={activePersona}
            compact
            onSave={async (profile) => {
              await daemonClient.personas.upsertPersona(profile);
              setSettingsOpen(false);
              window.dispatchEvent(new CustomEvent('custos:workspace-mutated'));
              await refreshGov();
            }}
            onCancel={() => setSettingsOpen(false)}
          />
        </div>
      </div>
    );
  }

  if (isCreateNew) {
    return (
      <Card>
        <p className="text-[11px] text-fg-muted">
          Configure your new Specialist Bot on the canvas, then save to see its deliverables and isolated memory here.
        </p>
      </Card>
    );
  }

  const renderItemCard = (item: BotItem, badge: { label: string; cls: string }) => {
    const wsId = item.payload_json?.workspace_id as string | undefined;
    const wsName = item.payload_json?.workspace_name as string | undefined;
    const branch = item.payload_json?.branch as string | undefined;
    return (
      <div
        key={item.id}
        role="group"
        aria-label={`Bot activity: ${item.title || item.summary || item.id}`}
        tabIndex={0}
        onKeyDown={openMenuFromKeyboard}
        onContextMenu={(event) => {
          event.preventDefault();
          event.stopPropagation();
          contextMenuService.open(event.clientX, event.clientY, [
            {
              id: 'open-bot', label: 'Open Bot', isVisible: () => Boolean(item.persona_id),
              execute: () => { if (item.persona_id) navigate(buildBossRoomRoute({ personaId: item.persona_id })); },
            },
            {
              id: 'open-studio', label: 'Open Workspace in Studio', isVisible: () => Boolean(wsId && onOpenWorkspaceInStudio),
              execute: () => { if (wsId) onOpenWorkspaceInStudio?.(wsId); },
            },
            { id: 'copy-item-id', label: 'Copy Activity ID', separatorBefore: true, execute: copyValue(item.id) },
          ], item, event.currentTarget);
        }}
        className="rounded-md border border-border-subtle bg-surface-2/30 p-2 text-[11px] space-y-1.5"
      >
        <div className="flex items-start justify-between gap-1.5">
          <div className="font-medium text-fg-editor line-clamp-2 min-w-0 flex-1">{item.title || item.id}</div>
          <span className={`shrink-0 rounded px-1 py-0.5 font-mono text-[10px] uppercase tracking-wider ${badge.cls}`}>
            {badge.label}
          </span>
        </div>
        {(item.persona_id || wsName || branch) && (
          <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono text-fg-muted">
            {item.persona_id && <span>@{item.persona_id}</span>}
            {wsName && (
              <span className="inline-flex items-center gap-0.5 rounded bg-surface-2 px-1 py-0.5 text-[10px]">
                <GitBranch className="size-2.5 text-task-active" />
                {wsName}{branch ? ` · ${branch}` : ''}
              </span>
            )}
          </div>
        )}
        {item.summary && (
          <p className="text-[10.5px] text-fg-muted line-clamp-3">{item.summary}</p>
        )}
        {Array.isArray(item.ask_questions) && item.ask_questions.length > 0 ? (
          <div className="space-y-2">
            {item.ask_questions.map((q: any, qIdx: number) => (
              <div key={q.id || qIdx} className="space-y-1">
                <div className="text-[10.5px] text-fg-muted">{q.prompt}</div>
                <div className="flex flex-wrap gap-1">
                  {(q.options || []).map((opt: any) => (
                    <button
                      key={opt.id || opt.label}
                      type="button"
                      disabled={loading}
                      onClick={() => onResolveBotItem(item.id, 'answer', [opt.id || opt.label])}
                      className="rounded border border-border-subtle bg-surface-1 px-2 py-0.5 text-[10px] text-fg-editor hover:bg-surface-2 cursor-pointer"
                    >
                      {opt.label || opt.id}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        ) : item.bucket !== 'handled' && (
          <div className="flex items-center gap-1">
            {wsId && onOpenWorkspaceInStudio && (
              <button
                type="button"
                onClick={() => onOpenWorkspaceInStudio(wsId)}
                className="inline-flex items-center gap-1 rounded bg-surface-2 px-2 py-0.5 text-[10px] text-fg-editor hover:bg-surface-3 cursor-pointer"
              >
                <FolderGit2 className="size-3" />
                Studio
              </button>
            )}
            {(item.bucket === 'up_next' || isActionableApproval(item) || String(item.kind || '').toLowerCase() === 'look_around_finding') && (
              <button
                type="button"
                disabled={loading}
                onClick={() =>
                  onResolveBotItem(
                    item.id,
                    item.bucket === 'up_next' || String(item.kind || '').toLowerCase() === 'look_around_finding'
                      ? 'start'
                      : 'accept',
                  )
                }
                className="inline-flex items-center gap-1 rounded bg-task-active/15 px-2 py-0.5 text-[10px] text-task-active hover:bg-task-active/25 cursor-pointer"
                title={item.bucket === 'up_next' ? 'Start' : 'Approve'}
              >
                <Check className="size-3" />
                {item.bucket === 'up_next' || String(item.kind || '').toLowerCase() === 'look_around_finding'
                  ? 'Start'
                  : 'Approve'}
              </button>
            )}
            <button
              type="button"
              disabled={loading}
              onClick={() => onResolveBotItem(item.id, 'dismiss')}
              className="rounded bg-surface-2 p-1 text-fg-muted hover:text-fg-editor cursor-pointer"
              title="Dismiss"
            >
              <X className="size-3" />
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-3">
      {activePersona && (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-border-subtle bg-surface-1 px-2.5 py-2">
          <div className="flex items-center gap-2 min-w-0">
            <BotAvatar
              botId={activePersona.id}
              config={activePersona.avatar}
              isBoss={isBoss}
              size={28}
              badge={!activePersona.enabled ? 'paused' : workingItems.length > 0 ? 'working' : null}
            />
            <div className="min-w-0">
              <div className="truncate text-xs font-semibold text-fg-editor">{activePersona.name}</div>
              <div className="truncate text-[10px] text-fg-muted">
                {isBoss
                  ? `Chief of Staff · ${Math.max(0, personas.length - 1)} Bots`
                  : `@${activePersona.id} · ${
                      activePersona.default_workbench === 'engineering' || activePersona.default_workbench === 'coding'
                        ? 'Coding'
                        : activePersona.default_workbench === 'assistant' || activePersona.default_workbench === 'copilot'
                          ? 'Copilot'
                          : activePersona.default_workbench
                    }`}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {onOpenTab && (
              <button
                type="button"
                onClick={() => onOpenTab('bots', toBotsPaneUrl({ personaId: activePersona.id }), `@${activePersona.id}`, 'split')}
                title={`Tile @${activePersona.id} in Split Pane`}
                className="rounded border border-border-subtle bg-surface-2 px-1.5 py-0.5 text-[10px] text-fg-editor hover:bg-surface-3 cursor-pointer"
              >
                Split
              </button>
            )}
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              title={isBoss ? 'Boss Settings' : 'Bot Settings'}
              aria-label={isBoss ? 'Open Boss Settings' : 'Open Bot Settings'}
              className="rounded-md p-1.5 text-fg-muted hover:bg-surface-2 hover:text-fg-editor cursor-pointer shrink-0"
            >
              <Settings className="size-3.5" />
            </button>
          </div>
        </div>
      )}

      <div className="space-y-2">
        <HeaderBar
          title={
            activeCount > 0
              ? isBoss
                ? `Boss Command (${activeCount})`
                : `Bot Activity (${activeCount})`
              : isBoss
                ? 'Boss Command'
                : 'Bot Activity'
          }
          subtitle={
            [
              needsYouItems.length > 0 ? `${needsYouItems.length} needs you` : '',
              workingItems.length > 0 ? `${workingItems.length} working` : '',
              upNextItems.length > 0 ? `${upNextItems.length} up next` : '',
            ]
              .filter(Boolean)
              .join(' · ') || undefined
          }
          loading={loading}
          onRefresh={onRefresh}
        />
        {isBoss && nonQuestionNeedsYou.length > 1 && (
          <button
            type="button"
            disabled={loading}
            onClick={async () => {
              for (const item of nonQuestionNeedsYou) {
                await Promise.resolve(onResolveBotItem(item.id, 'accept'));
              }
            }}
            className="w-full rounded-md border border-task-active/35 bg-task-active/10 px-2.5 py-1 text-[10.5px] font-medium text-task-active hover:bg-task-active/20 cursor-pointer transition disabled:opacity-50"
          >
            Approve all ({nonQuestionNeedsYou.length})
          </button>
        )}
        {isWaitingForScope ? (
          <Card><p className="text-[11px] text-fg-muted">Loading bot activity…</p></Card>
        ) : activeCount === 0 && handledItems.length === 0 ? (
          <Card><p className="text-[11px] text-fg-muted">Idle — no active deliverables or pending approvals.</p></Card>
        ) : (
          <div className="space-y-2.5">
            {needsYouItems.length > 0 && (
              <div className="space-y-1">
                <div className="text-[10px] font-mono uppercase tracking-wider text-task-blocked px-0.5">
                  Needs You ({needsYouItems.length})
                </div>
                {needsYouItems.slice(0, 8).map((item) =>
                  renderItemCard(item, { label: 'Needs You', cls: 'bg-task-blocked/15 text-task-blocked' }),
                )}
              </div>
            )}

            {workingItems.length > 0 && (
              <div className="space-y-1">
                <div className="flex items-center gap-1 text-[10px] font-mono uppercase tracking-wider text-task-active px-0.5">
                  <Loader2 className="size-2.5 animate-spin" />
                  <span>Working ({workingItems.length})</span>
                </div>
                {workingItems.slice(0, 8).map((item) =>
                  renderItemCard(item, { label: 'Working', cls: 'bg-task-active/15 text-task-active' }),
                )}
              </div>
            )}

            {upNextItems.length > 0 && (
              <div className="space-y-1">
                <div className="text-[10px] font-mono uppercase tracking-wider text-fg-muted px-0.5">
                  Up Next ({upNextItems.length})
                </div>
                {upNextItems.slice(0, 6).map((item) =>
                  renderItemCard(item, { label: 'Up Next', cls: 'bg-surface-2 text-fg-muted' }),
                )}
              </div>
            )}

            {handledItems.length > 0 && (
              <details className="group">
                <summary className="cursor-pointer list-none text-[10px] font-mono uppercase tracking-wider text-fg-subtle hover:text-fg-muted px-0.5">
                  Done ({handledItems.length})
                </summary>
                <div className="mt-1 space-y-1 opacity-80">
                  {handledItems.slice(0, 5).map((item) =>
                    renderItemCard(item, { label: 'Done', cls: 'bg-task-active/15 text-task-active' }),
                  )}
                </div>
              </details>
            )}
          </div>
        )}
      </div>

      {activePersona && (
        <div className="space-y-1.5 pt-2 border-t border-border-subtle">
          <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-fg-muted">
            <Brain className="size-3" />
            <span>{personaFacts.length > 0 ? `Bot Memory (${personaFacts.length})` : 'Bot Memory'}</span>
          </div>
          {personaFacts.length === 0 ? (
            <p className="text-[11px] text-fg-subtle">No saved memories yet.</p>
          ) : (
            <div className="space-y-1">
              {personaFacts.slice(0, 8).map((fact) => (
                <div key={fact.id} className="group flex items-start justify-between gap-1.5 rounded border border-border-subtle bg-surface-1 px-2 py-1.5 text-[10.5px] text-fg-editor">
                  <span className="min-w-0">
                    <span className="font-medium">{fact.subject}</span> {fact.predicate} {fact.object}
                  </span>
                  <button
                    type="button"
                    title="Delete memory fact"
                    aria-label={`Delete memory ${fact.subject}`}
                    onClick={() => {
                      void daemonClient.deleteMemoryFact(fact.id).then(() => {
                        setPersonaFacts((prev) => prev.filter((f) => f.id !== fact.id));
                        window.dispatchEvent(new CustomEvent('custos:workspace-mutated'));
                      });
                    }}
                    className="inline-flex size-6 items-center justify-center rounded text-fg-subtle opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:text-task-failed hover:bg-surface-2 cursor-pointer shrink-0 transition"
                  >
                    <Trash2 className="size-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
