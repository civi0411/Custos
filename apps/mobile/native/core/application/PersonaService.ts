import type { Persona, PersonaMessage, PersonaRoom } from '../domain/personas/PersonaModels';
import type { DaemonTransportPort } from '../domain/transport/TransportPorts';

export class PersonaService {
  constructor(private readonly transport: DaemonTransportPort) {}

  async listPersonas(): Promise<Persona[]> {
    const res = await this.transport.call<{ personas?: Array<Record<string, unknown>> } | Array<Record<string, unknown>>>(
      'v1.personas.list',
      {}
    );
    const arr = Array.isArray(res) ? res : Array.isArray(res?.personas) ? res.personas : [];
    return arr.map((p) => ({
      id: String(p.id ?? ''),
      displayName: String(p.display_name ?? p.name ?? p.id ?? 'Persona'),
      handle: String(p.handle ?? p.id ?? ''),
      defaultWorkbench: String(p.default_workbench ?? 'coding'),
      enabled: p.enabled !== false,
    }));
  }

  async listRooms(): Promise<PersonaRoom[]> {
    const res = await this.transport.call<{ rooms?: Array<Record<string, unknown>> } | Array<Record<string, unknown>>>(
      'v1.personas.rooms.list',
      {}
    );
    const arr = Array.isArray(res) ? res : Array.isArray(res?.rooms) ? res.rooms : [];
    return arr.map((r) => ({
      id: String(r.id ?? ''),
      name: String(r.name ?? r.title ?? r.id ?? 'Room'),
      topic: r.topic ? String(r.topic) : undefined,
    }));
  }

  async listRoomMessages(roomId: string): Promise<PersonaMessage[]> {
    const res = await this.transport.call<{ messages?: Array<Record<string, unknown>> } | Array<Record<string, unknown>>>(
      'v1.personas.rooms.history',
      { room_id: roomId }
    );
    const arr = Array.isArray(res) ? res : Array.isArray(res?.messages) ? res.messages : [];
    return arr.map((m) => ({
      id: String(m.id ?? ''),
      roomId,
      sender: String(m.sender ?? m.author ?? 'persona'),
      body: String(m.body ?? m.content ?? ''),
      createdAt: String(m.created_at ?? ''),
    }));
  }

  async postRoomMessage(roomId: string, body: string): Promise<void> {
    await this.transport.call('v1.personas.rooms.post_message', { room_id: roomId, content: body });
  }
}

