import { normalizeWorkbenchId } from '../domain/CustosThemeTokens';
import type {
  BlackboardArtifactSummary,
  MemoryFactItem,
  MobileGroupRoom,
  MobilePersona,
  PersonaInboxItem,
  PersonaThread,
  ReasoningEffort,
  ThreadMessage,
} from '../domain/MobileModels';
import type { DaemonTransportPort } from '../domain/TransportPorts';
import { mapRawPersonaItem } from './TriageService';

export class TeamService {
  constructor(private readonly transport: DaemonTransportPort) {}

  async listPersonas(): Promise<MobilePersona[]> {
    const [personasRes, itemsRes] = await Promise.allSettled([
      this.transport.call<
        { personas?: Array<Record<string, unknown>> } | Array<Record<string, unknown>>
      >('v1.personas.list', {}),
      this.transport.call<{ items?: Array<Record<string, unknown>> }>('v1.personas.items.list', {
        limit: 80,
      }),
    ]);

    const list =
      personasRes.status === 'fulfilled'
        ? Array.isArray(personasRes.value)
          ? personasRes.value
          : Array.isArray(personasRes.value?.personas)
            ? personasRes.value.personas
            : []
        : [];

    const items =
      itemsRes.status === 'fulfilled' && Array.isArray(itemsRes.value?.items)
        ? itemsRes.value.items.map(mapRawPersonaItem)
        : [];

    return list.map((p) => {
      const id = String(p.id ?? '');
      const tierRaw = String(p.role_tier ?? (id === 'boss' ? 'boss' : 'specialist')).toLowerCase();
      const avatarRaw =
        p.avatar && typeof p.avatar === 'object' ? (p.avatar as Record<string, unknown>) : null;
      const needsYouCount = items.filter((i) => i.personaId === id && i.bucket === 'needs_you').length;
      const workingCount = items.filter((i) => i.personaId === id && i.bucket === 'working').length;

      return {
        id,
        name: String(p.name ?? id),
        roleTitle: String(
          p.role ?? p.role_title ?? p.description ?? (tierRaw === 'boss' ? 'Chief of Staff' : 'Specialist Bot'),
        ),
        roleTier: tierRaw === 'boss' ? 'boss' : 'specialist',
        workbench: normalizeWorkbenchId(
          String(p.default_workbench ?? p.workbench ?? p.pack_id ?? p.domain ?? 'copilot'),
        ),
        enabled: p.enabled !== false,
        preferredModel: p.preferred_model ? String(p.preferred_model) : undefined,
        needsYouCount,
        workingCount,
        avatar: avatarRaw
          ? {
              mascot: avatarRaw.mascot ? String(avatarRaw.mascot) : null,
              color: avatarRaw.color ? String(avatarRaw.color) : null,
              outfit: avatarRaw.outfit ? String(avatarRaw.outfit) : null,
            }
          : null,
      };
    });
  }

  async setPersonaEnabled(personaId: string, enabled: boolean): Promise<void> {
    await this.transport.call('v1.personas.set_enabled', {
      persona_id: personaId,
      enabled,
    });
  }

  async listThreads(personaId: string): Promise<PersonaThread[]> {
    const res = await this.transport.call<
      { threads?: Array<Record<string, unknown>> } | Array<Record<string, unknown>>
    >('v1.personas.threads.list', { persona_id: personaId });
    const list = Array.isArray(res) ? res : Array.isArray(res?.threads) ? res.threads : [];
    return list.map((t) => ({
      id: String(t.id ?? t.thread_id ?? ''),
      personaId,
      title: String(t.title ?? 'Home Chat'),
      isHome: Boolean(t.is_home ?? false),
      activeSessionId: t.active_session_id ? String(t.active_session_id) : undefined,
      workspaceId: t.workspace_id ? String(t.workspace_id) : undefined,
      needsYouCount: Number(t.needs_you_count ?? 0),
      activeWorkerCount: Array.isArray(t.active_workers) ? t.active_workers.length : 0,
      updatedAt: t.updated_at ? String(t.updated_at) : undefined,
    }));
  }

  async loadThreadMessages(activeSessionId?: string): Promise<ThreadMessage[]> {
    if (!activeSessionId) return [];
    const res = await this.transport.call<
      { entries?: Array<Record<string, unknown>>; journal?: Array<Record<string, unknown>> } |
      Array<Record<string, unknown>>
    >('v1.sessions.journal', { session_id: activeSessionId });
    const entries = Array.isArray(res)
      ? res
      : Array.isArray(res?.entries)
        ? res.entries
        : Array.isArray(res?.journal)
          ? res.journal
          : [];

    return entries
      .filter((j) => {
        const t = String(j.entry_type ?? j.role ?? '').toLowerCase();
        return t === 'user' || t === 'assistant' || t === 'user_message' || t === 'assistant_message';
      })
      .map((j, idx) => {
        const t = String(j.entry_type ?? j.role ?? '').toLowerCase();
        const isUser = t === 'user' || t === 'user_message';
        return {
          id: String(j.id ?? j.entry_id ?? `${activeSessionId}-${idx}`),
          role: isUser ? 'user' : 'assistant',
          author: isUser
            ? 'You'
            : j.author && String(j.author) !== 'Custos Kernel'
              ? String(j.author)
              : 'Custos',
          text: String(j.content ?? j.entry_data ?? ''),
          stepName: j.step_name ? String(j.step_name) : undefined,
          badge: j.badge ? String(j.badge) : undefined,
          createdAt: j.occurred_at ? String(j.occurred_at) : undefined,
        };
      });
  }

