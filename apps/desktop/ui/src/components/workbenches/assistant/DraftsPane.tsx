import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { FileText, Lock, CheckCircle2, Trash2, Copy, Plus, Send } from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import { buildBossRoomRoute } from '@/architecture/bossNavigation';
import { agentMutationStore, useAgentMutationStore } from '@/context/app/agentMutationStore';
import { useAppContext } from '@/context/AppContext';
import { useMasterListVisibility } from '@/hooks/useSpatialLayout';
import type { AssistantDraft } from '@/types/domain';
import type { OrcaTabId } from '@/components/workbenches/OrcaTabbedContainer';
import { contextMenuService } from '@/components/common/context-menu/ContextMenuService';
import { PaneHeader } from '@/components/common/PaneHeader';
import { ArtifactAgentBar } from '@/components/common/ArtifactAgentBar';
import { HumanAgentGuide, useAgentSurfaceSync } from '@/components/common/HumanAgentGuide';
import { RedlineDiffView } from '@/components/common/RedlineDiffView';
import { SpatialPinPopover } from '@/components/common/SpatialPinPopover';

// Unsaved buffers survive tab/lens navigation for the lifetime of the desktop session.
const draftEdits = new Map<string, { title: string; content: string; kind?: string; recipient?: string }>();

export interface DraftsPaneProps {
  taskId?: string;
  sessionId?: string;
  initialDraftId?: string;
  onShowToast?: (msg: string) => void;
  onAskAgent?: (draft: string) => void;
  onOpenTab?: (id: OrcaTabId) => void;
}

