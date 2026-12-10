import React from 'react';
import { ParallelWorktreeMatrix } from './BlackboardAndWorktreeMatrix';
import { DelegationDeliverablesMatrix } from './DelegationDeliverablesMatrix';
import { BotDelegationRow, type BotDelegationItem, type BotProposalData } from './BotDelegationRow';
import type { OrcaTabId } from '@/components/workbenches/OrcaTabbedContainer';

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
    extra?: {
      kind?: BotDelegationItem['kind'];
      summary?: string;
      childRunId?: string;
      childTaskId?: string;
      personaName?: string;
      workspaceId?: string;
      workspaceName?: string;
      branch?: string;
      targetBranch?: string;
      proposal?: BotProposalData;
      executionProof?: BotDelegationItem['executionProof'];
      deliverables?: BotDelegationItem['deliverables'];
    },
  ) => {
    const matched = personas.find((p) => p.id === pid);
    const prev = delegations.get(key);
    delegations.set(key, {
      id: key,
      kind: extra?.kind ?? prev?.kind ?? 'delegation',
      personaId: pid,
      personaName: matched?.name || extra?.personaName || prev?.personaName,
      prompt: prev?.prompt && prev.prompt !== 'Delegated task' ? prev.prompt : prompt || 'Delegated task',
      status,
      summary: extra?.summary ?? prev?.summary,
      childRunId: extra?.childRunId ?? prev?.childRunId,
      childTaskId: extra?.childTaskId ?? prev?.childTaskId,
      workspaceId: extra?.workspaceId ?? prev?.workspaceId,
      workspaceName: extra?.workspaceName ?? prev?.workspaceName,
      branch: extra?.branch ?? prev?.branch,
      targetBranch: extra?.targetBranch ?? prev?.targetBranch,
      proposal: extra?.proposal ?? prev?.proposal,
      executionProof: extra?.executionProof ?? prev?.executionProof,
      deliverables: extra?.deliverables ?? prev?.deliverables,
      avatar: matched?.avatar ?? prev?.avatar ?? null,
    });
  };

  const resolveTargetBranch = (obj: Record<string, any>): string | undefined => {
    const nested = parseMaybeObj(obj.payload_json);
    const candidate = obj.target_branch ?? obj.targetBranch ?? nested.target_branch ?? nested.targetBranch;
    return typeof candidate === 'string' && candidate.trim() ? candidate.trim() : undefined;
  };

  const ingestToolOutput = (keyPrefix: string, toolName: string, output: Record<string, any>, callKey: string) => {
    if (toolName === 'spawn_candidate_race' || Array.isArray(output.candidates)) {
      const targetBranch = resolveTargetBranch(output);
      const list: any[] = Array.isArray(output.candidates) ? output.candidates : [];
      list.forEach((cand, cIdx) => {
        const wsId = String(cand?.workspace_id || `cand_${cIdx}`);
        const pid = String(cand?.persona_id || 'worker');
        const label = String(cand?.label || cand?.workspace_name || `Candidate ${cIdx + 1}`);
        upsertEntry(`${callKey || keyPrefix}:race:${wsId}`, pid, label, normalizeStatus(cand?.status, 'running'), {
          kind: 'worker',
          summary: typeof cand?.approach === 'string' ? cand.approach : undefined,
          childRunId: typeof cand?.run_id === 'string' ? cand.run_id : undefined,
          childTaskId: typeof cand?.task_id === 'string' ? cand.task_id : undefined,
          workspaceId: typeof cand?.workspace_id === 'string' ? cand.workspace_id : undefined,
          workspaceName: typeof cand?.workspace_name === 'string' ? cand.workspace_name : label,
          branch: typeof cand?.branch === 'string' ? cand.branch : undefined,
          targetBranch: typeof cand?.target_branch === 'string' ? cand.target_branch : targetBranch,
        });
      });
      return;
    }
    if (toolName === 'spawn_worker' || output.worker_run_id || output.workspace_name) {
      const wsId = String(output.workspace_id || 'workspace');
      const existingKey = Array.from(delegations.keys()).find(
        (k) => (callKey && k.startsWith(`${callKey}:worker:`)) || k.endsWith(`:worker:${wsId}`),
      );
      upsertEntry(
        existingKey || `${keyPrefix}:worker:${wsId}`,
        'worker',
        String(output.title || output.prompt || 'Worker execution'),
        normalizeStatus(output.status, 'completed'),
        {
          kind: 'worker',
          summary: typeof output.summary === 'string' ? output.summary : undefined,
          childRunId: typeof output.worker_run_id === 'string' ? output.worker_run_id : undefined,
          childTaskId: typeof output.worker_task_id === 'string' ? output.worker_task_id : undefined,
          workspaceId: typeof output.workspace_id === 'string' ? output.workspace_id : undefined,
          workspaceName: typeof output.workspace_name === 'string' ? output.workspace_name : undefined,
          branch: typeof output.branch === 'string' ? output.branch : undefined,
          targetBranch: resolveTargetBranch(output),
        },
      );
      return;
    }
    if (toolName === 'propose_specialist_bot' || (output.status === 'proposed' && output.proposal)) {
      const p = parseMaybeObj(output.proposal);
      if (p.id && p.name) {
        upsertEntry(`${keyPrefix}:proposal:${p.id}`, String(p.id), String(p.description || p.role || ''), 'completed', {
          kind: 'bot_proposal',
          proposal: {
            id: String(p.id),
            name: String(p.name),
            role: String(p.role || 'Domain Specialist'),
            workbench: String(p.workbench || 'coding'),
            description: String(p.description || ''),
          },
        });
      }
      return;
    }
    const batch: any[] = Array.isArray(output.delegations) ? output.delegations : [output];
    batch.forEach((entry, subIdx) => {
      const pid = String(entry?.persona_id || 'bot');
      const existingKey = Array.from(delegations.keys()).find(
        (k) => (callKey && k.startsWith(`${callKey}:${pid}`)) || k.endsWith(`:${pid}:${subIdx}`),
      );
      const key = existingKey || `${keyPrefix}:${pid}:${subIdx}`;
      const rawProof = parseMaybeObj(entry?.execution_proof);
      const proof = entry?.execution_proof
        ? {
            filesTouched: Array.isArray(rawProof.files_touched) ? rawProof.files_touched.length : 0,
            commandsExecuted: Number(rawProof.commands_executed ?? 0),
            domainMetrics: Number(rawProof.domain_metrics ?? 0),
            domainActions: Array.isArray(rawProof.domain_actions) ? rawProof.domain_actions.map(String) : undefined,
            contradictionWarning: typeof rawProof.contradiction_warning === 'string' ? rawProof.contradiction_warning : undefined,
          }
        : undefined;
      upsertEntry(key, pid, String(entry?.prompt || 'Delegated task'), normalizeStatus(entry?.status, 'completed'), {
        personaName: typeof entry?.persona_name === 'string' ? entry.persona_name : undefined,
        summary: typeof entry?.summary === 'string' ? entry.summary : undefined,
        childRunId: typeof entry?.child_run_id === 'string' ? entry.child_run_id : undefined,
        childTaskId: typeof entry?.child_task_id === 'string' ? entry.child_task_id : undefined,
        executionProof: proof,
        deliverables: Array.isArray(entry?.deliverables) ? entry.deliverables : undefined,
      });
    });
  };

  activities.forEach((act, idx) => {
    const payload = parseMaybeObj(act?.payload);
    // Engine emits tool_input as { calls: [{ call_id, name, arguments }] }
    if (act?.kind === 'tool_input' && Array.isArray(payload.calls)) {
      payload.calls.forEach((call: any, callIdx: number) => {
        const cn = String(call?.name || '').toLowerCase();
        const callKey = String(call?.call_id || call?.id || `${idx}-${callIdx}`);
        const args = parseMaybeObj(call?.arguments ?? call?.input);
        if (cn === 'spawn_worker') {
          const wsId = String(args.workspace_id || 'workspace');
          upsertEntry(`${callKey}:worker:${wsId}`, 'worker', String(args.title || args.prompt || 'Worker execution'), 'running', {
            kind: 'worker',
            workspaceId: typeof args.workspace_id === 'string' ? args.workspace_id : undefined,
            branch: args.branch_slug ? String(args.branch_slug) : undefined,
            targetBranch: resolveTargetBranch(args),
          });
          return;
        }
        if (cn !== 'delegate_to_bot') return;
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
    if (!['delegate_to_bot', 'spawn_worker', 'spawn_candidate_race', 'propose_specialist_bot'].includes(toolName)) return;
    const callKey = String(payload.call_id || payload.id || '');

    if (act?.kind === 'tool_input') {
      const input = parseMaybeObj(payload.input ?? payload.arguments ?? payload);
      if (toolName === 'spawn_worker') {
        const wsId = String(input.workspace_id || 'workspace');
        upsertEntry(`${callKey || idx}:worker:${wsId}`, 'worker', String(input.title || input.prompt || 'Worker execution'), 'running', {
          kind: 'worker',
          workspaceId: typeof input.workspace_id === 'string' ? input.workspace_id : undefined,
          targetBranch: resolveTargetBranch(input),
        });
      } else if (toolName === 'delegate_to_bot') {
        const batch: any[] = Array.isArray(input.delegations)
          ? input.delegations
          : [{ persona_id: input.persona_id || 'bot', prompt: input.prompt || 'Delegated task' }];
        batch.forEach((entry, subIdx) => {
          const pid = String(entry?.persona_id || 'bot');
          upsertEntry(`${callKey || idx}:${pid}:${subIdx}`, pid, String(entry?.prompt || input.prompt || 'Delegated task'), 'running');
        });
      }
    } else if (act?.kind === 'tool_output') {
      const output = parseMaybeObj(payload.output ?? payload.result ?? payload);
      ingestToolOutput(`out:${idx}`, toolName, output, callKey);
    }
  });

  if (Array.isArray(persistedDelegations)) {
    persistedDelegations.forEach((raw, idx) => {
      const payload = parseMaybeObj(raw);
      const payloadJson = parseMaybeObj(payload.payload_json);
      const output = { ...payloadJson, ...parseMaybeObj(payload.output ?? payload.result ?? payload) };
      const toolName = String(payload.name || payload.tool || '');
      ingestToolOutput(`persisted:${idx}`, toolName, output, '');
    });
  }

  return Array.from(delegations.values());
}

export const BotDelegationCluster: React.FC<{
  items: BotDelegationItem[];
  onJumpToBot?: (personaId: string) => void;
  onOpenLogs?: (runId: string, taskId?: string, status?: string) => void;
  onOpenWorkspace?: (workspaceId?: string) => void;
  onOpenTab?: (type: OrcaTabId, url?: string, title?: string) => void;
  onAcceptBotProposal?: (proposal: BotProposalData) => void;
}> = ({ items, onJumpToBot, onOpenLogs, onOpenWorkspace, onOpenTab, onAcceptBotProposal }) => {
  if (items.length === 0) return null;

  const doneCount = items.filter((i) => i.status === 'completed').length;
  const suspendedCount = items.filter((i) => i.status === 'suspended').length;
  const runningCount = items.filter((i) => i.status === 'running').length;
  const candidateWorktrees = items
    .filter((i) => Boolean(i.workspaceId))
    .map((i) => ({
      workspaceId: i.workspaceId!,
      label: i.workspaceName || (i.personaId !== 'worker' ? `@${i.personaId}` : undefined),
      branch: i.branch,
      targetBranch: i.targetBranch,
      status: i.status,
    }));

  return (
    <div className="space-y-1.5">
      {items.length > 1 && (
        <div className="flex items-center gap-2 px-1 text-[10.5px] font-mono text-fg-muted">
          <span className="font-semibold text-fg-editor">Delegated &amp; Dispatched</span>
          <span>
            {doneCount}/{items.length} done
          </span>
          {runningCount > 0 && <span className="text-task-active">· {runningCount} running</span>}
          {suspendedCount > 0 && <span className="text-task-blocked">· {suspendedCount} needs you</span>}
        </div>
      )}
      {candidateWorktrees.length >= 2 && (
        <ParallelWorktreeMatrix candidates={candidateWorktrees} onOpenWorkspace={onOpenWorkspace} />
      )}
      <DelegationDeliverablesMatrix items={items} onOpenTab={onOpenTab} onJumpToBot={onJumpToBot} />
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
          onAcceptBotProposal={onAcceptBotProposal}
        />
      ))}
    </div>
  );
};
