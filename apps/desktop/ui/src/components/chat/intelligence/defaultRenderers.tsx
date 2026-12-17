import { SecuritySurface } from '@/components/common/SecuritySurface';
import { AgentActionCard } from '@/components/chat/AgentActionCard';
import { DecisionVerdictCard, type DecisionQuestionEntry } from '@/components/chat/DecisionVerdictCard';
import { BotDelegationRow, type BotDelegationItem } from '@/components/workbenches/bots/BotDelegationRow';
import { BossIntelligenceStrip, type ProofReceiptSummary } from '@/components/workbenches/bots/BossIntelligenceStrip';
import {
  chatIntelligenceRegistry,
  extractToolName,
  normalizeToolParams,
  type IntelligenceItem,
  type UiSurfaceEnvelope,
} from '@/architecture/chatIntelligenceRegistry';
import { UiSurfaceWidget } from './widgets';

function tryExtractUiSurface(item: IntelligenceItem): UiSurfaceEnvelope | null {
  if (item.surface?.payload?.surface_type) return item.surface;
  if (item.kind === 'ui_surface' && item.payload?.payload?.surface_type) {
    return item.payload as unknown as UiSurfaceEnvelope;
  }
  const out = item.payload?.output;
  if (out && typeof out === 'object' && out.payload?.surface_type && out.id) {
    return out as UiSurfaceEnvelope;
  }
  return null;
}

function extractFilePaths(item: IntelligenceItem): string[] {
  const params = normalizeToolParams(item.payload);
  const paths: string[] = [];
  for (const key of ['path', 'file_path', 'filePath', 'TargetFile']) {
    const v = params[key];
    if (typeof v === 'string' && v.trim()) paths.push(v.trim());
  }
  if (item.surface?.payload.surface_type === 'code_diff' && item.surface.payload.path) {
    paths.push(item.surface.payload.path);
  }
  return paths;
}

let registered = false;