export const DraftsPane: React.FC<DraftsPaneProps> = ({
  taskId,
  sessionId,
  initialDraftId,
  onShowToast,
  onAskAgent,
  onOpenTab,
}) => {
  const { isInspectorOpen } = useAppContext();
  const navigate = useNavigate();
  const mutationSnap = useAgentMutationStore();
  const draftActor = mutationSnap.mutations['assistant:drafts']?.actor;
  const { showList, toggleList } = useMasterListVisibility(isInspectorOpen);
  const [pinAnchor, setPinAnchor] = useState<{ top: number; left: number; quote: string; sectionLabel?: string } | null>(null);
  const [drafts, setDrafts] = useState<AssistantDraft[]>([]);
  const [selectedDraftId, setSelectedDraftId] = useState<string | null>(initialDraftId || null);
  useEffect(() => {
    if (initialDraftId) setSelectedDraftId(initialDraftId);
  }, [initialDraftId]);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [editingContent, setEditingContent] = useState<string>('');
  const [editingTitle, setEditingTitle] = useState<string>('');
  const [editingKind, setEditingKind] = useState<string>('email');
  const [editingRecipient, setEditingRecipient] = useState<string>('');
  const [mcpToolUris, setMcpToolUris] = useState<string[]>([]);
  const [mcpToolsError, setMcpToolsError] = useState<string | null>(null);
  const [saving, setSaving] = useState<boolean>(false);

  const loadEpoch = useRef(0);
  const loadDrafts = useCallback(async () => {
    const epoch = ++loadEpoch.current;
    setLoading(true);
    setLoadError(null);
    try {
      const list = await daemonClient.listDrafts(sessionId, taskId);
      if (epoch !== loadEpoch.current) return;
      const effective = list && list.length > 0 ? list : [];
      setDrafts(effective);
      setSelectedDraftId((prev) => (prev && effective.some((d) => d.id === prev) ? prev : initialDraftId || effective[0]?.id || null));
    } catch (err: unknown) {
      if (epoch === loadEpoch.current) {
        setLoadError(err instanceof Error ? err.message : String(err));
        setDrafts([]);
        setSelectedDraftId(null);
      }
    } finally {
      if (epoch === loadEpoch.current) setLoading(false);
    }
  }, [sessionId, taskId, initialDraftId]);

  useEffect(() => {
    void loadDrafts();
    daemonClient
      .listMcpTools()
      .then((res) => {
        const uris = (res.tools ?? [])
          .map((t) =>
            t.server_prefix && t.tool_name
              ? `mcp://${t.server_prefix}/${t.tool_name}`
              : t.name
                ? t.name.includes('__')
                  ? `mcp://${t.name.replace('__', '/')}`
                  : `mcp://${t.name}`
                : t.namespaced_name || ''
          )
          .filter(Boolean);
        setMcpToolUris(uris);
        setMcpToolsError(null);
      })
      .catch((error: unknown) => setMcpToolsError(error instanceof Error ? error.message : String(error)));
    return () => { loadEpoch.current++; };
  }, [loadDrafts]);
  useAgentSurfaceSync(() => { void loadDrafts(); });

  const activeDraft = selectedDraftId ? drafts.find((d) => d.id === selectedDraftId) : drafts[0];
  const requestedDraftMissing = Boolean(initialDraftId && selectedDraftId === initialDraftId && !loading && !loadError && !drafts.some((draft) => draft.id === initialDraftId));

  useEffect(() => {
    setPinAnchor(null);
    if (activeDraft) {
      const edited = draftEdits.get(activeDraft.id);
      setEditingTitle(edited?.title ?? activeDraft.title);
      setEditingContent(edited?.content ?? activeDraft.content);
      setEditingKind(edited?.kind ?? activeDraft.kind ?? 'email');
      setEditingRecipient(edited?.recipient ?? activeDraft.recipient ?? '');
    }
  }, [activeDraft]);

  const isLocked = Boolean(activeDraft?.payload_lock || activeDraft?.payloadLock);
  const isModified =
    !!activeDraft &&
    (editingTitle !== activeDraft.title ||
      editingContent !== activeDraft.content ||
      editingKind !== (activeDraft.kind || 'email') ||
      editingRecipient !== (activeDraft.recipient ?? ''));
  useEffect(() => {
    if (!isModified) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [isModified]);

  // Local review is separate from outbound authority and queue creation.
  const handlePrimaryAction = async () => {
    if (!activeDraft || saving || loading) return;
    setSaving(true);
    try {
      const updated = await daemonClient.saveDraft({
        ...activeDraft,
        title: editingTitle,
        content: editingContent,
        kind: editingKind,
        recipient: editingRecipient.trim() || undefined,
        status: 'approved',
        payload_lock: 'locked',
      });
      setDrafts((prev) => prev.map((d) => (d.id === updated.id ? updated : d)));

      draftEdits.delete(activeDraft.id);
      onShowToast?.(`Draft "${updated.title}" reviewed and locked. No outbound action was queued.`);
    } catch (err: unknown) {
      onShowToast?.(`Approval failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveDraft = async () => {
    if (!activeDraft || saving || loading) return;
    setSaving(true);
    try {
      // Invariant: Editing payload revokes any prior approval and removes lock
      const shouldRevokeApproval = isModified && activeDraft.status === 'approved';
      const updated = await daemonClient.saveDraft({
        ...activeDraft,
        title: editingTitle,
        content: editingContent,
        kind: editingKind,
        recipient: editingRecipient.trim() || undefined,
        ...(shouldRevokeApproval ? { status: 'draft', payload_lock: undefined } : {}),
      });
      setDrafts((prev) => prev.map((d) => (d.id === updated.id ? updated : d)));
      draftEdits.delete(activeDraft.id);
      onShowToast?.(shouldRevokeApproval ? 'Draft saved. Prior approval revoked due to edits.' : 'Draft saved.');
    } catch (err: unknown) {
      onShowToast?.(`Save failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setSaving(false);
    }
  };

  const handleCreateDraft = async () => {
    if (saving || loading) return;
    const epoch = loadEpoch.current;
    setSaving(true);
    try {
      const created = await daemonClient.saveDraft({
        title: 'New Communication Draft',
        content: '',
        kind: 'email',
        ...(sessionId ? { session_id: sessionId } : {}),
        ...(taskId ? { task_id: taskId } : {}),
      });
      if (epoch !== loadEpoch.current) return;
      setDrafts((prev) => [created, ...prev]);
      setSelectedDraftId(created.id);
      onShowToast?.('Created new draft.');
    } catch (err: unknown) {
      onShowToast?.(`Create failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally { setSaving(false); }
  };

  const handleReviseDraft = async () => {
    if (!activeDraft || saving || loading) return;
    setSaving(true);
    try {
      const created = await daemonClient.saveDraft({
        title: `${editingTitle} (Revision)`,
        content: editingContent,
        kind: editingKind,
        recipient: editingRecipient.trim() || undefined,
        ...(sessionId ? { session_id: sessionId } : {}),
        ...(taskId ? { task_id: taskId } : {}),
      });
      setDrafts((prev) => [created, ...prev]);
      setSelectedDraftId(created.id);
      onShowToast?.('Created editable revision draft.');
    } catch (err: unknown) {
      onShowToast?.(`Revision failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally { setSaving(false); }
  };

  const handleQueueOutbox = async () => {
    if (!activeDraft || saving || loading) return;
    setSaving(true);
    try {
      let current = activeDraft;
      if (isModified && !isLocked) {
        current = await daemonClient.saveDraft({
          ...activeDraft,
          title: editingTitle,
          content: editingContent,
          kind: editingKind,
          recipient: editingRecipient.trim() || undefined,
        });
        setDrafts((prev) => prev.map((d) => (d.id === current.id ? current : d)));
        draftEdits.delete(activeDraft.id);
      }
      const recipient = (editingRecipient || current.recipient || '').trim() || 'sandbox://draft_review';
      const actionType = recipient.startsWith('mcp://') ? 'mcp_call' : `draft:${current.kind}`;
      await daemonClient.createOutbox({
        action_type: actionType,
        recipient,
        task_id: taskId || current.task_id || undefined,
        payload: {
          draft_id: current.id,
          kind: current.kind,
          title: current.title,
          content: current.content,
          recipient,
        },
      });
      onShowToast?.('Queued to Outbox for approval & dispatch.');
      onOpenTab?.('outbox');
    } catch (err: unknown) {
      onShowToast?.(`Queue failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally { setSaving(false); }
  };

  const handleDeleteDraft = async () => {
    if (!activeDraft || saving || loading) return;
    setSaving(true);
    try {
      await daemonClient.deleteDraft(activeDraft.id);
      draftEdits.delete(activeDraft.id);
      setDrafts((prev) => prev.filter((d) => d.id !== activeDraft.id));
      setSelectedDraftId(null);
      onShowToast?.('Draft deleted.');
    } catch (err: unknown) {
      onShowToast?.(`Delete failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally { setSaving(false); }
  };

  const handleCopyContent = () => {
    if (editingContent) {
      navigator.clipboard.writeText(editingContent);
      onShowToast?.('Copied draft content to clipboard.');
    }
  };

  return (
    <div className="flex h-full flex-col bg-canvas text-fg-editor">
      {/* Unified 36px PaneHeader */}
      <PaneHeader
        leading={
          <>
            <FileText className="h-3.5 w-3.5 text-fg-muted shrink-0" />
            <span className="wb-meta">{drafts.length} {drafts.length === 1 ? 'draft' : 'drafts'}</span>
            <button type="button" onClick={toggleList} aria-label={showList ? 'Hide drafts list' : 'Show drafts list'} className="rounded border border-border-subtle bg-surface-2 px-1.5 py-0.5 text-[10px] text-fg-muted hover:text-fg-editor cursor-pointer">
              {showList ? 'Hide List' : 'List'}
            </button>
          </>
        }
        actions={
          <>
            <button type="button" className="canvas-open-button" disabled={saving || loading} onClick={handleCreateDraft}><Plus size={12} />New</button>
            {activeDraft && !isLocked && <button type="button" disabled={!isModified || saving} onClick={handleSaveDraft} className={`canvas-open-button disabled:opacity-40 ${isModified ? 'border-task-blocked/50 bg-task-blocked/15 text-fg-editor font-semibold' : ''}`}>{saving ? 'Saving…' : isModified ? 'Save' : 'Saved'}</button>}
            {activeDraft && isLocked && <button type="button" disabled={saving} onClick={handleReviseDraft} className="canvas-open-button"><Copy size={12} />Revise</button>}
            <button
              type="button"
              disabled={!activeDraft || saving}
              onClick={() => void handleQueueOutbox()}
              className="canvas-open-button bg-workbench-accent text-on-accent border-workbench-accent hover:opacity-90"
              title="Queue this draft as a governed Outbox entry"
            >
              <Send className="h-3 w-3" />
              <span>Outbox</span>
            </button>
          </>
        }
        overflow={[
          ...(!isLocked ? [{
            id: 'review-lock',
            label: 'Review & lock',
            icon: <CheckCircle2 className="h-3.5 w-3.5" />,
            disabled: !activeDraft || saving,
            onClick: () => void handlePrimaryAction(),
          }] : []),
          {
            id: 'copy',
            label: 'Copy Content',
            icon: <Copy className="h-3.5 w-3.5" />,
            disabled: !activeDraft,
            onClick: handleCopyContent,
          },
          {
            id: 'delete',
            label: 'Delete Draft',
            icon: <Trash2 className="h-3.5 w-3.5" />,
            disabled: !activeDraft || saving || loading,
            danger: true,
            separatorBefore: true,
            onClick: () => void handleDeleteDraft(),
          },
        ]}
      />

      {loadError && <div role="alert" className="border-b border-task-failed/20 bg-task-failed/10 px-3 py-1.5 text-xs text-task-failed">Could not load drafts: {loadError}</div>}
      {requestedDraftMissing && <div role="status" className="border-b border-task-blocked/20 bg-task-blocked/10 px-3 py-1.5 text-xs text-task-blocked">This draft is not available in the tab’s bound conversation.</div>}

      {/* Main Content Area */}
      <div className="wb-split flex flex-1 min-h-0">
        {/* Left Column: Drafts List */}
        {showList && <div className="wb-master w-64 shrink-0 border-r border-[var(--color-border-subtle)] overflow-y-auto p-2 space-y-1.5 bg-[var(--color-surface-1)]/20">
          {drafts.length === 0 && !loading && !loadError && (
            <div className="p-4 text-center text-xs text-[var(--color-fg-subtle)]">
              No drafts recorded.
            </div>
          )}

          {drafts.map((draft) => {
            const isSelected = draft.id === selectedDraftId;
            return (
              <button
                key={draft.id}
                type="button"
                disabled={saving}
                onClick={() => setSelectedDraftId(draft.id)}
                onContextMenu={(event) => {
                  event.preventDefault(); event.stopPropagation();
                  contextMenuService.open(event.clientX, event.clientY, [
                    { id: 'open-draft', label: 'Open Draft', execute: () => setSelectedDraftId(draft.id) },
                    { id: 'copy-draft-id', label: 'Copy Draft ID', separatorBefore: true, execute: async () => {
                      if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is unavailable');
                      await navigator.clipboard.writeText(draft.id);
                    } },
                  ], draft, event.currentTarget);
                }}
                onKeyDown={(event) => {
                  if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return;
                  event.preventDefault(); const rect = event.currentTarget.getBoundingClientRect();
                  contextMenuService.open(rect.left, rect.bottom, [
                    { id: 'open-draft', label: 'Open Draft', execute: () => setSelectedDraftId(draft.id) },
                    { id: 'copy-draft-id', label: 'Copy Draft ID', separatorBefore: true, execute: async () => {
                      if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is unavailable');
                      await navigator.clipboard.writeText(draft.id);
                    } },
                  ], draft, event.currentTarget);
                }}
                className={`w-full text-left rounded-lg p-2.5 transition text-xs border ${
                  isSelected
                    ? 'border-task-active/40 bg-[var(--color-surface-2)] shadow-xs'
                    : 'border-[var(--color-border-subtle)] bg-[var(--color-surface-1)] hover:border-[var(--color-border-default)]'
                }`}
              >
                <div className="flex items-center justify-between gap-1 mb-1">
                  <span className="font-semibold text-xs truncate text-[var(--color-editor-fg)]">
                    {draft.title}
                  </span>
                  {draft.payload_lock ? (
                    <Lock className="h-3 w-3 text-research shrink-0" />
                  ) : null}
                </div>
                <div className="flex items-center justify-between text-[10px] text-[var(--color-fg-subtle)]">
                  <span className="uppercase">{draft.kind}</span>
                  <span
                    className={`rounded px-1.5 py-0.5 font-semibold ${
                      draft.status === 'approved'
                        ? 'bg-task-active/10 text-task-active'
                        : 'bg-surface-2 text-[var(--color-fg-muted)]'
                    }`}
                  >
                    {draft.status}
                  </span>
                </div>
              </button>
            );
          })}
        </div>}

        {/* Right Column: Draft Editor */}
        <div className="flex-1 overflow-y-auto p-4 flex flex-col space-y-3">
          {activeDraft ? (
            <>
              <ArtifactAgentBar
                title={draftActor ? `Draft Co-Creation · @${draftActor}` : 'Draft Co-Creation'}
                sessionId={sessionId}
                sourceTabId="drafts"
                delegatePersonaId="inbox-drafter"
                delegatePrompt={`Draft or polish "${editingTitle || 'communication draft'}" for ${editingRecipient || 'target recipient'}.`}
                onAskAgent={onAskAgent}
                onNavigate={onOpenTab}
                onShowToast={onShowToast}
                jobActions={[
                  {
                    jobId: 'assistant__inbox_triage',
                    label: 'Triage & Enrich Draft',
                    lens: 'assistant',
                    getInputs: () => ({
                      inbox_source: editingTitle || 'current_draft',
                      priority_filter: editingKind,
                    }),
                  },
                ]}
                steerActions={
                  !isLocked
                    ? [
                        {
                          id: 'polish-draft',
                          label: 'Polish Tone (In-Place)',
                          tooltip: 'Ask Copilot to refine clarity & update this draft directly via draft_id',
                          prompt: `Refine this ${editingKind} draft cleanly and update it in-place by calling \`save_draft\` with \`draft_id: "${activeDraft.id}"\`:\n- Title: ${editingTitle}\n- Recipient: ${editingRecipient || 'unspecified'}\n\n\`\`\`\n${editingContent}\n\`\`\``,
                        },
                        {
                          id: 'shorten-draft',
                          label: 'Shorten 50%',
                          prompt: `Make this ${editingKind} draft concise (~50% shorter, preserving key action items) and save in-place via \`save_draft\` with \`draft_id: "${activeDraft.id}"\`:\n\n\`\`\`\n${editingContent}\n\`\`\``,
                        },
                      ]
                    : [
                        {
                          id: 'review-locked-draft',
                          label: 'Audit Payload Before Send',
                          prompt: `Review locked ${editingKind} draft "${editingTitle}" (${activeDraft.id}) for clarity and recipient safety (${editingRecipient || 'unspecified'}).`,
                        },
                      ]
                }
              />
              {/* Title Input */}
              <input
                type="text"
                value={editingTitle}
                disabled={isLocked || saving || loading}
                onChange={(e) => { setEditingTitle(e.target.value); draftEdits.set(activeDraft.id, { title: e.target.value, content: editingContent, kind: editingKind, recipient: editingRecipient }); }}
                aria-label="Draft title"
                className="wb-draft-title"
                placeholder="Draft Title"
              />

              {/* Kind & Recipient Metadata */}
              <div className="grid grid-cols-3 gap-2">
                <select
                  aria-label="Draft kind"
                  value={editingKind}
                  disabled={isLocked || saving || loading}
                  onChange={(e) => {
                    const nextKind = e.target.value;
                    setEditingKind(nextKind);
                    draftEdits.set(activeDraft.id, { title: editingTitle, content: editingContent, kind: nextKind, recipient: editingRecipient });
                  }}
                  className="rounded-md border border-[var(--color-border-subtle)] bg-[var(--color-surface-1)] px-2.5 py-1.5 text-xs text-[var(--color-editor-fg)]"
                >
                  <option value="email">Email / Message</option>
                  <option value="document">Document</option>
                  <option value="schedule">Schedule / Brief</option>
                  <option value="note">Note</option>
                </select>
                <input
                  type="text"
                  list="copilot-mcp-targets"
                  aria-label="Recipient or MCP tool URI"
                  value={editingRecipient}
                  disabled={isLocked || saving || loading}
                  onChange={(e) => {
                    const nextRec = e.target.value;
                    setEditingRecipient(nextRec);
                    draftEdits.set(activeDraft.id, { title: editingTitle, content: editingContent, kind: editingKind, recipient: nextRec });
                  }}
                  placeholder="Recipient (e.g. mcp://server/tool, https://..., or sandbox://draft_review)"
                  className="col-span-2 rounded-md border border-[var(--color-border-subtle)] bg-[var(--color-surface-1)] px-2.5 py-1.5 text-xs font-mono text-[var(--color-editor-fg)]"
                />
                {mcpToolUris.length > 0 && (
                  <datalist id="copilot-mcp-targets">
                    {mcpToolUris.map((uri) => (
                      <option key={uri} value={uri} />
                    ))}
                  </datalist>
                )}
              </div>
              {mcpToolsError && <p className="col-span-2 -mt-1 text-[10px] text-task-blocked" role="alert">MCP tool suggestions are unavailable: {mcpToolsError}</p>}

              {/* Staged Agent Candidate Diff & Content Textarea */}
              {(() => {
                const cand = mutationSnap.candidates.find((c) => c.workbenchId === 'assistant' && c.topic === 'drafts' && (!c.resourceId || c.resourceId === activeDraft.id));
                if (!cand) return null;
                return (
                  <RedlineDiffView
                    title={cand.title}
                    actor={cand.actor}
                    beforeText={cand.beforeText}
                    afterText={cand.afterText}
                    onAccept={() => {
                      setEditingContent(cand.afterText);
                      draftEdits.set(activeDraft.id, { title: editingTitle, content: cand.afterText, kind: editingKind, recipient: editingRecipient });
                      agentMutationStore.clearCandidate(cand.id);
                      onShowToast?.('Applied staged edit to draft buffer.');
                    }}
                    onReject={() => agentMutationStore.clearCandidate(cand.id)}
                  />
                );
              })()}
              <textarea
                value={editingContent}
                disabled={isLocked || saving || loading}
                onChange={(e) => { setPinAnchor(null); setEditingContent(e.target.value); draftEdits.set(activeDraft.id, { title: editingTitle, content: e.target.value, kind: editingKind, recipient: editingRecipient }); }}
                onMouseUp={(e) => {
                  const el = e.currentTarget;
                  const quote = el.value.slice(el.selectionStart, el.selectionEnd).trim();
                  if (quote.length < 4) { setPinAnchor(null); return; }
                  const rect = el.getBoundingClientRect();
                  const top = Math.min(rect.bottom - 12, Math.max(rect.top + 12, e.clientY + 12));
                  const left = Math.min(rect.right - 24, Math.max(rect.left + 12, e.clientX));
                  setPinAnchor({ top, left, quote, sectionLabel: editingKind });
                }}
                aria-label="Draft content"
                className="wb-draft-content"
                placeholder="Draft content..."
              />
              <SpatialPinPopover
                anchor={pinAnchor}
                contextBase={{ workbench: 'copilot', sourceTitle: editingTitle || activeDraft.title, resourceId: activeDraft.id, targetTab: 'drafts' }}
                onAskSplit={(draft) => onAskAgent?.(draft)}
                onDelegateBot={(draft) => navigate(buildBossRoomRoute({ personaId: 'inbox-drafter', threadId: 'new', prompt: draft }))}
                onShowToast={onShowToast}
                onClose={() => setPinAnchor(null)}
              />

              {isLocked && (
                <div className="flex items-center gap-2 rounded bg-research/5 border border-research/20 px-3 py-1.5 text-xs text-research">
                  <Lock className="h-3.5 w-3.5 shrink-0" />
                  <span>Draft is locked after local review. This does not authorize or confirm sending.</span>
                </div>
              )}
            </>
          ) : (
            <HumanAgentGuide
              stage="Copilot · Step 1 · Compose & Review"
              title="Communication & Payload Drafts"
              summary="Safe staging studio for emails, briefs, and external MCP payloads before anything leaves your machine."
              humanRole="Create or edit a draft, lock its payload after review, or click 'Outbox' in the header to stage it for governed delivery."
              agentRole="When you ask Copilot in Chat to draft an email or message, it saves the draft here live — never sending externally without you."
              askAgentLabel="Ask Agent to Write a Draft"
              askAgentPrompt="Draft a concise status update summarizing our current priorities and save it to Drafts for my review."
              onAskAgent={onAskAgent}
              primaryAction={
                <button type="button" onClick={handleCreateDraft} disabled={saving || loading} className="canvas-open-button">
                  <Plus size={12} />
                  <span>New Draft</span>
                </button>
              }
            />
          )}
        </div>
      </div>
    </div>
  );
};
