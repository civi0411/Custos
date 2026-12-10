import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Brain, ShieldCheck, ShieldAlert, Cpu, RotateCcw, Trash2 } from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import { useGovernance } from '@/context/GovernanceContext';
import { BotAvatar } from '@/components/workbenches/bots/BotAvatar';
import { DockCard as Card, DockHeaderBar as HeaderBar } from './DockPrimitives';

interface ProofReceipt {
  id: string;
  verifier_id: string;
  passed: boolean;
  details?: string;
}

export const BotScopeMemoryPanel: React.FC<{
  inspectedTabUrl?: string;
  botItems: Array<{ id: string; payload_json?: any }>;
  loading: boolean;
  onRefresh: () => void;
}> = ({ inspectedTabUrl, botItems, loading, onRefresh }) => {
  const { personas, rooms } = useGovernance();
  const [facts, setFacts] = useState<Array<{ id: string; subject: string; predicate: string; object: string }>>([]);
  const [archivedFacts, setArchivedFacts] = useState<Array<{ id: string; subject: string; predicate: string; object: string }>>([]);
  const [restoringId, setRestoringId] = useState<string | null>(null);

  const { activePersonaId, activeRoomId } = useMemo(() => {
    if (!inspectedTabUrl || !inspectedTabUrl.includes('?')) {
      const boss = personas.find((p) => p.role_tier === 'boss' || p.id === 'boss');
      return { activePersonaId: boss?.id ?? personas[0]?.id ?? null, activeRoomId: null };
    }
    const params = new URLSearchParams(inspectedTabUrl.slice(inspectedTabUrl.indexOf('?') + 1));
    return { activePersonaId: params.get('persona') || null, activeRoomId: params.get('room') || null };
  }, [inspectedTabUrl, personas]);

  const activePersona: any = useMemo(
    () => (activePersonaId ? personas.find((p) => p.id === activePersonaId) ?? null : null),
    [activePersonaId, personas],
  );
  const activeRoom: any = useMemo(
    () => (activeRoomId ? rooms.find((r) => r.id === activeRoomId) ?? null : null),
    [activeRoomId, rooms],
  );
  const isBoss = Boolean(activePersona && (activePersona.role_tier === 'boss' || activePersona.id === 'boss'));

  const loadScopedMemory = useCallback(async () => {
    if (!activePersonaId) {
      setFacts([]);
      setArchivedFacts([]);
      return;
    }
    try {
      const scopeKey = activePersona?.memory_scope?.trim() || `persona:${activePersonaId}`;
      const res = await daemonClient.shared.listScopedMemoryFacts({
        limit: 25,
        persona_scope: scopeKey,
        include_archived: true,
      });
      setFacts(res?.facts ?? []);
      setArchivedFacts(res?.archived_facts ?? []);
    } catch {
      setFacts([]);
      setArchivedFacts([]);
    }
  }, [activePersonaId, activePersona?.memory_scope]);

  useEffect(() => {
    void loadScopedMemory();
  }, [loadScopedMemory]);

  const handleRestoreFact = async (factId: string) => {
    setRestoringId(factId);
    try {
      await daemonClient.shared.restoreMemoryFact(factId);
      await loadScopedMemory();
      window.dispatchEvent(new CustomEvent('custos:workspace-mutated'));
    } catch {
      // Keep UI responsive if restore fails
    } finally {
      setRestoringId(null);
    }
  };

  const handleDeleteFact = async (factId: string) => {
    setRestoringId(factId);
    try {
      await daemonClient.deleteMemoryFact(factId);
      await loadScopedMemory();
      window.dispatchEvent(new CustomEvent('custos:workspace-mutated'));
    } catch {
      // Keep UI responsive if delete fails
    } finally {
      setRestoringId(null);
    }
  };

  const proofReceipts = useMemo<ProofReceipt[]>(() => {
    const out: ProofReceipt[] = [];
    for (const item of botItems) {
      const list = item?.payload_json?.proof_receipts;
      if (Array.isArray(list)) {
        for (const p of list) {
          if (p?.id && p?.verifier_id) {
            out.push({
              id: String(p.id),
              verifier_id: String(p.verifier_id),
              passed: Boolean(p.passed),
              details: typeof p.details === 'string' ? p.details : undefined,
            });
          }
        }
      }
    }
    return out;
  }, [botItems]);

  const autonomyLabel =
    activePersona?.autonomy_level === 'l2_collaborator'
      ? 'Auto-run safe'
      : activePersona?.autonomy_level === 'l3_consultant'
        ? 'Suggest only'
        : 'Ask before changes';

  return (
    <div className="space-y-3">
      <HeaderBar
        title={activeRoom ? 'Room Scope & Proofs' : isBoss ? 'Boss Scope & Proofs' : 'Scope & Memory'}
        subtitle={
          activeRoom
            ? `# ${activeRoom.title} · ${(activeRoom.member_persona_ids ?? []).length} members`
            : activePersona
              ? `@${activePersona.id} · ${autonomyLabel}`
              : 'BOT GOVERNANCE'
        }
        loading={loading}
        onRefresh={onRefresh}
      />

      {activeRoom && (
        <div className="rounded-lg border border-border-subtle bg-surface-1 p-2.5 space-y-1.5">
          <div className="text-[11px] font-semibold text-fg-editor"># {activeRoom.title}</div>
          <div className="flex flex-wrap gap-1">
            {(activeRoom.member_persona_ids ?? []).map((pid: string) => (
              <span key={pid} className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[9.5px] text-fg-muted">
                @{pid}
              </span>
            ))}
          </div>
        </div>
      )}

      {activePersona && (
        <div className="rounded-lg border border-border-subtle bg-surface-1 p-2.5 space-y-2">
          <div className="flex items-center gap-2">
            <BotAvatar botId={activePersona.id} config={activePersona.avatar} isBoss={isBoss} size={22} />
            <div className="min-w-0">
              <div className="truncate text-[11px] font-semibold text-fg-editor">{activePersona.name}</div>
              <div className="text-[9.5px] font-mono text-fg-muted">
                {isBoss ? 'Boss · 4 Workbenches' : `Specialist · ${activePersona.default_workbench}`}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap gap-1">
            <span className="inline-flex items-center gap-1 rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[9.5px] text-fg-muted">
              <Cpu className="size-2.5" />
              {autonomyLabel}
            </span>
            {(activePersona?.acts_for?.allowed_capabilities ?? ['fs_read']).map((cap: string) => (
              <span key={cap} className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[9.5px] text-fg-muted">
                {cap}
              </span>
            ))}
          </div>
        </div>
      )}

      {proofReceipts.length > 0 && (
        <div className="space-y-1.5">
          <div className="px-1 text-[10px] font-semibold uppercase tracking-wider text-fg-subtle">
            Proof Receipts ({proofReceipts.length})
          </div>
          {proofReceipts.slice(0, 10).map((p) => (
            <div
              key={p.id}
              className={`rounded-md border px-2.5 py-1.5 text-[10.5px] ${
                p.passed
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  : 'border-task-failed/30 bg-task-failed/10 text-task-failed'
              }`}
            >
              <div className="flex items-center justify-between gap-2 font-mono">
                <span className="inline-flex items-center gap-1 truncate">
                  {p.passed ? <ShieldCheck className="size-3 shrink-0" /> : <ShieldAlert className="size-3 shrink-0" />}
                  {p.verifier_id}
                </span>
                <span className="text-[9px] opacity-70">{p.id.slice(0, 10)}</span>
              </div>
              {p.details && <p className="mt-0.5 text-[10px] text-fg-muted line-clamp-2">{p.details}</p>}
            </div>
          ))}
        </div>
      )}

      <div className="space-y-1.5">
        <div className="flex items-center gap-1.5 px-1 text-[10px] font-semibold uppercase tracking-wider text-fg-subtle">
          <Brain className="size-3" />
          <span>{isBoss ? 'Boss Executive Memory' : 'Isolated Bot Memory'} ({facts.length})</span>
        </div>
        {facts.length === 0 ? (
          <Card>
            <p className="text-[11px] text-fg-muted">No consolidated memory facts in this scope yet.</p>
          </Card>
        ) : (
          facts.slice(0, 15).map((f) => (
            <div
              key={f.id}
              className="group flex items-start justify-between gap-2 rounded-md border border-border-subtle bg-surface-1 px-2.5 py-1.5 text-[11px] text-fg-editor"
            >
              <span className="min-w-0 break-words">
                <span className="font-mono text-[10px] text-fg-muted">{f.subject}</span> · {f.predicate}:{' '}
                <strong>{f.object}</strong>
              </span>
              <button
                type="button"
                disabled={restoringId === f.id}
                onClick={() => void handleDeleteFact(f.id)}
                title="Forget memory fact"
                aria-label="Forget memory fact"
                className="rounded p-0.5 text-fg-subtle opacity-0 group-hover:opacity-100 focus:opacity-100 hover:bg-surface-2 hover:text-task-failed cursor-pointer shrink-0 transition disabled:opacity-50"
              >
                <Trash2 className="size-3" />
              </button>
            </div>
          ))
        )}
      </div>

      {archivedFacts.length > 0 && (
        <div className="space-y-1.5">
          <div className="px-1 text-[10px] font-semibold uppercase tracking-wider text-fg-subtle">
            Sleep-Time Archived ({archivedFacts.length})
          </div>
          {archivedFacts.slice(0, 8).map((f) => (
            <div
              key={f.id}
              className="flex items-start justify-between gap-2 rounded-md border border-border-subtle/70 bg-surface-1/60 px-2.5 py-1.5 text-[10.5px] text-fg-muted"
            >
              <span className="min-w-0">
                <span className="font-mono text-[9.5px]">{f.subject}</span> · {f.predicate}: {f.object}
              </span>
              <button
                type="button"
                disabled={restoringId === f.id}
                onClick={() => void handleRestoreFact(f.id)}
                title="Restore archived fact (Undo)"
                className="inline-flex items-center gap-1 rounded border border-border-subtle px-1.5 py-0.5 text-[9.5px] text-fg-editor hover:bg-surface-2 cursor-pointer shrink-0 disabled:opacity-50"
              >
                <RotateCcw className="size-2.5" />
                Undo
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