export function ensureDefaultChatIntelligenceRenderers(): void {
  if (registered) return;
  registered = true;

  // 1. Interactive Approval Gate (Locked SecuritySurface)
  chatIntelligenceRegistry.register({
    id: 'gate.approval',
    priority: 10,
    category: 'gate',
    matches: (item) => {
      const params = normalizeToolParams(item.payload);
      return (
        item.kind === 'approval_request' ||
        item.kind === 'waiting_approval' ||
        Boolean(params.approval_id)
      );
    },
    summarize: () => 'Approval required',
    render: ({ item, callbacks }) => (
      <SecuritySurface
        title={String(item.payload?.title || item.payload?.action || 'Permission Request')}
        badge="CUSTOS TRUST BOUNDARY"
      >
        <div className="p-2">
          <AgentActionCard
            activity={{ kind: item.kind, payload: item.payload }}
            mode={callbacks.mode}
            borderless
            onOpenTab={callbacks.onOpenTab}
            onApproveAction={
              callbacks.onApproveAction
                ? (actionId) => callbacks.onApproveAction!(item, actionId)
                : undefined
            }
            onRejectAction={
              callbacks.onRejectAction
                ? (actionId) => callbacks.onRejectAction!(item, actionId)
                : undefined
            }
          />
        </div>
      </SecuritySurface>
    ),
  });

  // 2. Interactive AskUserQuestion Gate (Locked SecuritySurface)
  chatIntelligenceRegistry.register({
    id: 'gate.question',
    priority: 15,
    category: 'gate',
    matches: (item) => {
      const params = normalizeToolParams(item.payload);
      const tool = extractToolName(item.payload);
      return (
        tool === 'askuserquestion' ||
        tool === 'ask_user_question' ||
        item.kind === 'question' ||
        Boolean(params.questions) ||
        Boolean(params.question && params.options)
      );
    },
    summarize: () => 'Clarification requested',
    render: ({ item, callbacks }) => (
      <SecuritySurface title="Input Requested" badge="AGENT CLARIFICATION">
        <div className="p-2">
          <AgentActionCard
            activity={{ kind: item.kind, payload: item.payload }}
            mode={callbacks.mode}
            borderless
            onOpenTab={callbacks.onOpenTab}
            onSendAnswer={callbacks.onSendAnswer}
          />
        </div>
      </SecuritySurface>
    ),
  });

  // 3. Research Handoff Gate
  chatIntelligenceRegistry.register({
    id: 'gate.handoff',
    priority: 20,
    category: 'gate',
    matches: (item) => {
      const params = normalizeToolParams(item.payload);
      return (
        (item.kind === 'handoff_proposal' || item.kind === 'claim' || Boolean(params.claim_id)) &&
        Boolean(item.payload?.claim_id || params.claim_id)
      );
    },
    summarize: () => 'Handoff proposal',
    render: ({ item, callbacks }) => (
      <AgentActionCard
        activity={{ kind: item.kind, payload: item.payload }}
        mode={callbacks.mode}
        onOpenTab={callbacks.onOpenTab}
        onHandoffToCoding={callbacks.onHandoffToCoding}
      />
    ),
  });

  // 3b. SystemOne Decision Verdict Card
  chatIntelligenceRegistry.register({
    id: 'surface.decision_verdict',
    priority: 25,
    category: 'surface',
    matches: (item) => {
      const surface = tryExtractUiSurface(item);
      if ((surface?.payload as { surface_type?: string } | undefined)?.surface_type === 'decision_verdict') return true;
      return item.kind === 'tool_output' && extractToolName(item.payload) === 'system_decide';
    },
    summarize: () => 'SystemOne judgment verdict',
    render: ({ item }) => {
      const surface = tryExtractUiSurface(item);
      const raw = (surface?.payload ?? item.payload?.output ?? item.payload?.result ?? item.payload) as Record<string, any> | undefined;
      const list = Array.isArray(raw?.entries) ? raw.entries : Array.isArray(raw?.answers) ? raw.answers : [];
      const entries: DecisionQuestionEntry[] = list.map((e: any) => ({
        question: String(e?.question ?? e?.id ?? 'Decision'),
        noul: typeof e?.noul === 'number' ? e.noul : undefined,
        choice: typeof e?.choice === 'string' ? e.choice : undefined,
        score: typeof e?.score === 'number' ? e.score : undefined,
        confidence: typeof e?.confidence === 'number' ? e.confidence : undefined,
        probabilities: e?.probabilities && typeof e.probabilities === 'object' ? e.probabilities : undefined,
      }));
      return (
        <DecisionVerdictCard
          model={String(raw?.model ?? 'SystemOne')}
          backend={String(raw?.backend ?? 'local')}
          entries={entries}
        />
      );
    },
  });

  // 4. Declarative UiSurface & MCP Apps Widget
  chatIntelligenceRegistry.register({
    id: 'surface.ui_widget',
    priority: 30,
    category: 'surface',
    matches: (item) => tryExtractUiSurface(item) !== null,
    extractFiles: extractFilePaths,
    summarize: (item) => tryExtractUiSurface(item)?.title || 'Interactive widget',
    render: ({ item, callbacks }) => {
      const surface = tryExtractUiSurface(item);
      if (!surface) return null;
      return <UiSurfaceWidget surface={surface} callbacks={callbacks} />;
    },
  });

  // 5. Boss -> Bot Delegation Row (shared between Room 1 & Room 2; supports batch delegations[])
  chatIntelligenceRegistry.register({
    id: 'delegation.boss_bot',
    priority: 40,
    category: 'delegation',
    matches: (item) => extractToolName(item.payload) === 'delegate_to_bot',
    summarize: (item) => {
      const params = normalizeToolParams(item.payload);
      return `Delegated to @${params.persona_id || 'bot'}`;
    },
    render: ({ item, callbacks }) => {
      const parseMaybeObj = (val: unknown): Record<string, any> => {
        if (val && typeof val === 'object') return val as Record<string, any>;
        if (typeof val === 'string') {
          try {
            const parsed = JSON.parse(val);
            if (parsed && typeof parsed === 'object') return parsed as Record<string, any>;
          } catch { /* plain text */ }
        }
        return {};
      };
      const params = normalizeToolParams(item.payload);
      const rawOut = parseMaybeObj(item.payload?.output ?? item.payload?.result ?? item.payload);
      const entries: any[] = Array.isArray(rawOut.delegations)
        ? rawOut.delegations
        : Array.isArray(params.delegations)
          ? params.delegations
          : [Object.keys(rawOut).length > 0 ? rawOut : params];

      const rows: BotDelegationItem[] = entries.map((entry, idx) => {
        const statusRaw = String(entry?.status || (item.kind === 'tool_output' ? 'completed' : 'running')).toLowerCase();
        const status: BotDelegationItem['status'] =
          statusRaw.includes('fail') || statusRaw.includes('error')
            ? 'failed'
            : statusRaw.includes('suspend') || statusRaw.includes('block')
              ? 'suspended'
              : statusRaw.includes('time')
                ? 'timed_out'
                : statusRaw.includes('cancel')
                  ? 'cancelled'
                  : statusRaw.includes('complete') || statusRaw.includes('done')
                    ? 'completed'
                    : 'running';
        const pid = String(entry?.persona_id || params.persona_id || 'bot');
        return {
          id: `${item.id}:${pid}:${idx}`,
          personaId: pid,
          personaName: String(entry?.persona_name || pid),
          prompt: String(entry?.prompt || params.prompt || 'Delegated task'),
          status,
          summary:
            typeof entry?.summary === 'string'
              ? entry.summary
              : typeof entry?.output === 'string'
                ? entry.output
                : undefined,
          childRunId: entry?.child_run_id ?? entry?.run_id,
          childTaskId: entry?.child_task_id ?? entry?.task_id,
          executionProof: entry?.execution_proof
            ? {
                filesTouched: Array.isArray(entry.execution_proof.files_touched) ? entry.execution_proof.files_touched.length : 0,
                commandsExecuted: Number(entry.execution_proof.commands_executed ?? 0),
                contradictionWarning: entry.execution_proof.contradiction_warning ?? undefined,
              }
            : undefined,
        };
      });

      return (
        <div className="space-y-1.5">
          {rows.map((delItem) => (
            <BotDelegationRow
              key={delItem.id}
              item={delItem}
              onJumpToBot={callbacks.onJumpToBot}
              onOpenLogs={callbacks.onOpenLogs ? (runId, taskId) => callbacks.onOpenLogs!(runId, taskId) : undefined}
              onOpenWorkspace={callbacks.onOpenWorkspace ? () => callbacks.onOpenWorkspace!() : undefined}
            />
          ))}
        </div>
      );
    },
  });

  // 6. Verifier Proof Receipt Strip
  chatIntelligenceRegistry.register({
    id: 'proof.verifier',
    priority: 45,
    category: 'proof',
    matches: (item) =>
      item.kind === 'proof_receipt' ||
      (item.kind === 'tool_output' && extractToolName(item.payload) === 'run_verifier'),
    summarize: () => 'Verification proof',
    render: ({ item }) => {
      const raw = item.payload?.output ?? item.payload?.result ?? item.payload;
      let out: Record<string, any> = {};
      if (raw && typeof raw === 'object') {
        out = raw as Record<string, any>;
      } else if (typeof raw === 'string') {
        try {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object') out = parsed as Record<string, any>;
        } catch { /* plain text */ }
      }
      const passed = out?.verdict === 'pass' || out?.passed === true || out?.status === 'pass';
      const detailsVal = out?.details ?? out?.summary ?? out?.reason;
      const details =
        typeof detailsVal === 'string'
          ? detailsVal
          : detailsVal && typeof detailsVal === 'object'
            ? JSON.stringify(detailsVal)
            : 'Verification recorded';
      const proof: ProofReceiptSummary = {
        id: String(out?.claim_id || out?.id || item.id),
        verifier_id: String(out?.verifier_id || out?.verifier_kind || out?.kind || 'verifier'),
        status: String(out?.status || (passed ? 'passed' : 'failed')),
        passed,
        details,
      };
      return <BossIntelligenceStrip proofs={[proof]} />;
    },
  });

  // 7. Standard Trace Steps (Reasoning, File Change, Terminal, Literature, Subagent, Generic Fallback)
  chatIntelligenceRegistry.register({
    id: 'trace.standard',
    priority: 100,
    category: 'trace',
    matches: () => true,
    extractFiles: extractFilePaths,
    summarize: (item) => {
      if (item.kind === 'reasoning_summary' || item.kind === 'thinking') return 'Thinking';
      const tool = extractToolName(item.payload);
      return tool || item.kind;
    },
    render: ({ item, callbacks }) => (
      <AgentActionCard
        activity={{ kind: item.kind, payload: item.payload }}
        mode={callbacks.mode}
        onOpenTab={callbacks.onOpenTab}
        onApproveAction={
          callbacks.onApproveAction
            ? (actionId) => callbacks.onApproveAction!(item, actionId)
            : undefined
        }
        onRejectAction={
          callbacks.onRejectAction
            ? (actionId) => callbacks.onRejectAction!(item, actionId)
            : undefined
        }
        onHandoffToCoding={callbacks.onHandoffToCoding}
        onSendAnswer={callbacks.onSendAnswer}
      />
    ),
  });
}
