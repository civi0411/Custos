import React from 'react';
import { BotDelegationRow, type BotDelegationItem } from './BotDelegationRow';

function parseMaybeObj(val: unknown): Record<string, any> {
  if (val && typeof val === 'object') return val as Record<string, any>;
  if (typeof val === 'string') {
    try {
      const parsed = JSON.parse(val);
      if (parsed && typeof parsed === 'object') return parsed as Record<string, any>;
    } catch {
      /* plain text */
    }
  }
  return {};
}

function normalizeStatus(raw: unknown, fallback: BotDelegationItem['status']): BotDelegationItem['status'] {
  const s = String(raw || '').toLowerCase();
  if (!s) return fallback;
  if (s.includes('suspend') || s.includes('block')) return 'suspended';
  if (s.includes('time')) return 'timed_out';
  if (s.includes('cancel')) return 'cancelled';
  if (s.includes('fail') || s.includes('error')) return 'failed';
  if (s.includes('complete') || s.includes('done') || s === 'success') return 'completed';
  return 'running';
}

/**
 * Extracts and pairs `delegate_to_bot` calls across both live activities
 * (handling engine's `tool_input: { calls: [...] }` format and `tool_output`)
 * and persisted `message.metadata.delegations`.
 */
export function extractPairedDelegations(
  activities: any[],
  personas: any[],
  persistedDelegations?: any[],
): BotDelegationItem[] {
  const delegations = new Map<string, BotDelegationItem>();

  const upsertEntry = (
    key: string,
    pid: string,
    prompt: string,
    status: BotDelegationItem['status'],
    extra?: { summary?: string; childRunId?: string; childTaskId?: string; personaName?: string },
  ) => {
    const matched = personas.find((p) => p.id === pid);
    const prev = delegations.get(key);
    delegations.set(key, {
      id: key,
      personaId: pid,
      personaName: matched?.name || extra?.personaName || prev?.personaName,
      prompt: prev?.prompt && prev.prompt !== 'Delegated task' ? prev.prompt : prompt || 'Delegated task',
      status,
      summary: extra?.summary ?? prev?.summary,
      childRunId: extra?.childRunId ?? prev?.childRunId,
      childTaskId: extra?.childTaskId ?? prev?.childTaskId,
      avatar: matched?.avatar ?? prev?.avatar ?? null,
    });
  };

  activities.forEach((act, idx) => {
    const payload = parseMaybeObj(act?.payload);
    // Engine emits tool_input as { calls: [{ call_id, name, arguments }] }
    if (act?.kind === 'tool_input' && Array.isArray(payload.calls)) {
      payload.calls.forEach((call: any, callIdx: number) => {
        if (String(call?.name || '').toLowerCase() !== 'delegate_to_bot') return;
        const callKey = String(call?.call_id || call?.id || `${idx}-${callIdx}`);
        const args = parseMaybeObj(call?.arguments ?? call?.input);
        const batch: any[] = Array.isArray(args.delegations)
          ? args.delegations
          : [{ persona_id: args.persona_id || 'bot', prompt: args.prompt || 'Delegated task' }];
        batch.forEach((entry, subIdx) => {
          const pid = String(entry?.persona_id || 'bot');
          upsertEntry(`${callKey}:${pid}:${subIdx}`, pid, String(entry?.prompt || args.prompt || 'Delegated task'), 'running');
        });
      });
      return;
    }

    const toolName = String(payload.name || payload.tool || payload.tool_name || '').toLowerCase();
    if (toolName !== 'delegate_to_bot') return;
    const callKey = String(payload.call_id || payload.id || '');

    if (act?.kind === 'tool_input') {
      const input = parseMaybeObj(payload.input ?? payload.arguments ?? payload);
      const batch: any[] = Array.isArray(input.delegations)
        ? input.delegations
        : [{ persona_id: input.persona_id || 'bot', prompt: input.prompt || 'Delegated task' }];
      batch.forEach((entry, subIdx) => {
        const pid = String(entry?.persona_id || 'bot');
        upsertEntry(`${callKey || idx}:${pid}:${subIdx}`, pid, String(entry?.prompt || input.prompt || 'Delegated task'), 'running');
      });
    } else if (act?.kind === 'tool_output') {
      const output = parseMaybeObj(payload.output ?? payload.result ?? payload);
      const batch: any[] = Array.isArray(output.delegations) ? output.delegations : [output];
      batch.forEach((entry, subIdx) => {
        const pid = String(entry?.persona_id || 'bot');
        const existingKey = Array.from(delegations.keys()).find(
          (k) => (callKey && k.startsWith(`${callKey}:${pid}`)) || k.endsWith(`:${pid}:${subIdx}`),
        );
        const key = existingKey || `out:${idx}:${pid}:${subIdx}`;
        upsertEntry(key, pid, String(entry?.prompt || 'Delegated task'), normalizeStatus(entry?.status, 'completed'), {
          personaName: typeof entry?.persona_name === 'string' ? entry.persona_name : undefined,
          summary: typeof entry?.summary === 'string' ? entry.summary : undefined,
          childRunId: typeof entry?.child_run_id === 'string' ? entry.child_run_id : undefined,
          childTaskId: typeof entry?.child_task_id === 'string' ? entry.child_task_id : undefined,
        });
      });
    }
  });

  if (Array.isArray(persistedDelegations)) {
    persistedDelegations.forEach((raw, idx) => {
      const payload = parseMaybeObj(raw);
      const output = parseMaybeObj(payload.output ?? payload.result ?? payload);
      const batch: any[] = Array.isArray(output.delegations) ? output.delegations : [output];
      batch.forEach((entry, subIdx) => {
        const pid = String(entry?.persona_id || 'bot');
        const key = `persisted:${idx}:${pid}:${subIdx}`;
        if (!delegations.has(key)) {
          upsertEntry(key, pid, String(entry?.prompt || 'Delegated task'), normalizeStatus(entry?.status, 'completed'), {
            personaName: typeof entry?.persona_name === 'string' ? entry.persona_name : undefined,
            summary: typeof entry?.summary === 'string' ? entry.summary : undefined,
            childRunId: typeof entry?.child_run_id === 'string' ? entry.child_run_id : undefined,
            childTaskId: typeof entry?.child_task_id === 'string' ? entry.child_task_id : undefined,
          });
        }
      });
    });
  }

  return Array.from(delegations.values());
}

