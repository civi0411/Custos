export type ConnectionState = 'disconnected' | 'connecting' | 'connected' | 'error';

export class CommandIdPolicy {
  static ensureCommandId(
    method: string,
    params: Record<string, unknown> = {}
  ): Record<string, unknown> {
    if (typeof params.command_id === 'string' && params.command_id.length > 0) {
      return params;
    }
    const isMutation =
      method.includes('.resolve') ||
      method.includes('.approve') ||
      method.includes('.reject') ||
      method.includes('.dispatch') ||
      method.includes('.kill_switch') ||
      method.includes('.toggle') ||
      method.includes('.create') ||
      method.includes('.run') ||
      method.includes('.commit') ||
      method.includes('.delete') ||
      method.includes('.upsert') ||
      method.includes('.set') ||
      method.includes('.answer') ||
      method.includes('.stop') ||
      method.includes('.ask') ||
      method.includes('.save');
    if (!isMutation) {
      return params;
    }
    const id =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `cmd-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
    return { ...params, command_id: id };
  }
}

export interface DaemonEvent {
  type: string;
  payload: Record<string, unknown>;
}

export interface DaemonTransportPort {
  configure(endpoint: string, deviceToken: string): void;
  getState(): ConnectionState;
  onStateChange(listener: (state: ConnectionState) => void): () => void;
  call<T = unknown>(method: string, params?: Record<string, unknown>): Promise<T>;
  subscribeGlobal(listener: (event: DaemonEvent) => void): () => void;
}

