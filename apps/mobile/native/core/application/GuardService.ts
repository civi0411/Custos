import type { DaemonTransportPort } from '../domain/transport/TransportPorts';
import {
  WorkbenchCapabilityPolicy,
  type CodingHook,
  type ExperimentRun,
  type MemoryProposal,
  type OutboxItem,
  type QuantPosition,
  type QuantStrategy,
} from '../domain/workbenches/WorkbenchModels';

export interface GuardSnapshot {
  codingHooks: CodingHook[];
  quantEnabled: boolean;
  quantStrategies: QuantStrategy[];
  quantPositions: QuantPosition[];
  assistantEnabled: boolean;
  outboxItems: OutboxItem[];
  memoryProposals: MemoryProposal[];
  experiments: ExperimentRun[];
}

export class GuardService {
  constructor(private readonly transport: DaemonTransportPort) {}

  async loadSnapshot(): Promise<GuardSnapshot> {
    const [hooksRes, outboxRes, memoryRes, expRes, stratRes, posRes] = await Promise.allSettled([
      this.transport.call<Array<Record<string, unknown>>>('v1.hooks.permission.pending', {}),
      this.transport.call<Array<Record<string, unknown>>>('v1.assistant.outbox.list', {}),
      this.transport.call<{ proposals?: Array<Record<string, unknown>> } | Array<Record<string, unknown>>>(
        'v1.memory.proposals.list',
        {}
      ),
      this.transport.call<{ attempts?: Array<Record<string, unknown>> }>('v1.experiment.list', {}),
      this.transport.call<Array<Record<string, unknown>>>('v1.quant.strategies.list', {}),
      this.transport.call<Array<Record<string, unknown>>>('v1.quant.positions.list', {}),
    ]);

    const codingHooks: CodingHook[] =
      hooksRes.status === 'fulfilled' && Array.isArray(hooksRes.value)
        ? hooksRes.value.map((h) => {
            const rawInput =
              h.command_preview ??
              h.input_summary ??
              (typeof h.tool_input === 'string'
                ? h.tool_input
                : h.tool_input != null
                  ? JSON.stringify(h.tool_input)
                  : '');
            return {
              requestId: String(h.request_id ?? h.id ?? ''),
              toolName: String(h.tool_name ?? 'tool'),
              commandPreview: [h.cwd ? String(h.cwd) : '', String(rawInput)]
                .filter(Boolean)
                .join(' · '),
              workspaceId: h.workspace_id ? String(h.workspace_id) : undefined,
            };
          })
        : [];

    const assistantEnabled =
      outboxRes.status === 'fulfilled' ||
      !WorkbenchCapabilityPolicy.isPackDisabledError(
        outboxRes.status === 'rejected' ? String(outboxRes.reason) : ''
      );

    const outboxItems: OutboxItem[] =
      outboxRes.status === 'fulfilled' && Array.isArray(outboxRes.value)
        ? outboxRes.value
            .filter((o) => {
              const s = String(o.status ?? 'pending_approval').toLowerCase();
              return s === 'pending' || s === 'pending_approval';
            })
            .map((o) => ({
              id: String(o.id ?? ''),
              title: String(o.title ?? o.subject ?? o.id ?? 'Outbox Item'),
              recipient: String(o.recipient ?? 'external'),
              payloadSummary: String(o.payload_summary ?? o.body ?? ''),
              status: String(o.status ?? 'pending_approval'),
            }))
        : [];

    const rawProposals =
      memoryRes.status === 'fulfilled'
        ? Array.isArray(memoryRes.value)
          ? memoryRes.value
          : Array.isArray(memoryRes.value?.proposals)
            ? memoryRes.value.proposals
            : []
        : [];

    const memoryProposals: MemoryProposal[] = rawProposals.map((m) => ({
      proposalId: String(m.proposal_id ?? m.id ?? ''),
      subject: String(m.subject ?? ''),
      predicate: String(m.predicate ?? ''),
      object: String(m.object ?? ''),
    }));

    const experiments: ExperimentRun[] =
      expRes.status === 'fulfilled' && Array.isArray(expRes.value?.attempts)
        ? expRes.value.attempts.map((a) => ({
            attemptId: String(a.id ?? a.attempt_id ?? ''),
            backend: String(a.backend ?? 'gpu'),
            state: String(a.exec_state ?? a.state ?? 'unknown'),
          }))
        : [];

    const quantEnabled =
      stratRes.status === 'fulfilled' ||
      !WorkbenchCapabilityPolicy.isPackDisabledError(
        stratRes.status === 'rejected' ? String(stratRes.reason) : ''
      );

    const quantStrategies: QuantStrategy[] =
      stratRes.status === 'fulfilled' && Array.isArray(stratRes.value)
        ? stratRes.value.map((s) => ({
            id: String(s.id ?? ''),
            name: String(s.name ?? s.id ?? 'Strategy'),
            status: String(s.status ?? 'active'),
            pbo: typeof s.pbo === 'number' ? s.pbo : undefined,
          }))
        : [];

    const quantPositions: QuantPosition[] =
      posRes.status === 'fulfilled' && Array.isArray(posRes.value)
        ? posRes.value.map((p) => ({
            symbol: String(p.symbol ?? ''),
            qty: Number(p.qty ?? 0),
            side: String(p.side ?? 'long'),
            unrealizedPnl: typeof p.unrealized_pnl === 'number' ? p.unrealized_pnl : undefined,
          }))
        : [];

    return {
      codingHooks,
      quantEnabled,
      quantStrategies,
      quantPositions,
      assistantEnabled,
      outboxItems,
      memoryProposals,
      experiments,
    };
  }

  async resolveCodingHook(requestId: string, allow: boolean): Promise<void> {
    await this.transport.call('v1.hooks.permission.resolve', {
      request_id: requestId,
      allow,
    });
  }

  async triggerQuantKillSwitch(reason = 'Emergency stop triggered from Custos Mobile'): Promise<void> {
    await this.transport.call('v1.quant.kill_switch', { reason });
  }

  async approveAndDispatchOutbox(id: string): Promise<void> {
    await this.transport.call('v1.assistant.outbox.approve', { id });
    await this.transport.call('v1.assistant.outbox.dispatch', { id });
  }

  async rejectOutbox(id: string, reason = 'Rejected from Custos Mobile'): Promise<void> {
    await this.transport.call('v1.assistant.outbox.reject', { id, reason });
  }

  async resolveMemoryProposal(proposalId: string, accept: boolean): Promise<void> {
    await this.transport.call('v1.memory.proposals.resolve', {
      proposal_id: proposalId,
      accept,
    });
  }
}