export const BotDelegationCluster: React.FC<{
  items: BotDelegationItem[];
  onJumpToBot?: (personaId: string) => void;
  onOpenLogs?: (runId: string, taskId?: string, status?: string) => void;
  onOpenWorkspace?: () => void;
}> = ({ items, onJumpToBot, onOpenLogs, onOpenWorkspace }) => {
  if (items.length === 0) return null;

  const doneCount = items.filter((i) => i.status === 'completed').length;
  const suspendedCount = items.filter((i) => i.status === 'suspended').length;
  const runningCount = items.filter((i) => i.status === 'running').length;

  return (
    <div className="space-y-1.5">
      {items.length > 1 && (
        <div className="flex items-center gap-2 px-1 text-[10.5px] font-mono text-fg-muted">
          <span className="font-semibold text-fg-editor">Delegation Cluster</span>
          <span>
            {doneCount}/{items.length} done
          </span>
          {runningCount > 0 && <span className="text-task-active">· {runningCount} running</span>}
          {suspendedCount > 0 && <span className="text-task-blocked">· {suspendedCount} needs you</span>}
        </div>
      )}
      {items.map((del) => (
        <BotDelegationRow
          key={del.id}
          item={del}
          onJumpToBot={onJumpToBot}
          onOpenLogs={
            onOpenLogs
              ? (runId, taskId) => onOpenLogs(runId, taskId, del.status === 'running' ? 'running' : del.status)
              : undefined
          }
          onOpenWorkspace={onOpenWorkspace}
        />
      ))}
    </div>
  );
};
