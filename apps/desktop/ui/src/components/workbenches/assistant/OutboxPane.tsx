import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Check, Copy, Play, RefreshCw, Search, Send, ShieldAlert, Sparkles, X } from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import { useAppContext } from '@/context/AppContext';
import { useMasterListVisibility } from '@/hooks/useSpatialLayout';
import { SecuritySurface } from '@/components/common/SecuritySurface';
import { WorkbenchPane, WorkbenchEmptyState, WorkbenchError } from '@/components/common/WorkbenchPane';
import { OutboxReconcilePanel } from './OutboxReconcilePanel';
import { ArtifactAgentBar } from '@/components/common/ArtifactAgentBar';
import { HumanAgentGuide, useAgentSurfaceSync } from '@/components/common/HumanAgentGuide';
import type { OutboxActionItem } from '@/types/domain';
import type { OrcaTabId } from '../OrcaTabbedContainer';
import { contextMenuService } from '@/components/common/context-menu/ContextMenuService';

import { emitAppEvent } from '@/lib/appEvents';
export interface OutboxPaneProps {
  taskId?: string;
  initialActionId?: string;
  supportedOperations?: string[];
  onShowToast?: (message: string) => void;
  onAskAgent?: (draft: string) => void;
  onOpenTab?: (id: OrcaTabId) => void;
}

export function outboxActions(status: string, operations: string[]) {
  const isPending = ['pending', 'pending_approval'].includes(status);
  return {
    approve: isPending && (operations.includes('outbox.approve') || operations.includes('approve')),
    reject: isPending && (operations.includes('outbox.reject') || operations.includes('reject')),
    dispatch: status === 'approved' && (operations.includes('outbox.dispatch') || operations.includes('dispatch')),
  };
}

/** Detects protocol kind from recipient URI or action identifier */
function detectProtocol(recipient: string, actionType: string): { label: string; tag: string; badgeClass: string } {
  const target = (recipient + ' ' + actionType).toLowerCase();
  if (target.includes('mcp:') || target.includes('__') || target.includes('mcp')) {
    return {
      label: 'MCP Tool',
      tag: 'mcp',
      badgeClass: 'bg-task-active/10 text-task-active border border-task-active/25',
    };
  }
  if (target.includes('a2a:') || target.includes('a2a')) {
    return {
      label: 'A2A Task',
      tag: 'a2a',
      badgeClass: 'bg-task-done/10 text-task-done border border-task-done/25',
    };
  }
  if (target.includes('native') || target.includes('cmd') || target.includes('shell') || target.includes('bash')) {
    return {
      label: 'Native Cmd',
      tag: 'native',
      badgeClass: 'bg-research/10 text-research border border-research/25',
    };
  }
  return {
    label: 'Outbox',
    tag: 'dispatch',
    badgeClass: 'bg-surface-2 text-fg-muted border border-border-subtle',
  };
}

/** Human-readable status badge styling */
function getStatusBadge(status: string): { label: string; className: string } {
  switch (status.toLowerCase()) {
    case 'pending':
    case 'pending_approval':
      return {
        label: 'Pending Approval',
        className: 'bg-task-blocked/15 text-task-blocked border border-task-blocked/30',
      };
    case 'approved':
      return {
        label: 'Approved',
        className: 'bg-task-done/15 text-task-done border border-task-done/30',
      };
    case 'dispatching':
      return {
        label: 'Dispatching…',
        className: 'bg-task-done/15 text-task-done border border-task-done/30 animate-pulse',
      };
    case 'receipted':
      return {
        label: 'Receipted',
        className: 'bg-task-active/15 text-task-active border border-task-active/30',
      };
    case 'uncertain':
      return {
        label: 'Uncertain Delivery',
        className: 'bg-task-blocked/15 text-task-blocked border border-task-blocked/40',
      };
    case 'failed':
      return {
        label: 'Failed',
        className: 'bg-task-failed/15 text-task-failed border border-task-failed/30',
      };
    default:
      return {
        label: status.replace(/_/g, ' '),
        className: 'bg-surface-2 text-fg-muted border border-border-subtle',
      };
  }
}

