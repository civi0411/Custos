import type {
  MemoryProposal,
  OutboxApproval,
  PermissionPrompt,
  PersonaInboxItem,
  PersonaQuestionOption,
  TriageSnapshot,
} from '../domain/MobileModels';
import { isPackDisabledError, type DaemonTransportPort } from '../domain/TransportPorts';

function deriveHeadlineFromBody(rawBody: string): string {
  const firstLine =
    rawBody
      .split('\n')
      .map((line) => line.replace(/^[-*#>+\s]+/, '').trim())
      .find(Boolean) ?? '';
  if (!firstLine) return '';
  const firstClause = firstLine.split(/(?<=[.!?])\s+/)[0] || firstLine;
  const cleaned = firstClause.replace(/[.]+$/, '').trim();
  if (cleaned.length <= 54) return cleaned;
  return `${cleaned.slice(0, 53).trimEnd()}…`;
}

export function mapRawPersonaItem(item: Record<string, unknown>): PersonaInboxItem {
  const askQuestions = Array.isArray(item.ask_questions)
    ? (item.ask_questions as Array<Record<string, unknown>>)
    : [];
  const firstAsk = askQuestions[0];
  const options: PersonaQuestionOption[] =
    firstAsk && Array.isArray(firstAsk.options)
      ? (firstAsk.options as Array<Record<string, unknown>>)
          .map((o) => ({
            id: String(o.id ?? o.label ?? ''),
            label: String(o.label ?? o.id ?? ''),
            recommended: Boolean(o.recommended),
          }))
          .filter((o) => Boolean(o.label))
      : Array.isArray(item.options)
        ? item.options
            .map((o) => ({ id: String(o), label: String(o) }))
            .filter((o) => Boolean(o.label))
        : [];

  const bucketRaw = String(item.bucket ?? 'needs_you').toLowerCase();
  const bucket: PersonaInboxItem['bucket'] =
    bucketRaw === 'working'
      ? 'working'
      : bucketRaw === 'up_next'
        ? 'up_next'
        : bucketRaw === 'handled'
          ? 'handled'
          : 'needs_you';

  const pid = String(item.persona_id ?? item.personaId ?? 'boss');
  const rawTitle = String(item.title ?? '')
    .replace(/\s+task_[0-9a-f]{8,}\b/gi, '')
    .replace(/\s+run_[0-9a-f]{8,}\b/gi, '')
    .trim();
  const rawBody = String(item.summary ?? item.body ?? '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1');
  const lowerTitle = rawTitle.toLowerCase();
  const isGenericTitle =
    !rawTitle ||
    lowerTitle === 'completed task' ||
    lowerTitle === 'task completed' ||
    (bucket === 'handled' && lowerTitle === 'needs your input');
  const derivedTitle = isGenericTitle ? deriveHeadlineFromBody(rawBody) : '';
  const fallbackTitle = bucket === 'handled' ? 'Completed task' : 'Needs your input';

  return {
    id: String(item.id ?? ''),
    personaId: pid,
    personaName: String(item.persona_name ?? item.personaName ?? (pid === 'boss' ? 'Boss' : pid)),
    bucket,
    kind: String(item.kind ?? 'question'),
    title: derivedTitle || rawTitle || fallbackTitle,
    body: rawBody,
    questionPrompt: firstAsk?.prompt
      ? String(firstAsk.prompt)
      : item.question_prompt
        ? String(item.question_prompt)
        : undefined,
    options,
    workspaceId: item.workspace_id ? String(item.workspace_id) : undefined,
    runId: item.run_id ? String(item.run_id) : undefined,
    createdAt: item.created_at ? String(item.created_at) : undefined,
  };
}

export class TriageService {
  constructor(private readonly transport: DaemonTransportPort) {}

  async loadSnapshot(): Promise<TriageSnapshot> {
    const [hooksRes, itemsRes, outboxRes, memoryRes, quantRes] = await Promise.allSettled([
      this.transport.call<Array<Record<string, unknown>>>('v1.hooks.permission.pending', {}),
      this.transport.call<
        { items?: Array<Record<string, unknown>> } | Array<Record<string, unknown>>
      >('v1.personas.items.list', { limit: 60 }),
      this.transport.call<Array<Record<string, unknown>>>('v1.assistant.outbox.list', {}),
      this.transport.call<
        { proposals?: Array<Record<string, unknown>> } | Array<Record<string, unknown>>
      >('v1.memory.proposals.list', { limit: 40 }),
      this.transport.call<Array<Record<string, unknown>>>('v1.quant.strategies.list', {}),
    ]);

    const permissions: PermissionPrompt[] =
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
              toolName: String(h.tool_name ?? 'Tool'),
              commandPreview: [h.cwd ? String(h.cwd) : '', String(rawInput)]
                .filter(Boolean)
                .join(' · '),
              sessionId: h.session_id ? String(h.session_id) : undefined,
              workspaceId: h.workspace_id ? String(h.workspace_id) : undefined,
            };
          })
        : [];

    const rawItems =
      itemsRes.status === 'fulfilled'
        ? Array.isArray(itemsRes.value)
          ? itemsRes.value
          : Array.isArray(itemsRes.value?.items)
            ? itemsRes.value.items
            : []
        : [];

    const personaItems: PersonaInboxItem[] = rawItems
      .map(mapRawPersonaItem)
      .filter((i) => i.bucket === 'needs_you' || i.bucket === 'up_next');

    const outboxItems: OutboxApproval[] =
      outboxRes.status === 'fulfilled' && Array.isArray(outboxRes.value)
        ? outboxRes.value
            .filter((o) => {
              const s = String(o.status ?? 'pending_approval').toLowerCase();
              return s === 'pending' || s === 'pending_approval';
            })
            .map((o) => ({
              id: String(o.id ?? ''),
              title: String(
                o.title ??
                  o.subject ??
                  (o.action_type
                    ? String(o.action_type).replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase())
                    : 'External Action'),
              ),
              recipient: String(o.recipient ?? 'External'),
              payloadSummary: String(o.payload_summary ?? o.payloadSummary ?? o.body ?? ''),
              payloadDigest: o.payload_digest
                ? String(o.payload_digest)
                : o.payloadDigest
                  ? String(o.payloadDigest)
                  : undefined,
              status: String(o.status ?? 'pending_approval'),
            }))
        : [];

    const rawMemory =
      memoryRes.status === 'fulfilled'
        ? Array.isArray(memoryRes.value)
          ? memoryRes.value
          : Array.isArray(memoryRes.value?.proposals)
            ? memoryRes.value.proposals
            : []
        : [];

    const memoryProposals: MemoryProposal[] = rawMemory
      .filter((m) => {
        const s = String(m.status ?? 'pending').toLowerCase();
        return s === 'pending' || s === 'proposed';
      })
      .map((m) => ({
        proposalId: String(m.proposal_id ?? m.id ?? ''),
        subject: String(m.subject ?? ''),
        predicate: String(m.predicate ?? ''),
        object: String(m.object ?? ''),
        confidence: typeof m.confidence === 'number' ? m.confidence : undefined,
      }));

    const quantEnabled =
      quantRes.status === 'fulfilled' ||
      !isPackDisabledError(quantRes.status === 'rejected' ? String(quantRes.reason) : '');

    const urgentPersonas = personaItems.filter((i) => i.bucket === 'needs_you').length;

    return {
      permissions,
      personaItems,
      outboxItems,
      memoryProposals,
      quantEnabled,
      pendingTotal:
        permissions.length + urgentPersonas + outboxItems.length + memoryProposals.length,
    };
  }

  async resolvePermission(requestId: string, allow: boolean, reason?: string): Promise<void> {
    await this.transport.call('v1.hooks.permission.resolve', {
      request_id: requestId,
      allow,
      ...(reason ? { reason } : {}),
    });
  }

  async resolvePersonaItem(
    itemId: string,
    decision: string,
    selectedOptions?: string[],
  ): Promise<void> {
    const valid = new Set(['accept', 'approve', 'dismiss', 'reject', 'start', 'answer']);
    let normalized = decision.trim().toLowerCase();
    if (normalized === 'skip') {
      normalized = 'dismiss';
    }
    if (!valid.has(normalized) && selectedOptions && selectedOptions.length > 0) {
      normalized = 'answer';
    }
    await this.transport.call('v1.personas.items.resolve', {
      item_id: itemId,
      decision: normalized,
      ...(selectedOptions && selectedOptions.length > 0
        ? { selected_options: selectedOptions }
        : {}),
    });
  }

  async batchResolvePersonaItems(itemIds: string[], decision = 'approve'): Promise<void> {
    const ids = itemIds.map((id) => id.trim()).filter(Boolean);
    if (ids.length === 0) return;
    let normalized = decision.trim().toLowerCase();
    if (normalized === 'skip') normalized = 'dismiss';
    const resolutions = ids.map((item_id) => ({ item_id, decision: normalized }));
    try {
      await this.transport.call('v1.personas.items.batch_resolve', {
        item_ids: ids,
        decision: normalized,
        resolutions,
      });
    } catch (err) {
      if (/unknown/i.test(String(err instanceof Error ? err.message : err))) {
        for (const id of ids) {
          await this.resolvePersonaItem(id, normalized);
        }
        return;
      }
      throw err;
    }
  }

  async approveAndSendOutbox(id: string, expectedDigest?: string): Promise<void> {
    await this.transport.call('v1.assistant.outbox.approve', {
      id,
      ...(expectedDigest ? { expected_digest: expectedDigest } : {}),
    });
    await this.transport.call('v1.assistant.outbox.dispatch', { id });
  }

  async rejectOutbox(id: string, reason = 'Declined from Custos Mobile'): Promise<void> {
    await this.transport.call('v1.assistant.outbox.reject', { id, reason });
  }

  async resolveMemory(proposalId: string, accept: boolean): Promise<void> {
    await this.transport.call('v1.memory.proposals.resolve', {
      proposal_id: proposalId,
      accept,
    });
  }

  /** F02-honest scoped Quant halt: cancels local draft and awaiting-permit tickets only. */
  async haltDraftQuantTickets(
    reason = 'Draft ticket halt triggered from Custos Mobile',
  ): Promise<void> {
    await this.transport.call('v1.quant.kill_switch', { reason });
  }
}
