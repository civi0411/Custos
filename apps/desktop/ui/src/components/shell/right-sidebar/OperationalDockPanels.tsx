import React from 'react';
import { Check, FileText, ShieldAlert, ShieldCheck, Trash2, X } from 'lucide-react';
import { contextMenuService } from '@/components/common/context-menu/ContextMenuService';
import type { ExecutionWorkspace, OutboxActionItem, Task } from '@/types/domain';
import type { Session } from '@/types';
import type { DockOpenTabFn } from '../RightSidebarDockPanels';
import { DockCard as Card, DockHeaderBar, copyValue, openMenuFromKeyboard } from './DockPrimitives';

type QuantOrder = { id: string; symbol: string; direction: string; quantity: number; status: string; permit_id?: string };
type QuantPosition = { symbol: string; direction: string; quantity: number; unrealized_pnl?: number };
type BotItem = { id: string; title?: string; summary?: string; bucket?: string; status?: string; persona_id?: string; ask_questions?: any[]; source_ref?: { source_kind: string; source_id: string } };
type PendingHookItem = { request_id: string; tool_name: string; tool_input?: Record<string, unknown>; cwd?: string | null };
type MemoryProposalItem = { proposal_id: string; subject: string; predicate: string; object: string; confidence: number; status: string };
type MemoryFactItem = { id: string; subject: string; predicate: string; object: string; confidence: number };
type AuthorityGrantItem = { id: string; capability: string; grantee: string; task_id: string };

export interface OperationalDockPanelsProps {
  tabId: 'inbox' | 'vault' | 'live_risk' | 'bot_activity';
  activeTask?: Task | null;
  activeWorkspace?: ExecutionWorkspace | null;
  activeSession?: Session;
  onOpenTab?: DockOpenTabFn;
  loading: boolean;
  hasCurrentData?: boolean;
  refresh: () => Promise<void>;
  outbox: OutboxActionItem[];
  notes: Array<{ id: string; title: string }>;
  drafts: Array<{ id: string; title: string; kind?: string }>;
  pendingHooks?: PendingHookItem[];
  memoryProposals?: MemoryProposalItem[];
  memoryFacts?: MemoryFactItem[];
  authorityGrants?: AuthorityGrantItem[];
  orders: QuantOrder[];
  positions: QuantPosition[];
  botItems: BotItem[];
  onApproveOutbox: (id: string) => void;
  onRejectOutbox: (id: string) => void;
  onDispatchOutbox?: (id: string) => void;
  onApproveQuantOrder: (orderId: string, permitId: string) => void;
  onResolveBotItem: (id: string, resolution: 'accept' | 'dismiss' | 'start' | 'answer', selectedOptions?: string[]) => void;
  onResolveHookPermission?: (requestId: string, allow: boolean) => void;
  onResolveMemoryProposal?: (proposalId: string, accept: boolean) => void;
  onDeleteMemoryFact?: (id: string) => void;
  onRevokeAuthorityGrant?: (id: string) => void;
}

