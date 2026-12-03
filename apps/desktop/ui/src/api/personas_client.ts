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
    }) => request<any>('v1.personas.ask', params),
    listPersonaItems: (personaId?: string, bucket?: string, limit?: number) =>
      request<{ items: any[] }>('v1.personas.items.list', {
        persona_id: personaId,
        bucket,
        limit,
      }),
    resolvePersonaItem: (itemId: string, decision: string, selectedOptions?: string[]) =>
      request<any>('v1.personas.items.resolve', {
        item_id: itemId,
        decision,
        selected_options: selectedOptions,
      }),
    listPersonaRooms: () => request<{ rooms: any[] }>('v1.personas.rooms.list'),
    createPersonaRoom: (title: string, memberPersonaIds: string[]) =>
      request<{ room: any }>('v1.personas.rooms.create', {
        title,
        member_persona_ids: memberPersonaIds,
      }),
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

