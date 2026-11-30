export interface Persona {
  id: string;
  displayName: string;
  handle: string;
  defaultWorkbench: string;
  enabled: boolean;
}

export interface PersonaRoom {
  id: string;
  name: string;
  topic?: string;
  memberCount?: number;
}

export interface PersonaMessage {
  id: string;
  roomId: string;
  sender: string;
  body: string;
  createdAt: string;
}