export const OperationalDockPanels: React.FC<OperationalDockPanelsProps> = (props) => {
  const {
    tabId, activeTask, activeWorkspace, activeSession, onOpenTab, loading, hasCurrentData = true, refresh, outbox, notes, drafts,
    pendingHooks = [], memoryProposals = [], memoryFacts = [], authorityGrants = [],
    orders, positions, botItems, onApproveOutbox, onRejectOutbox, onDispatchOutbox,
    onApproveQuantOrder, onResolveBotItem, onResolveHookPermission, onResolveMemoryProposal, onDeleteMemoryFact, onRevokeAuthorityGrant,
  } = props;
  const isWaitingForScope = loading && !hasCurrentData;
  const HeaderBar = ({ title, subtitle }: { title: string; subtitle?: string }) => (
    <DockHeaderBar title={title} subtitle={subtitle} loading={loading} onRefresh={() => { void refresh(); }} />
  );
  const openOutboxAction = (item: OutboxActionItem, placement: 'primary' | 'split' = 'primary') => {
    const url = `custos://outbox?action=${encodeURIComponent(item.id)}&task=${encodeURIComponent(item.task_id)}`;
    onOpenTab?.('outbox', url, item.title || 'Outbox', placement);
  };
  // ── COPILOT: UNIFIED ACTION INBOX ──
  if (tabId === 'inbox') {
    const coveredHooks = new Set(pendingHooks.map((h) => h.request_id));
    const coveredProposals = new Set(memoryProposals.map((p) => p.proposal_id));
    const uniqueBotItems = botItems.filter((item) => {
      if (!item.source_ref) return true;
      if (item.source_ref.source_kind === 'hook_permission') return !coveredHooks.has(item.source_ref.source_id);
      if (item.source_ref.source_kind === 'memory_proposal') return !coveredProposals.has(item.source_ref.source_id);
      return true;
    });
    const actionableOutbox = outbox.filter((item) => item.status === 'pending_approval' || item.status === 'pending');
    const totalCount = pendingHooks.length + uniqueBotItems.length + actionableOutbox.length + memoryProposals.length;
    return (
      <div className="space-y-2.5">
        <HeaderBar title={`Action Inbox (${totalCount})`} subtitle={activeTask?.title || 'Hooks · Bots · Outbox · Memory'} />
        {isWaitingForScope ? (
          <Card><p className="text-[11px] text-fg-muted">Loading approvals…</p></Card>
        ) : totalCount === 0 && outbox.length === 0 ? (
          <Card><p className="text-[11px] text-fg-muted">No pending hooks, bot triage items, outbox actions, or memory proposals.</p></Card>
        ) : (
          <div className="space-y-2.5">
            {pendingHooks.length > 0 && (
              <div className="space-y-1.5">
                <div className="px-1 text-[10px] font-semibold uppercase tracking-wider text-task-blocked">
                  Held Tool Permissions ({pendingHooks.length})
                </div>
                {pendingHooks.map((hk) => (
                  <div key={hk.request_id} className="rounded-md border border-task-blocked/30 bg-task-blocked/10 p-2 text-[11px] space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-semibold text-fg-editor truncate">{hk.tool_name}</span>
                      {hk.cwd && <span className="truncate font-mono text-[9.5px] text-fg-muted">{hk.cwd}</span>}
                    </div>
                    {hk.tool_input && (
                      <pre className="max-h-16 overflow-hidden text-[9.5px] font-mono text-fg-muted whitespace-pre-wrap">
                        {JSON.stringify(hk.tool_input)}
                      </pre>
                    )}
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={loading}
                        onClick={() => onResolveHookPermission?.(hk.request_id, true)}
                        className="inline-flex items-center gap-1 rounded bg-task-active/15 px-2 py-0.5 text-[10px] text-task-active hover:bg-task-active/25 cursor-pointer"
                      >
                        <Check className="size-3" /> Allow
                      </button>
                      <button
                        type="button"
                        disabled={loading}
                        onClick={() => onResolveHookPermission?.(hk.request_id, false)}
                        className="inline-flex items-center gap-1 rounded bg-task-failed/15 px-2 py-0.5 text-[10px] text-task-failed hover:bg-task-failed/25 cursor-pointer"
                      >
                        <X className="size-3" /> Deny
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {uniqueBotItems.length > 0 && (
              <div className="space-y-1.5">
                <div className="px-1 text-[10px] font-semibold uppercase tracking-wider text-workbench-accent">
                  Bot Escalations ({uniqueBotItems.length})
                </div>
                {uniqueBotItems.slice(0, 6).map((item) => {
                  const askQ = item.ask_questions?.[0];
                  return (
                    <div key={item.id} className="rounded-md border border-border-subtle bg-surface-2/30 p-2 text-[11px] space-y-1.5">
                      <div className="font-medium text-fg-editor line-clamp-2">{item.title || item.summary || item.id}</div>
                      {item.persona_id && <div className="font-mono text-[9.5px] text-fg-subtle">@{item.persona_id}</div>}
                      {askQ ? (
                        <div className="space-y-1">
                          <div className="text-[10.5px] text-fg-muted">{askQ.prompt}</div>
                          <div className="flex flex-wrap gap-1">
                            {(askQ.options || []).map((opt: any) => (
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
                      ) : (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={loading}
                            onClick={() => onResolveBotItem(item.id, 'accept')}
                            className="inline-flex items-center gap-1 rounded bg-task-active/15 px-2 py-0.5 text-[10px] text-task-active hover:bg-task-active/25 cursor-pointer"
                          >
                            <Check className="size-3" /> Approve
                          </button>
                          <button
                            type="button"
                            disabled={loading}
                            onClick={() => onResolveBotItem(item.id, 'dismiss')}
                            className="inline-flex items-center gap-1 rounded bg-surface-2 px-2 py-0.5 text-[10px] text-fg-muted hover:text-fg-editor cursor-pointer"
                          >
                            <X className="size-3" /> Dismiss
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {memoryProposals.length > 0 && (
              <div className="space-y-1.5">
                <div className="px-1 text-[10px] font-semibold uppercase tracking-wider text-fg-subtle">
                  Memory Proposals ({memoryProposals.length})
                </div>
                {memoryProposals.slice(0, 6).map((prop) => (
                  <div key={prop.proposal_id} className="rounded-md border border-border-subtle bg-surface-2/30 p-2 text-[11px] space-y-1.5">
                    <div className="text-fg-editor">
                      <span className="font-mono text-[10px] text-fg-muted">{prop.subject}</span> · {prop.predicate} → <strong>{prop.object}</strong>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={loading}
                        onClick={() => onResolveMemoryProposal?.(prop.proposal_id, true)}
                        className="inline-flex items-center gap-1 rounded bg-task-active/15 px-2 py-0.5 text-[10px] text-task-active hover:bg-task-active/25 cursor-pointer"
                      >
                        <Check className="size-3" /> Accept
                      </button>
                      <button
                        type="button"
                        disabled={loading}
                        onClick={() => onResolveMemoryProposal?.(prop.proposal_id, false)}
                        className="inline-flex items-center gap-1 rounded bg-task-failed/15 px-2 py-0.5 text-[10px] text-task-failed hover:bg-task-failed/25 cursor-pointer"
                      >
                        <X className="size-3" /> Reject
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {outbox.length > 0 && (
              <div className="space-y-1.5">
                <div className="px-1 text-[10px] font-semibold uppercase tracking-wider text-fg-subtle">
                  Outbox Actions ({outbox.length})
                </div>
                {outbox.slice(0, 8).map((item) => (
                  <div
                    key={item.id}
                    role="group"
                    aria-label={`Outbox action: ${item.title}`}
                    tabIndex={0}
                    onKeyDown={openMenuFromKeyboard}
                    onContextMenu={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      contextMenuService.open(event.clientX, event.clientY, [
                        { id: 'open-outbox-action', label: 'Review in Outbox', execute: () => openOutboxAction(item) },
                        { id: 'open-outbox-action-split', label: 'Review in Outbox Split', execute: () => openOutboxAction(item, 'split') },
                        { id: 'copy-action-id', label: 'Copy Action ID', execute: copyValue(item.id) },
                      ], item, event.currentTarget);
                    }}
                    className="rounded-md border border-border-subtle bg-surface-2/30 p-2 text-[11px] space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-medium text-fg-editor">{item.title}</span>
                      <span className="shrink-0 font-mono text-[9.5px] text-task-blocked">{item.status}</span>
                    </div>
                    {(item.status === 'pending_approval' || item.status === 'pending') && (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={loading}
                          onClick={() => onApproveOutbox(item.id)}
                          className="inline-flex items-center gap-1 rounded bg-task-active/15 px-2 py-0.5 text-[10px] text-task-active hover:bg-task-active/25 cursor-pointer"
                        >
                          <Check className="size-3" /> Approve
                        </button>
                        <button
                          type="button"
                          disabled={loading}
                          onClick={() => onRejectOutbox(item.id)}
                          className="inline-flex items-center gap-1 rounded bg-task-failed/15 px-2 py-0.5 text-[10px] text-task-failed hover:bg-task-failed/25 cursor-pointer"
                        >
                          <X className="size-3" /> Reject
                        </button>
                      </div>
                    )}
                    {item.status === 'approved' && onDispatchOutbox && (
                      <button
                        type="button"
                        disabled={loading}
                        onClick={() => onDispatchOutbox(item.id)}
                        className="inline-flex items-center gap-1 rounded bg-workbench-accent/15 px-2 py-0.5 text-[10px] text-workbench-accent hover:bg-workbench-accent/25 cursor-pointer"
                      >
                        Dispatch Now
                      </button>
                    )}
                    <button type="button" onClick={() => openOutboxAction(item)} className="text-[10px] text-workbench-accent hover:underline">Review recorded action</button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
        <button
          type="button"
          onClick={() => onOpenTab?.('outbox', undefined, 'Outbox', 'split')}
          className="flex w-full items-center justify-center gap-1.5 rounded-md border border-border-default bg-surface-2/50 py-1.5 text-[11px] text-fg-editor hover:bg-surface-2 cursor-pointer"
        >
          <ShieldCheck className="size-3.5" /> Open Outbox in Split
        </button>
      </div>
    );
  }

  // ── COPILOT: VAULT (Notes + Drafts + Personal Memory + Grants) ──
  if (tabId === 'vault') {
    return (
      <div className="space-y-3">
        <HeaderBar title={`Vault (${notes.length + drafts.length + memoryFacts.length + authorityGrants.length})`} subtitle="Notes · Drafts · Memory · Grants" />
        {isWaitingForScope ? (
          <Card><p className="text-[11px] text-fg-muted">Loading personal vault…</p></Card>
        ) : notes.length === 0 && drafts.length === 0 && memoryFacts.length === 0 && authorityGrants.length === 0 ? (
          <Card><p className="text-[11px] text-fg-muted">No notes, drafts, saved memory facts, or active grants yet.</p></Card>
        ) : (
          <div className="space-y-2.5">
            {notes.length > 0 && (
              <div className="space-y-1">
                <div className="px-1 text-[10px] font-semibold uppercase tracking-wider text-fg-subtle">Notes ({notes.length})</div>
                {notes.map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => onOpenTab?.('notes', `custos://notes?note=${encodeURIComponent(n.id)}&session=${encodeURIComponent(activeSession?.id || '')}&task=${encodeURIComponent(activeTask?.id || activeSession?.taskId || '')}`, n.title || 'Notes')}
                    onKeyDown={openMenuFromKeyboard}
                    onContextMenu={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      const url = `custos://notes?note=${encodeURIComponent(n.id)}&session=${encodeURIComponent(activeSession?.id || '')}&task=${encodeURIComponent(activeTask?.id || activeSession?.taskId || '')}`;
                      contextMenuService.open(event.clientX, event.clientY, [
                        { id: 'open-note', label: 'Open Note', execute: () => onOpenTab?.('notes', url, n.title || 'Notes') },
                        { id: 'open-note-split', label: 'Open Note in Split', execute: () => onOpenTab?.('notes', url, n.title || 'Notes', 'split') },
                        { id: 'copy-note-id', label: 'Copy Note ID', separatorBefore: true, execute: copyValue(n.id) },
                      ], n, event.currentTarget);
                    }}
                    className="flex w-full items-center gap-2 rounded-md border border-border-subtle bg-surface-2/30 px-2.5 py-2 text-left text-[11px] hover:bg-surface-2 cursor-pointer"
                  >
                    <FileText className="size-3.5 shrink-0 text-task-done" />
                    <span className="truncate text-fg-editor">{n.title || 'Untitled note'}</span>
                  </button>
                ))}
              </div>
            )}
            {drafts.length > 0 && (
              <div className="space-y-1">
                <div className="px-1 text-[10px] font-semibold uppercase tracking-wider text-fg-subtle">Drafts ({drafts.length})</div>
                {drafts.map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => onOpenTab?.('drafts', `custos://drafts?draft=${encodeURIComponent(d.id)}&session=${encodeURIComponent(activeSession?.id || '')}&task=${encodeURIComponent(activeTask?.id || activeSession?.taskId || '')}`, d.title || 'Drafts')}
                    onKeyDown={openMenuFromKeyboard}
                    onContextMenu={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      const url = `custos://drafts?draft=${encodeURIComponent(d.id)}&session=${encodeURIComponent(activeSession?.id || '')}&task=${encodeURIComponent(activeTask?.id || activeSession?.taskId || '')}`;
                      contextMenuService.open(event.clientX, event.clientY, [
                        { id: 'open-draft', label: 'Open Draft', execute: () => onOpenTab?.('drafts', url, d.title || 'Drafts') },
                        { id: 'open-draft-split', label: 'Open Draft in Split', execute: () => onOpenTab?.('drafts', url, d.title || 'Drafts', 'split') },
                        { id: 'copy-draft-id', label: 'Copy Draft ID', separatorBefore: true, execute: copyValue(d.id) },
                      ], d, event.currentTarget);
                    }}
                    className="flex w-full items-center justify-between gap-2 rounded-md border border-border-subtle bg-surface-2/30 px-2.5 py-2 text-left text-[11px] hover:bg-surface-2 cursor-pointer"
                  >
                    <span className="truncate text-fg-editor">{d.title || 'Untitled draft'}</span>
                    <span className="shrink-0 font-mono text-[9.5px] text-fg-muted">{d.kind || 'draft'}</span>
                  </button>
                ))}
              </div>
            )}

            {memoryFacts.length > 0 && (
              <div className="space-y-1">
                <div className="px-1 text-[10px] font-semibold uppercase tracking-wider text-fg-subtle">
                  Personal Memory ({memoryFacts.length})
                </div>
                {memoryFacts.slice(0, 10).map((f) => (
                  <div key={f.id} className="flex items-start justify-between gap-2 rounded-md border border-border-subtle bg-surface-2/30 px-2.5 py-1.5 text-[11px]">
                    <span className="text-fg-editor min-w-0">
                      <span className="font-mono text-[10px] text-fg-muted">{f.subject}</span> · {f.predicate}: <strong>{f.object}</strong>
                    </span>
                    <button
                      type="button"
                      title="Delete memory fact"
                      disabled={loading}
                      onClick={() => onDeleteMemoryFact?.(f.id)}
                      className="rounded p-0.5 text-fg-subtle hover:text-task-failed cursor-pointer shrink-0"
                    >
                      <Trash2 className="size-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {authorityGrants.length > 0 && (
              <div className="space-y-1">
                <div className="px-1 text-[10px] font-semibold uppercase tracking-wider text-fg-subtle">
                  Active Grants ({authorityGrants.length})
                </div>
                {authorityGrants.map((g) => (
                  <div key={g.id} className="flex items-center justify-between gap-2 rounded-md border border-border-subtle bg-surface-2/30 px-2.5 py-1.5 text-[11px]">
                    <div className="min-w-0">
                      <div className="font-mono text-[10.5px] text-fg-editor truncate">{g.capability}</div>
                      <div className="font-mono text-[9.5px] text-fg-subtle truncate">{g.grantee} · {g.task_id}</div>
                    </div>
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => onRevokeAuthorityGrant?.(g.id)}
                      className="rounded border border-task-failed/30 bg-task-failed/10 px-2 py-0.5 text-[10px] text-task-failed hover:bg-task-failed/20 cursor-pointer shrink-0"
                    >
                      Revoke
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  // ── QUANT: LIVE RISK (Orders + Positions + Kill-Switch) ──
  if (tabId === 'live_risk') {
    return (
      <div className="space-y-2.5">
        <HeaderBar title={`Live Risk (${orders.length} ord · ${positions.length} pos)`} subtitle={activeTask?.title || activeWorkspace?.name || 'Orders & positions'} />
        {orders.length > 0 && (
          <div className="space-y-1">
            <div className="px-1 text-[10px] font-semibold uppercase tracking-wider text-fg-subtle">Orders</div>
            {orders.slice(0, 6).map((o) => (
              <div
                key={o.id}
                role="group"
                aria-label={`Order ${o.symbol} ${o.direction} ${o.quantity}`}
                tabIndex={0}
                onKeyDown={openMenuFromKeyboard}
                onContextMenu={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  contextMenuService.open(event.clientX, event.clientY, [
                    { id: 'copy-order-id', label: 'Copy Order ID', execute: copyValue(o.id) },
                  ], o, event.currentTarget);
                }}
                className="flex items-center justify-between gap-2 rounded-md border border-border-subtle bg-surface-2/30 px-2.5 py-1.5 text-[11px] font-mono"
              >
                <span className="truncate text-fg-editor">{o.symbol} · {o.direction} {o.quantity}</span>
                {o.status === 'pending' && o.permit_id ? (
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => onApproveQuantOrder(o.id, o.permit_id!)}
                    className="rounded bg-task-active/15 px-1.5 py-0.5 text-[9.5px] text-task-active hover:bg-task-active/25 cursor-pointer"
                  >
                    Approve
                  </button>
                ) : (
                  <span className="text-[10px] text-task-blocked">{o.status}</span>
                )}
              </div>
            ))}
          </div>
        )}
        {positions.length > 0 && (
          <div className="space-y-1">
            <div className="px-1 text-[10px] font-semibold uppercase tracking-wider text-fg-subtle">Positions</div>
            {positions.slice(0, 6).map((p, i) => (
              <div
                key={`${p.symbol}-${p.direction}-${i}`}
                role="group"
                aria-label={`${p.symbol} ${p.direction} position`}
                tabIndex={0}
                onKeyDown={openMenuFromKeyboard}
                onContextMenu={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  contextMenuService.open(event.clientX, event.clientY, [
                    { id: 'copy-symbol', label: 'Copy Symbol', execute: copyValue(p.symbol) },
                  ], p, event.currentTarget);
                }}
                className="flex items-center justify-between rounded-md border border-border-subtle bg-surface-2/30 px-2.5 py-1.5 font-mono text-[10.5px]"
              >
                <span className="text-fg-editor">{p.symbol} ({p.direction})</span>
                <span className="text-fg-muted">{p.quantity}</span>
              </div>
            ))}
          </div>
        )}
        {orders.length === 0 && positions.length === 0 && (
          <Card><p className="text-[11px] text-fg-muted">No active orders or open positions.</p></Card>
        )}
        <button
          type="button"
          onClick={() => onOpenTab?.('risk_audit', undefined, 'Risk Audit', 'split')}
          className="flex w-full items-center justify-center gap-1.5 rounded-md border border-border-default bg-surface-2/50 py-1.5 text-[11px] text-fg-editor hover:bg-surface-2 cursor-pointer"
        >
          <ShieldAlert className="size-3.5" /> Open Risk Audit in Split
        </button>
      </div>
    );
  }

  // ── BOT MODE: ACTIVITY (Triage & Needs You) ──
  if (tabId === 'bot_activity') {
    return (
      <div className="space-y-2.5">
        <HeaderBar title={`Bot Activity (${botItems.length})`} subtitle="NEEDS YOU & TRIAGE" />
        {isWaitingForScope ? (
          <Card><p className="text-[11px] text-fg-muted">Loading bot triage…</p></Card>
        ) : botItems.length === 0 ? (
          <Card><p className="text-[11px] text-fg-muted">No pending bot items or approvals.</p></Card>
        ) : (
          <div className="space-y-1.5">
            {botItems.slice(0, 12).map((item) => (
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
                      execute: () => { if (item.persona_id) onOpenTab?.('bots', `custos://bots?persona=${encodeURIComponent(item.persona_id)}`, item.title || 'Bot'); },
                    },
                    { id: 'copy-item-id', label: 'Copy Activity ID', separatorBefore: true, execute: copyValue(item.id) },
                  ], item, event.currentTarget);
                }}
                className="rounded-md border border-border-subtle bg-surface-2/30 p-2 text-[11px] space-y-1.5"
              >
                <div className="font-medium text-fg-editor line-clamp-2">{item.title || item.summary || item.id}</div>
                {item.ask_questions?.[0] ? (
                  <div className="space-y-1">
                    <div className="text-[10.5px] text-fg-muted">{item.ask_questions[0].prompt}</div>
                    <div className="flex flex-wrap gap-1">
                      {(item.ask_questions[0].options || []).map((opt: any) => (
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
                ) : (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => onResolveBotItem(item.id, item.bucket === 'up_next' ? 'start' : 'accept')}
                      className="rounded bg-task-active/15 px-2 py-0.5 text-[10px] text-task-active hover:bg-task-active/25 cursor-pointer"
                      title={item.bucket === 'up_next' ? 'Start' : 'Approve'}
                    >
                      {item.bucket === 'up_next' ? 'Start' : 'Approve'}
                    </button>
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
            ))}
          </div>
        )}
      </div>
    );
  }

  return null;
};
