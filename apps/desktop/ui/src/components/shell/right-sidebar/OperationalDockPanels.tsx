import React, { useState } from 'react';
import { Check, ChevronDown, ChevronUp, FileText, KeyRound, ShieldAlert, Trash2, X } from 'lucide-react';
import { useGovernance } from '@/context/GovernanceContext';
import { daemonClient } from '@/api/daemon_client';
import { contextMenuService } from '@/components/common/context-menu/ContextMenuService';
import type { ExecutionWorkspace, OutboxActionItem, Task } from '@/types/domain';
import type { Session } from '@/types';
import type { DockOpenTabFn } from '../RightSidebarDockPanels';
import { DockCard as Card, DockHeaderBar, DockSection, copyValue, openMenuFromKeyboard } from './DockPrimitives';
import { BotCompanionPanel } from './BotCompanionPanel';

type QuantOrder = { id: string; symbol: string; direction: string; quantity: number; status: string; permit_id?: string; task_id?: string };
type QuantPosition = { symbol: string; direction: string; quantity: number; unrealized_pnl?: number };
type BotItem = { id: string; title?: string; summary?: string; bucket?: string; status?: string; persona_id?: string; ask_questions?: any[]; source_ref?: { source_kind: string; source_id: string } };
type PendingHookItem = { request_id: string; tool_name: string; tool_input?: Record<string, unknown>; cwd?: string | null };
type MemoryProposalItem = { proposal_id: string; subject: string; predicate: string; object: string; confidence: number; status: string };
type MemoryFactItem = { id: string; subject: string; predicate: string; object: string; confidence: number };
type AuthorityGrantItem = { id: string; capability: string; grantee: string; task_id: string };

export interface OperationalDockPanelsProps {
  tabId: 'inbox' | 'vault' | 'live_risk' | 'bot_activity';
  inspectedTabUrl?: string;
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
  onApproveQuantOrder: (orderId: string, permitId: string, orderTaskId?: string) => void;
  onTriggerQuantKillSwitch?: () => void;
  onResolveBotItem: (id: string, resolution: 'accept' | 'dismiss' | 'start' | 'answer', selectedOptions?: string[]) => void;
  onResolveHookPermission?: (requestId: string, allow: boolean) => void;
  onResolveMemoryProposal?: (proposalId: string, accept: boolean) => void;
  onDeleteMemoryFact?: (id: string) => void;
  onRevokeAuthorityGrant?: (id: string) => void;
}