  async listPersonaItems(personaId: string): Promise<PersonaInboxItem[]> {
    const res = await this.transport.call<{ items?: Array<Record<string, unknown>> }>(
      'v1.personas.items.list',
      { persona_id: personaId, limit: 60 },
    );
    const list = Array.isArray(res?.items) ? res.items : [];
    return list.map(mapRawPersonaItem);
  }

  async listPersonaMemory(personaId: string): Promise<MemoryFactItem[]> {
    const res = await this.transport.call<{ facts?: Array<Record<string, unknown>> }>(
      'v1.memory.facts.list',
      { limit: 30, persona_scope: personaId },
    );
    const list = Array.isArray(res?.facts) ? res.facts : [];
    return list.map((f) => ({
      id: String(f.id ?? ''),
      subject: String(f.subject ?? ''),
      predicate: String(f.predicate ?? ''),
      object: String(f.object ?? ''),
      content: String(f.content ?? `${f.subject ?? ''} ${f.predicate ?? ''} ${f.object ?? ''}`).trim(),
    }));
  }

  async askPersona(params: {
    personaId: string;
    prompt: string;
    threadId?: string;
    threadTitle?: string;
    workspaceId?: string;
    model?: string;
    reasoningEffort?: ReasoningEffort;
  }): Promise<void> {
    await this.transport.call('v1.personas.ask', {
      persona_id: params.personaId,
      prompt: params.prompt,
      ...(params.threadId ? { thread_id: params.threadId } : {}),
      ...(params.threadTitle ? { thread_title: params.threadTitle } : {}),
      ...(params.workspaceId ? { workspace_id: params.workspaceId } : {}),
      ...(params.model ? { model: params.model } : {}),
      ...(params.reasoningEffort ? { reasoning_effort: params.reasoningEffort } : {}),
    });
  }

  async listRooms(): Promise<MobileGroupRoom[]> {
    const res = await this.transport.call<
      { rooms?: Array<Record<string, unknown>> } | Array<Record<string, unknown>>
    >('v1.personas.rooms.list', {});
    const list = Array.isArray(res) ? res : Array.isArray(res?.rooms) ? res.rooms : [];
    return list.map((r) => ({
      id: String(r.id ?? ''),
      name: String(r.title ?? r.name ?? 'Team Room'),
      memberIds: Array.isArray(r.member_persona_ids)
        ? r.member_persona_ids.map((m) => String(m))
        : Array.isArray(r.member_ids)
          ? r.member_ids.map((m) => String(m))
          : [],
      workbench: normalizeWorkbenchId(String(r.default_workbench ?? 'copilot')),
      updatedAt: r.updated_at ? String(r.updated_at) : undefined,
    }));
  }

  async createRoom(title: string, memberIds: string[]): Promise<void> {
    await this.transport.call('v1.personas.rooms.create', {
      title: title.trim(),
      member_persona_ids: memberIds,
      allow_bot_handoff: true,
    });
  }

  async loadRoomMessages(roomId: string): Promise<ThreadMessage[]> {
    const res = await this.transport.call<{ messages?: Array<Record<string, unknown>> }>(
      'v1.personas.rooms.history',
      { room_id: roomId, limit: 60 },
    );
    const list = Array.isArray(res?.messages) ? res.messages : [];
    return list.map((m, idx) => {
      const roleRaw = String(m.role ?? m.sender_role ?? 'assistant').toLowerCase();
      const role: ThreadMessage['role'] =
        roleRaw === 'user' ? 'user' : roleRaw === 'system' ? 'system' : 'assistant';
      return {
        id: String(m.id ?? `rm-${idx}`),
        role,
        author: String(m.author ?? m.persona_id ?? m.sender_name ?? (role === 'user' ? 'You' : 'Bot')),
        text: String(m.content ?? m.text ?? m.body ?? ''),
        createdAt: m.created_at ? String(m.created_at) : undefined,
      };
    });
  }

  async postRoomMessage(
    roomId: string,
    content: string,
    options?: { model?: string; reasoningEffort?: ReasoningEffort },
  ): Promise<void> {
    await this.transport.call('v1.personas.rooms.post_message', {
      room_id: roomId,
      content,
      ...(options?.model ? { model: options.model } : {}),
      ...(options?.reasoningEffort ? { reasoning_effort: options.reasoningEffort } : {}),
    });
  }

  async stopRoom(roomId: string): Promise<void> {
    await this.transport.call('v1.personas.rooms.stop', { room_id: roomId });
  }

  async listBlackboardArtifacts(scope?: string): Promise<BlackboardArtifactSummary[]> {
    const res = await this.transport.call<
      | { artifacts?: Array<Record<string, unknown>>; items?: Array<Record<string, unknown>> }
      | Array<Record<string, unknown>>
    >('v1.blackboard.artifacts.list', {
      ...(scope ? { room_id: scope } : {}),
      limit: 30,
    });
    const list = Array.isArray(res)
      ? res
      : Array.isArray(res?.artifacts)
        ? res.artifacts
        : Array.isArray(res?.items)
          ? res.items
          : [];
    return list.map((a, idx) => ({
      id: String(a.id ?? a.artifact_id ?? `bb-${idx}`),
      kind: String(a.kind ?? 'PlanSpec'),
      title: String(a.title ?? 'Shared Artifact'),
      summary: String(a.summary ?? a.content ?? ''),
      content: a.content ? String(a.content) : undefined,
      authorPersonaId: a.author_persona_id ? String(a.author_persona_id) : undefined,
      createdAt: a.created_at ? String(a.created_at) : undefined,
    }));
  }
}