/** Extracts readable human text from MCP parts, A2A artifacts, or structured payload */
function extractHumanText(rawJson?: string | null): string | null {
  if (!rawJson) return null;
  try {
    const data = JSON.parse(rawJson);
    if (typeof data !== 'object' || data === null) return String(data);

    // A2A artifacts format: { artifacts: [{ parts: [{ text: "..." }] }] }
    if (Array.isArray(data.artifacts)) {
      const parts: string[] = [];
      for (const art of data.artifacts) {
        if (Array.isArray(art.parts)) {
          for (const p of art.parts) {
            if (p && typeof p.text === 'string') parts.push(p.text);
          }
        }
      }
      if (parts.length) return parts.join('\n');
    }

    // Direct message / prompt / content
    if (typeof data.content === 'string') return data.content;
    if (typeof data.message === 'string') return data.message;
    if (typeof data.prompt === 'string') return data.prompt;
    if (typeof data.instruction === 'string') return data.instruction;
    if (typeof data.body === 'string') return data.body;
    if (typeof data.command === 'string') return `$ ${data.command}`;

    // MCP Call parameters
    const params = data.parameters || data.arguments || data.params;
    if (params && typeof params === 'object') {
      const entries = Object.entries(params);
      if (entries.length) {
        return entries.map(([k, v]) => `${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`).join('\n');
      }
    }
  } catch {
    return null;
  }
  return null;
}

