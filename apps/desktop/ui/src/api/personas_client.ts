export interface PersonaAskOption {
  id: string;
  label: string;
  recommended?: boolean;
}

export interface PersonaAskQuestion {
  id: string;
  prompt: string;
  multi_select?: boolean;
  options: PersonaAskOption[];
}

export interface PersonaSourceRef {
  source_kind: string;
  source_id: string;
}

export interface PersonaInboxItem {
  id: string;
  bucket: 'needs_you' | 'working' | 'up_next' | 'handled';
  kind: string;
  title: string;
  summary: string;
  persona_id?: string;
  source_ref?: PersonaSourceRef | null;
  task_id?: string;
  run_id?: string;
  priority?: number;
  ask_questions?: PersonaAskQuestion[];
  payload_json?: unknown;
  created_at?: string;
  updated_at?: string;
  resolved_at?: string | null;
}

export interface PersonaThreadWorker {
  item_id: string;
  title: string;
  run_id?: string | null;
  workspace_id?: string | null;
  workspace_name?: string | null;
  branch?: string | null;
}

export interface PersonaThreadSummary {
  id: string;
  persona_id: string;
  title: string;
  is_home: boolean;
  active_session_id?: string | null;
  workspace_id?: string | null;
  active_workers: PersonaThreadWorker[];
  needs_you_count: number;
  created_at: string;
  updated_at: string;
}

export function createPersonasApi(
  request: <T>(method: string, params?: Record<string, unknown>) => Promise<T>
) {
  return {
    listPersonas: () => request<{ personas: any[] }>('v1.personas.list'),
    getPersona: (personaId: string) =>
      request<{ persona: any }>('v1.personas.get', { persona_id: personaId }),
    upsertPersona: (profile: Record<string, unknown>) =>
      request<{ persona: any }>('v1.personas.upsert', profile),
    deletePersona: (personaId: string) =>
      request<{ deleted: boolean }>('v1.personas.delete', { persona_id: personaId }),
    setPersonaEnabled: (personaId: string, enabled: boolean) =>
      request<{ persona_id: string; enabled: boolean }>('v1.personas.set_enabled', {
        persona_id: personaId,
        enabled,
      }),
    listPersonaTemplates: () =>
      request<{ templates: any[] }>('v1.personas.templates.list'),
    askPersona: (params: {
      persona_id: string;
      prompt: string;
      workbench?: string;
      workspace_id?: string;
      thread_id?: string;
      thread_title?: string;
      requested_risk?: 'low' | 'medium' | 'high' | 'critical';
      model?: string;
      provider_account_id?: string;
      reasoning_effort?: string;
    }) => request<any>('v1.personas.ask', params),
    listPersonaThreads: (personaId?: string) =>
      request<{ threads: PersonaThreadSummary[] }>(
        'v1.personas.threads.list',
        personaId ? { persona_id: personaId } : {},
      ),
    listPersonaItems: (personaId?: string, bucket?: string, limit?: number) =>
      request<{ items: any[] }>('v1.personas.items.list', {
        persona_id: personaId,
        bucket,
        limit,
      }),
    getPendingPayload: (itemId: string) =>
      request<{ payload: { item_id: string; revision_id?: string; prompt_snapshot: string; persona_id: string; workspace_id?: string; created_at: string } | null }>(
        'v1.personas.items.pending_payload',
        { item_id: itemId },
      ),
    resolvePersonaItem: (itemId: string, decision: string, selectedOptions?: string[]) =>
      request<any>('v1.personas.items.resolve', {
        item_id: itemId,
        decision,
        selected_options: selectedOptions,
      }),
    batchResolvePersonaItems: async (
      resolutions: Array<{ item_id: string; decision: string; selected_options?: string[] }>,
    ) => {
      try {
        return await request<any>('v1.personas.items.batch_resolve', { resolutions });
      } catch (err: any) {
        const msg = String(err?.message || err || '');
        if (/unknown/i.test(msg)) {
          const results: any[] = [];
          for (const entry of resolutions) {
            results.push(
              await request<any>('v1.personas.items.resolve', {
                item_id: entry.item_id,
                decision: entry.decision,
                selected_options: entry.selected_options,
              }),
            );
          }
          const started = results.find((r) => r?.started_run_id);
          return {
            resolved: results,
            results,
            started_run_id: started?.started_run_id,
            session_id: started?.session_id,
          };
        }
        throw err;
      }
    },
    listPersonaRooms: () => request<{ rooms: any[] }>('v1.personas.rooms.list'),
    createPersonaRoom: (
      title: string,
      memberPersonaIds: string[],
      options?: { allow_bot_handoff?: boolean; max_handoff_depth?: number; workspace_id?: string },
    ) =>
      request<{ room: any }>('v1.personas.rooms.create', {
        title,
        member_persona_ids: memberPersonaIds,
        ...options,
      }),
    updatePersonaRoom: (params: {
      room_id: string;
      title?: string;
      member_persona_ids?: string[];
      default_workbench?: string;
      workspace_id?: string;
      allow_bot_handoff?: boolean;
      max_handoff_depth?: number;
    }) => request<{ room: any }>('v1.personas.rooms.update', params),
    deletePersonaRoom: (roomId: string) =>
      request<{ deleted: boolean }>('v1.personas.rooms.delete', { room_id: roomId }),
    clearPersonaRoom: (roomId: string) =>
      request<{ room_id: string; cleared_count: number; session_id: string }>('v1.personas.rooms.clear', {
        room_id: roomId,
      }),
    stopPersonaRoom: (roomId: string) =>
      request<{ room_id: string; stopped_through_seq: number }>('v1.personas.rooms.stop', {
        room_id: roomId,
      }),
    listPersonaRoomHistory: (roomId: string, limit = 50) =>
      request<{ messages: any[] }>('v1.personas.rooms.history', {
        room_id: roomId,
        limit,
      }),
    postPersonaRoomMessage: (
      roomId: string,
      content: string,
      options?: {
        workspace_id?: string;
        model?: string;
        provider_account_id?: string;
        reasoning_effort?: string;
      },
    ) =>
      request<any>('v1.personas.rooms.post_message', {
        room_id: roomId,
        content,
        ...options,
      }),
  };
}