export const OperationalDockPanels: React.FC<OperationalDockPanelsProps> = (props) => {
  const {
    tabId, inspectedTabUrl, activeTask, activeWorkspace, activeSession, onOpenTab, loading, hasCurrentData = true, refresh, outbox, notes, drafts,
    pendingHooks = [], memoryProposals = [], memoryFacts = [], authorityGrants = [],
    orders, positions, botItems, onApproveOutbox, onRejectOutbox, onDispatchOutbox,
    onApproveQuantOrder, onTriggerQuantKillSwitch, onResolveBotItem, onResolveHookPermission, onResolveMemoryProposal, onDeleteMemoryFact, onRevokeAuthorityGrant,
  } = props;
  const isWaitingForScope = loading && !hasCurrentData;
  const HeaderBar = ({ title, subtitle }: { title: string; subtitle?: string }) => (
    <DockHeaderBar title={title} subtitle={subtitle} loading={loading} onRefresh={() => { void refresh(); }} />
  );
  const { createGrant } = useGovernance();
  const [expandedHookId, setExpandedHookId] = useState<string | null>(null);
  const openOutboxAction = (item: OutboxActionItem, placement: 'primary' | 'split' = 'primary') => {
    const taskSuffix = item.task_id ? `&task=${encodeURIComponent(item.task_id)}` : '';
    const url = `custos://outbox?action=${encodeURIComponent(item.id)}${taskSuffix}`;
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
    const actionableOutbox = outbox.filter((item) => item.status === 'pending_approval' || item.status === 'pending' || item.status === 'approved');
    const totalCount = pendingHooks.length + uniqueBotItems.length + actionableOutbox.length + memoryProposals.length;
    return (
      <div className="space-y-2.5">
        <HeaderBar
          title={totalCount > 0 ? `${totalCount} pending` : 'Approvals'}
          subtitle={activeTask?.title || 'Outbox & memory'}
        />
        {isWaitingForScope ? (
          <Card><p>Loading approvals…</p></Card>
        ) : totalCount === 0 ? (
          <Card><p>All caught up — no pending approvals or actions.</p></Card>
        ) : (
          <div className="space-y-2.5">
            {pendingHooks.length > 0 && (
              <div className="space-y-1.5">
                <div className="px-1 text-[10px] font-semibold uppercase tracking-wider text-task-blocked">
                  Held Tool Permissions ({pendingHooks.length})
                </div>
                {pendingHooks.map((hk) => {
                  const isHookExpanded = expandedHookId === hk.request_id;
                  return (
                  <div key={hk.request_id} className="rounded-md border border-task-blocked/30 bg-task-blocked/10 p-2 text-[11px] space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-semibold text-fg-editor truncate">{hk.tool_name}</span>
                      {hk.tool_input && (
                        <button
                          type="button"
                          onClick={() => setExpandedHookId(isHookExpanded ? null : hk.request_id)}
                          className="shrink-0 inline-flex items-center gap-0.5 text-[10px] text-fg-muted hover:text-fg-editor cursor-pointer"
                        >
                          {isHookExpanded ? 'Less' : 'Inspect'}
                          {isHookExpanded ? <ChevronUp className="size-3" /> : <ChevronDown className="size-3" />}
                        </button>
                      )}
                    </div>
                    {hk.cwd && <div className="truncate font-mono text-[9.5px] text-fg-muted">{hk.cwd}</div>}
                    {hk.tool_input && (
                      <pre className={`${isHookExpanded ? 'max-h-56 overflow-auto' : 'max-h-14 overflow-hidden'} text-[9.5px] font-mono text-fg-muted whitespace-pre-wrap select-text`}>
                        {JSON.stringify(hk.tool_input, null, isHookExpanded ? 2 : 0)}
                      </pre>
                    )}
                    <div className="flex flex-wrap items-center gap-1.5">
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
                        onClick={() => {
                          void createGrant({
                            grantee: 'copilot',
                            capability: `tool:${hk.tool_name}`,
                            constraints: hk.cwd ? { target: hk.cwd } : {},
                            ttl_seconds: 7 * 86400,
                          }).then(() => onResolveHookPermission?.(hk.request_id, true));
                        }}
                        className="inline-flex items-center gap-1 rounded border border-border-subtle bg-surface-2 px-2 py-0.5 text-[10px] text-fg-editor hover:bg-surface-3 cursor-pointer"
                        title="Allow this tool in current scope for 7 days"
                      >
                        <KeyRound className="size-3" /> Allow 7d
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
                  );
                })}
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

            {actionableOutbox.length > 0 && (
              <div className="space-y-1.5">
                <div className="px-1 text-[10px] font-semibold uppercase tracking-wider text-fg-subtle">
                  Outbox Actions ({actionableOutbox.length})
                </div>
                {actionableOutbox.slice(0, 8).map((item) => {
                  const cleanTitle = (item.title || '').replace(/^Outbox:\s*act_[a-zA-Z0-9_-]+$/i, 'External action') || 'External action';
                  return (
                  <div
                    key={item.id}
                    role="group"
                    aria-label={`Outbox action: ${cleanTitle}`}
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
                      <span className="truncate font-medium text-fg-editor">{cleanTitle}</span>
                      <span className="shrink-0 font-mono text-[9.5px] text-task-blocked">{item.status.replace(/_/g, ' ')}</span>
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
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  // ── COPILOT: VAULT (Notes + Drafts + Personal Memory + Grants) ──
  if (tabId === 'vault') {
    const vaultTotal = notes.length + drafts.length + memoryFacts.length + authorityGrants.length;
    return (
      <div className="space-y-2.5">
        <HeaderBar
          title={vaultTotal > 0 ? `${vaultTotal} saved items` : 'Vault'}
          subtitle="Notes · Drafts · Memory"
        />
        {isWaitingForScope ? (
          <Card><p>Loading personal vault…</p></Card>
        ) : vaultTotal === 0 ? (
          <Card><p>No notes, drafts, memory facts, or active grants yet.</p></Card>
        ) : (
          <div className="space-y-2">
            {notes.length > 0 && (
              <DockSection title="Notes" count={notes.length}>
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
                        {
                          id: 'delete-note',
                          label: 'Delete Note',
                          danger: true,
                          separatorBefore: true,
                          execute: async () => {
                            await daemonClient.deleteNote(n.id);
                            window.dispatchEvent(new CustomEvent('custos:workspace-mutated'));
                          },
                        },
                      ], n, event.currentTarget);
                    }}
                    className="flex h-7 w-full items-center gap-1.5 rounded-md px-2 text-left text-[11px] hover:bg-surface-2 transition cursor-pointer"
                  >
                    <FileText className="size-3.5 shrink-0 text-task-done" />
                    <span className="truncate text-fg-editor">{n.title || 'Untitled note'}</span>
                  </button>
                ))}
              </DockSection>
            )}
            {drafts.length > 0 && (
              <DockSection title="Drafts" count={drafts.length}>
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
                        {
                          id: 'delete-draft',
                          label: 'Delete Draft',
                          danger: true,
                          separatorBefore: true,
                          execute: async () => {
                            await daemonClient.deleteDraft(d.id);
                            window.dispatchEvent(new CustomEvent('custos:workspace-mutated'));
                          },
                        },
                      ], d, event.currentTarget);
                    }}
                    className="flex h-7 w-full items-center justify-between gap-2 rounded-md px-2 text-left text-[11px] hover:bg-surface-2 transition cursor-pointer"
                  >
                    <span className="truncate text-fg-editor">{d.title || 'Untitled draft'}</span>
                    <span className="shrink-0 font-mono text-[9.5px] text-fg-subtle">{d.kind || 'draft'}</span>
                  </button>
                ))}
              </DockSection>
            )}

            {memoryFacts.length > 0 && (
              <DockSection title="Personal Memory" count={memoryFacts.length}>
                {memoryFacts.slice(0, 10).map((f) => (
                  <div key={f.id} className="group flex items-start justify-between gap-2 rounded-md px-2 py-1 text-[11px] hover:bg-surface-2/70 transition">
                    <span className="text-fg-editor min-w-0">
                      <span className="font-mono text-[10px] text-fg-muted">{f.subject}</span> · {f.predicate}: <strong>{f.object}</strong>
                    </span>
                    <button
                      type="button"
                      title="Delete memory fact"
                      disabled={loading}
                      onClick={() => onDeleteMemoryFact?.(f.id)}
                      className="rounded p-0.5 text-fg-subtle opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:text-task-failed transition cursor-pointer shrink-0"
                    >
                      <Trash2 className="size-3" />
                    </button>
                  </div>
                ))}
              </DockSection>
            )}

            {authorityGrants.length > 0 && (
              <DockSection title="Active Grants" count={authorityGrants.length}>
                {authorityGrants.map((g) => (
                  <div key={g.id} className="group flex items-center justify-between gap-2 rounded-md px-2 py-1 text-[11px] hover:bg-surface-2/70 transition">
                    <div className="min-w-0">
                      <div className="font-mono text-[10.5px] text-fg-editor truncate">{g.capability}</div>
                      <div className="font-mono text-[9.5px] text-fg-subtle truncate">{g.grantee}</div>
                    </div>
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => onRevokeAuthorityGrant?.(g.id)}
                      className="rounded border border-task-failed/30 bg-task-failed/10 px-1.5 py-0.5 text-[10px] text-task-failed opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-task-failed/20 transition cursor-pointer shrink-0"
                    >
                      Revoke
                    </button>
                  </div>
                ))}
              </DockSection>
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
        <HeaderBar
          title={orders.length > 0 || positions.length > 0 ? `${orders.length} ord · ${positions.length} pos` : 'Live Risk'}
          subtitle={activeTask?.title || activeWorkspace?.name || 'Orders & positions'}
        />
        {orders.length > 0 && (
          <DockSection title="Orders" count={orders.length}>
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
                className="flex h-7 items-center justify-between gap-2 rounded-md px-2 text-[11px] font-mono hover:bg-surface-2 transition"
              >
                <span className="truncate text-fg-editor">{o.symbol} · {o.direction} {o.quantity}</span>
                {o.status === 'pending' && o.permit_id ? (
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => onApproveQuantOrder(o.id, o.permit_id!, o.task_id)}
                    className="rounded bg-task-active/15 px-1.5 py-0.5 text-[9.5px] text-task-active hover:bg-task-active/25 cursor-pointer"
                  >
                    Approve
                  </button>
                ) : (
                  <span className="text-[10px] text-task-blocked">{o.status}</span>
                )}
              </div>
            ))}
          </DockSection>
        )}
        {positions.length > 0 && (
          <DockSection title="Positions" count={positions.length}>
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
                className="flex h-7 items-center justify-between rounded-md px-2 font-mono text-[10.5px] hover:bg-surface-2 transition"
              >
                <span className="text-fg-editor">{p.symbol} ({p.direction})</span>
                <span className="text-fg-muted">{p.quantity}</span>
              </div>
            ))}
          </DockSection>
        )}
        {orders.length === 0 && positions.length === 0 && (
          <Card><p>No active orders or open positions.</p></Card>
        )}
        {onTriggerQuantKillSwitch && (
          <button
            type="button"
            disabled={loading}
            onClick={onTriggerQuantKillSwitch}
            className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-task-failed/30 bg-task-failed/10 px-2.5 py-1.5 text-[11px] font-medium text-task-failed hover:bg-task-failed/20 transition cursor-pointer disabled:opacity-50"
            title="Halt active strategy orders and arm emergency risk circuit breaker"
          >
            <ShieldAlert className="size-3.5" />
            <span>Emergency Kill-Switch</span>
          </button>
        )}
      </div>
    );
  }

  // ── BOT MODE: ACTIVITY & INLINE SETTINGS DRILL-IN (Orca Companion) ──
  if (tabId === 'bot_activity') {
    return (
      <BotCompanionPanel
        inspectedTabUrl={inspectedTabUrl}
        botItems={botItems}
        isWaitingForScope={isWaitingForScope}
        loading={loading}
        onRefresh={() => { void refresh(); }}
        onResolveBotItem={onResolveBotItem}
        onOpenTab={onOpenTab}
      />
    );
  }

  return null;
};