export function OutboxPane({ taskId, initialActionId, supportedOperations = [], onShowToast, onAskAgent, onOpenTab }: OutboxPaneProps) {
  const { isInspectorOpen, refreshTasks } = useAppContext();
  const { showList, toggleList } = useMasterListVisibility(isInspectorOpen);
  const [items, setItems] = useState<OutboxActionItem[]>([]);
  const [requestedActionId, setRequestedActionId] = useState(initialActionId || '');
  const [selectedId, setSelectedId] = useState(initialActionId || '');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [acting, setActing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionFailure, setActionFailure] = useState<{ actionId: string; message: string } | null>(null);
  const [unverifiedActionId, setUnverifiedActionId] = useState<string | null>(null);
  const [resumedBanner, setResumedBanner] = useState<{ actionId: string; runId?: string | null; sessionId?: string | null } | null>(null);
  const [viewMode, setViewMode] = useState<'extracted' | 'json'>('extracted');
  const epoch = useRef(0);
  const actionPending = useRef(false);
  const requestedActionIdRef = useRef(initialActionId || '');

  useEffect(() => {
    requestedActionIdRef.current = initialActionId || '';
    setRequestedActionId(initialActionId || '');
    setSelectedId(initialActionId || '');
  }, [initialActionId]);

  const refresh = useCallback(async () => {
    const current = ++epoch.current;
    setLoading(true);
    try {
      const records = await daemonClient.listOutbox(taskId);
      if (current !== epoch.current) return;
      const scoped = taskId ? records.filter(item => item.task_id === taskId) : records;
      setItems(scoped);
      setUnverifiedActionId(null);
      setSelectedId(previous => requestedActionIdRef.current || (scoped.some(item => item.id === previous) ? previous : scoped[0]?.id || ''));
      setError(null);
    } catch (reason) { if (current === epoch.current) setError(String(reason)); }
    finally { if (current === epoch.current) setLoading(false); }
  }, [taskId]);

  useEffect(() => {
    void refresh();
    const unsub = daemonClient.subscribeGlobalEvents((ev) => {
      if (ev.type === 'outbox_updated') void refresh();
    });
    return () => { epoch.current++; unsub(); };
  }, [refresh]);

  useAgentSurfaceSync(refresh);

  const active = items.find(item => item.id === selectedId);
  const requestedActionMissing = Boolean(requestedActionId && !loading && !error && !items.some((item) => item.id === requestedActionId));
  const selectAction = (id: string) => { requestedActionIdRef.current = ''; setRequestedActionId(''); setSelectedId(id); };
  const filtered = items.filter(item => (item.title + ' ' + item.recipient + ' ' + item.status).toLowerCase().includes(query.toLowerCase()));
  const actionStatus = unverifiedActionId === active?.id ? '' : active?.status || '';
  const actions = outboxActions(actionStatus, supportedOperations);
  const canDispatch = outboxActions('approved', supportedOperations).dispatch;
  const canApproveAndExecute = actions.approve && canDispatch;

  const protocol = useMemo(() => {
    if (!active) return { label: 'Outbox', tag: 'dispatch', badgeClass: 'bg-surface-2 text-fg-muted border border-border-subtle' };
    return detectProtocol(active.recipient || '', active.action_type || '');
  }, [active]);

  const rawJson = active?.payload_json || null;
  const humanText = useMemo(() => extractHumanText(rawJson), [rawJson]);
  const formattedJson = useMemo(() => {
    if (!rawJson) return active?.payload_summary || '';
    try { return JSON.stringify(JSON.parse(rawJson), null, 2); }
    catch { return rawJson; }
  }, [rawJson, active?.payload_summary]);

  const notifyDispatchOutcome = (actionItem: OutboxActionItem, dispatchRes: any, chained: boolean) => {
    const resumedRunId = dispatchRes?.resumed_run_id ?? dispatchRes?.resumedRunId ?? null;
    const resumedSessionId = dispatchRes?.resumed_session_id ?? dispatchRes?.resumedSessionId ?? null;
    emitAppEvent('custos:agent-surface-sync', {
      action_id: actionItem.id,
      task_id: actionItem.task_id,
      resumed_run_id: resumedRunId,
      resumed_session_id: resumedSessionId,
    });
    emitAppEvent('custos:workspace-mutated');
    void refreshTasks?.();
    if (resumedRunId || resumedSessionId) {
      setResumedBanner({ actionId: actionItem.id, runId: resumedRunId, sessionId: resumedSessionId });
      onShowToast?.('Action executed — Agent resumed in chat');
    } else {
      onShowToast?.(chained ? 'Action approved and executed.' : 'Dispatch requested. Check the recorded outcome.');
    }
  };

  const act = async (kind: 'approve' | 'reject' | 'dispatch' | 'approve_and_execute') => {
    if (!active || actionPending.current) return;
    if (kind === 'approve_and_execute' ? !canApproveAndExecute : !actions[kind]) return;
    actionPending.current = true; setActing(true); setError(null);
    setActionFailure((previous) => previous?.actionId === active.id ? null : previous);
    try {
      if (kind === 'approve_and_execute') {
        await daemonClient.approveOutbox(active.id, active.payload_digest);
        const dispatchRes = await daemonClient.dispatchOutbox(active.id);
        notifyDispatchOutcome(active, dispatchRes, true);
      } else if (kind === 'approve') {
        await daemonClient.approveOutbox(active.id, active.payload_digest);
        onShowToast?.('Approval recorded.');
        emitAppEvent('custos:agent-surface-sync', { action_id: active.id, task_id: active.task_id });
      } else if (kind === 'reject') {
        await daemonClient.rejectOutbox(active.id);
        onShowToast?.('Action rejected.');
        emitAppEvent('custos:agent-surface-sync', { action_id: active.id, task_id: active.task_id });
      } else {
        const dispatchRes = await daemonClient.dispatchOutbox(active.id);
        notifyDispatchOutcome(active, dispatchRes, false);
      }
      await refresh();
    } catch (reason) {
      setActionFailure({ actionId: active.id, message: reason instanceof Error ? reason.message : String(reason) });
      setUnverifiedActionId(active.id);
      await refresh();
    } finally { actionPending.current = false; setActing(false); }
  };

  const copyPayload = async () => {
    const content = rawJson || active?.payload_summary || '';
    if (!content) return;
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is unavailable');
      await navigator.clipboard.writeText(content);
      onShowToast?.('Payload copied to clipboard.');
    } catch (reason) {
      onShowToast?.(`Could not copy payload: ${reason instanceof Error ? reason.message : String(reason)}`);
    }
  };

  return <WorkbenchPane toolbar={<>
    <span className="wb-meta">{items.length} recorded actions{taskId ? ' · selected Task' : ''}</span>
    <button type="button" onClick={toggleList} aria-label={showList ? 'Hide outbox list' : 'Show outbox list'} className="rounded border border-border-subtle bg-surface-2 px-1.5 py-0.5 text-[10px] text-fg-muted hover:text-fg-editor cursor-pointer">
      {showList ? 'Hide List' : 'List'}
    </button>
    <span className="wb-toolbar-spacer" />
    <button type="button" className="wb-icon-button" title="Refresh" aria-label="Refresh outbox" disabled={loading || acting} onClick={() => void refresh()}><RefreshCw size={14} className={loading ? 'animate-spin' : ''} /></button>
  </>}>
    <WorkbenchError message={error} onRetry={() => void refresh()} />
    <div className="wb-split flex flex-1 min-h-0">
      {showList && <aside className="wb-master min-h-0 flex flex-col border-r border-border-subtle">
        <label className="wb-search"><Search size={13} aria-hidden="true" /><input aria-label="Find an outbox action" placeholder="Find an action…" value={query} onChange={event => setQuery(event.target.value)} /></label>
        <nav aria-label="Outbox actions" className="flex-1 overflow-auto">
          {loading && !items.length ? <WorkbenchEmptyState title="Loading outbox…" busy /> : error && !items.length ? <WorkbenchEmptyState title="Outbox unavailable" description="The recorded actions could not be loaded. Retry to check the daemon." /> : !filtered.length ? <WorkbenchEmptyState title={query ? 'No matching actions' : 'No recorded actions'} /> : filtered.map(item => {
            const proto = detectProtocol(item.recipient || '', item.action_type || '');
            const statusInfo = getStatusBadge(item.status);
            return (
              <div className={'wb-source-row ' + (selectedId === item.id ? 'is-selected' : '')} key={item.id} onContextMenu={event => {
                event.preventDefault(); event.stopPropagation();
                contextMenuService.open(event.clientX, event.clientY, [
                  { id: 'inspect-outbox-action', label: 'Inspect Action', execute: () => selectAction(item.id) },
                  { id: 'copy-outbox-id', label: 'Copy Action ID', separatorBefore: true, execute: async () => {
                    if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is unavailable');
                    await navigator.clipboard.writeText(item.id);
                  } },
                ], item, event.currentTarget);
              }}>
                <button type="button" disabled={acting} aria-current={selectedId === item.id ? 'true' : undefined} onClick={() => selectAction(item.id)} onKeyDown={event => {
                  if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return;
                  event.preventDefault(); const rect = event.currentTarget.getBoundingClientRect();
                  contextMenuService.open(rect.left, rect.bottom, [
                    { id: 'inspect-outbox-action', label: 'Inspect Action', execute: () => selectAction(item.id) },
                    { id: 'copy-outbox-id', label: 'Copy Action ID', separatorBefore: true, execute: async () => {
                      if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is unavailable');
                      await navigator.clipboard.writeText(item.id);
                    } },
                  ], item, event.currentTarget);
                }}>
                  <div className="flex items-center gap-1.5 w-full">
                    <span className={`font-mono text-[9px] px-1 py-0.5 rounded uppercase tracking-wider font-medium ${proto.badgeClass}`}>{proto.label}</span>
                    <span className="truncate flex-1 text-left font-medium">{item.title || item.action_type}</span>
                  </div>
                  <small className="flex items-center gap-1.5 mt-0.5">
                    <span className={`text-[10px] px-1 py-0.5 rounded font-mono ${statusInfo.className}`}>
                      {statusInfo.label}
                    </span>
                    {item.created_at ? <span className="text-fg-subtle truncate">· {new Date(item.created_at).toLocaleTimeString()}</span> : null}
                  </small>
                </button>
              </div>
            );
          })}
        </nav>
      </aside>}
      <main className="min-w-0 min-h-0 flex-1 overflow-auto">
        {requestedActionMissing ? <WorkbenchEmptyState title="Outbox action unavailable" description="This action is not present in the linked task’s Outbox. Refresh the Outbox or open an available action from the list." /> : active ? <article className="wb-document select-text">
          {(actions.approve || actions.reject || actions.dispatch) && (
            <div className="mb-3">
              <SecuritySurface
                title={active.title || active.action_type}
                subtitle={active.recipient || undefined}
                badge="OUTBOX APPROVAL"
                pending={acting}
                pendingLabel="Submitting outbox decision…"
              >
                <div className="flex flex-wrap items-center gap-2">
                  {canApproveAndExecute && (
                    <button
                      type="button"
                      className="inline-flex items-center gap-1.5 rounded-md bg-task-active px-3 py-1.5 text-xs font-semibold text-on-accent hover:opacity-90 disabled:opacity-45 disabled:cursor-not-allowed transition shadow-xs"
                      disabled={acting}
                      onClick={() => void act('approve_and_execute')}
                    >
                      <Play size={12} />
                      Approve &amp; Execute
                    </button>
                  )}
                  {actions.approve && (
                    <button
                      type="button"
                      className="canvas-open-button bg-task-active/20 text-task-active border-task-active/30 hover:bg-task-active/30 hover:border-task-active/50"
                      disabled={acting}
                      onClick={() => void act('approve')}
                    >
                      <Check size={12} />
                      {canApproveAndExecute ? 'Approve Only' : 'Approve Action'}
                    </button>
                  )}
                  {actions.reject && (
                    <button
                      type="button"
                      className="canvas-open-button bg-task-failed/15 text-task-failed border-task-failed/30 hover:bg-task-failed/25 hover:border-task-failed/50"
                      disabled={acting}
                      onClick={() => void act('reject')}
                    >
                      <X size={12} />
                      Reject Action
                    </button>
                  )}
                  {actions.dispatch && (
                    <button
                      type="button"
                      className="canvas-open-button bg-task-done/20 text-task-done border-task-done/30 hover:bg-task-done/30 hover:border-task-done/50"
                      disabled={acting}
                      onClick={() => void act('dispatch')}
                    >
                      <Send size={12} />
                      Dispatch Action
                    </button>
                  )}
                </div>
              </SecuritySurface>
            </div>
          )}
          {resumedBanner?.actionId === active.id && (
            <div role="status" className="flex items-center gap-2 p-2.5 mb-3 rounded border border-task-done/35 bg-task-done/10 text-task-done text-xs">
              <Sparkles size={14} className="shrink-0" />
              <span>Action executed — Agent resumed in chat</span>
            </div>
          )}
          <div className="flex items-center gap-2 mb-1.5">
            <span className={`font-mono text-[10px] px-2 py-0.5 rounded font-medium uppercase tracking-wide ${protocol.badgeClass}`}>
              {protocol.label}
            </span>
            <span className={`font-mono text-[10px] px-2 py-0.5 rounded font-medium ${getStatusBadge(active.status).className}`}>
              {getStatusBadge(active.status).label}
            </span>
          </div>
          {!(actions.approve || actions.reject || actions.dispatch) && (
            <h1>{active.title || active.action_type}</h1>
          )}

          <ArtifactAgentBar
            title="Outbox Guard & Revision"
            sourceTabId="outbox"
            className="my-3"
            delegatePersonaId="inbox-drafter"
            delegatePrompt={`Review and polish Outbox action "${active.title || active.action_type}" (${active.id}) for recipient "${active.recipient || 'unspecified'}".`}
            onAskAgent={onAskAgent}
            onNavigate={onOpenTab}
            onShowToast={onShowToast}
            steerActions={[
              ...(active.status === 'failed' || active.status === 'uncertain' || active.error_message
                ? [
                    {
                      id: 'diagnose-outbox-error',
                      label: 'Diagnose Delivery Failure',
                      prompt: `Diagnose this Outbox action failure (${active.id}):\n- Target: ${active.recipient || 'unspecified'}\n- Status: ${active.status}\n- Error: ${active.error_message || 'unacknowledged'}\nInspect payload and suggest a safe recovery or corrected draft.`,
                    },
                  ]
                : []),
              {
                id: 'revise-outbox-payload',
                label: 'Revise Draft in Split',
                prompt: `Revise Outbox action "${active.title || active.action_type}" (${active.id}) for recipient \`${active.recipient || 'sandbox://draft_review'}\` and save an updated draft via \`save_draft\` before re-queuing:\n\n\`\`\`\n${humanText || formattedJson}\n\`\`\``,
              },
            ]}
          />

          {actionFailure?.actionId === active.id && (
            <div role="alert" className="my-3 flex items-start gap-2 rounded border border-task-blocked/30 bg-task-blocked/10 p-3 text-xs text-task-blocked">
              <ShieldAlert size={16} className="mt-0.5 shrink-0" />
              <div>
                <strong>Could not confirm the action</strong>
                <p>{actionFailure.message}</p>
              </div>
            </div>
          )}

          {active.status === 'uncertain' && (
            <div className="flex items-start gap-2 p-3 my-3 rounded border border-task-blocked/30 bg-task-blocked/10 text-task-blocked text-xs">
              <ShieldAlert size={16} className="shrink-0 mt-0.5 text-task-blocked" />
              <div>
                <strong>Uncertain Delivery:</strong> Delivery has not been confirmed. Reconcile the existing attempt before sending again. Blind re-dispatch is forbidden.
                {active.error_message && <p className="mt-1 break-words">Observed: {active.error_message}</p>}
              </div>
            </div>
          )}

          {(active.status === 'failed' || (active.error_message && active.status !== 'uncertain')) && (
            <div className="flex items-start gap-2 p-3 my-3 rounded border border-task-failed/30 bg-task-failed/10 text-task-failed text-xs">
              <AlertTriangle size={16} className="shrink-0 mt-0.5 text-task-failed" />
              <div>
                <strong>Execution Failure:</strong> {active.error_message || 'The external target rejected or failed to acknowledge execution.'}
              </div>
            </div>
          )}

          <section>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <h2>Recorded Payload</h2>
              <div className="flex items-center gap-1.5">
                {onOpenTab && (() => {
                  const raw = active.payload_json || active.payloadJson;
                  if (!raw) return null;
                  let draftId = '';
                  try {
                    const parsed = JSON.parse(raw) as Record<string, unknown>;
                    if (parsed && typeof parsed.draft_id === 'string') draftId = parsed.draft_id;
                  } catch {
                    draftId = '';
                  }
                  if (!draftId) return null;
                  return (
                    <button
                      type="button"
                      className="canvas-open-button"
                      onClick={() => {
                        onOpenTab('drafts');
                        onAskAgent?.(`Revise linked Draft ${draftId} ("${active.title || active.action_type}") currently queued in Outbox.`);
                      }}
                    >
                      Open Draft in Split
                    </button>
                  );
                })()}
                {humanText && (
                  <div className="wb-segmented" role="group" aria-label="Payload format">
                    <button type="button" aria-pressed={viewMode === 'extracted'} onClick={() => setViewMode('extracted')}>Readable</button>
                    <button type="button" aria-pressed={viewMode === 'json'} onClick={() => setViewMode('json')}>JSON</button>
                  </div>
                )}
                <button
                  type="button"
                  className="wb-icon-button"
                  title={rawJson || active.payload_summary ? 'Copy payload' : 'No recorded payload to copy'}
                  aria-label="Copy payload"
                  disabled={!rawJson && !active.payload_summary}
                  onClick={() => void copyPayload()}
                >
                  <Copy size={12} />
                </button>
              </div>
            </div>

            {viewMode === 'extracted' && humanText ? (
              <div className="p-3 rounded bg-surface-1 border border-border-subtle font-mono text-xs whitespace-pre-wrap leading-relaxed text-fg-default">
                {humanText}
              </div>
            ) : (
              <pre className="p-3 rounded bg-surface-1 border border-border-subtle font-mono text-xs overflow-auto max-h-72 whitespace-pre text-fg-muted">
                {formattedJson || 'Payload contents were not recorded.'}
              </pre>
            )}
          </section>

          <section>
            <h2>Delivery Details</h2>
            <dl className="wb-property-list">
              <dt>Recipient</dt><dd className="font-mono">{active.recipient || 'Not recorded'}</dd>
              <dt>Task</dt><dd className="font-mono">{active.task_id || 'Not recorded'}</dd>
              <dt>Payload digest</dt><dd className="font-mono">{active.payload_digest || 'Not recorded'}</dd>
              <dt>Permit</dt><dd className="font-mono">{active.permit_id || 'Not recorded'}</dd>
              <dt>Receipt</dt><dd className="font-mono">{active.receipt_id || 'No receipt recorded'}</dd>
            </dl>
          </section>

          {active.status === 'uncertain' && (
            <OutboxReconcilePanel actionId={active.id} onReconciled={refresh} onShowToast={onShowToast} />
          )}

          {!actions.approve && !actions.dispatch && (
            <p className="wb-meta">This view shows the stored action and receipt. Available controls follow the daemon's supported operations and the action's current state.</p>
          )}
        </article> : (
          <HumanAgentGuide
            stage="Copilot · Step 2 · Outbound Security Gate"
            title="Governed Outbox & Delivery Receipts"
            summary="Every external message, MCP write call, or A2A dispatch stops here first until you verify its exact payload digest."
            humanRole="Inspect the exact payload, click 'Approve Action' to sign a permit, then click 'Dispatch Action' and verify the delivery receipt."
            agentRole="Agents cannot send external side-effects directly — any outbound action requested by an Agent or queued from Drafts lands here as Pending Approval."
            primaryAction={
              onOpenTab ? (
                <button type="button" onClick={() => onOpenTab('drafts')} className="canvas-open-button">
                  <Send size={12} />
                  <span>Compose in Drafts</span>
                </button>
              ) : undefined
            }
          />
        )}
      </main>
    </div>
  </WorkbenchPane>;
}
