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
  bucket: 'needs_you' | 'up_next' | 'handled';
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
      requested_risk?: 'low' | 'medium' | 'high' | 'critical';
    }) => request<any>('v1.personas.ask', params),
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
    listPersonaRooms: () => request<{ rooms: any[] }>('v1.personas.rooms.list'),
    createPersonaRoom: (
      title: string,
      memberPersonaIds: string[],
      options?: { allow_bot_handoff?: boolean; max_handoff_depth?: number },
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
      allow_bot_handoff?: boolean;
      max_handoff_depth?: number;
    }) => request<{ room: any }>('v1.personas.rooms.update', params),
    deletePersonaRoom: (roomId: string) =>
      request<{ deleted: boolean }>('v1.personas.rooms.delete', { room_id: roomId }),
    stopPersonaRoom: (roomId: string) =>
      request<{ room_id: string; stopped_through_seq: number }>('v1.personas.rooms.stop', {
        room_id: roomId,
      }),
    listPersonaRoomHistory: (roomId: string, limit = 50) =>
      request<{ messages: any[] }>('v1.personas.rooms.history', {
        room_id: roomId,
        limit,
      }),
    postPersonaRoomMessage: (roomId: string, content: string) =>
      request<any>('v1.personas.rooms.post_message', {
        room_id: roomId,
        content,
      }),
  };
}

