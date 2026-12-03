import {
  CommandIdPolicy,
  type ConnectionState,
  type DaemonEvent,
  type DaemonTransportPort,
} from '../../domain/transport/TransportPorts';

export class CustosDirectRpcTransport implements DaemonTransportPort {
  private endpoint = '';
  private deviceToken = '';
  private state: ConnectionState = 'disconnected';
  private readonly stateListeners = new Set<(state: ConnectionState) => void>();

  configure(endpoint: string, deviceToken: string): void {
    this.endpoint = endpoint.trim().replace(/\/+$/, '');
    this.deviceToken = deviceToken.trim();
    this.setState(this.endpoint ? 'connected' : 'disconnected');
  }

  getState(): ConnectionState {
    return this.state;
  }

  onStateChange(listener: (state: ConnectionState) => void): () => void {
    this.stateListeners.add(listener);
    return () => this.stateListeners.delete(listener);
  }

  private setState(next: ConnectionState): void {
    if (this.state === next) return;
    this.state = next;
    for (const listener of this.stateListeners) {
      listener(next);
    }
  }

  async call<T = unknown>(method: string, params: Record<string, unknown> = {}): Promise<T> {
    if (!this.endpoint) {
      throw new Error('No active Custos daemon endpoint configured');
    }
    const id = `mob-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
    const payload = CommandIdPolicy.ensureCommandId(method, params);
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-Custos-Caller-Scope': 'mobile',
    };
    if (this.deviceToken) {
      headers.Authorization = `Bearer ${this.deviceToken}`;
    }

    const res = await fetch(`${this.endpoint}/api/rpc`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ id, method, params: payload }),
    });

    if (!res.ok) {
      this.setState('error');
      throw new Error(`HTTP ${res.status} calling ${method}`);
    }

    const json = (await res.json()) as {
      ok?: boolean;
      result?: T;
      error?: string | { message?: string };
    };
    if (json.ok === false || json.error) {
      const msg =
        typeof json.error === 'string'
          ? json.error
          : json.error?.message ?? `RPC ${method} failed`;
      throw new Error(msg);
    }
    this.setState('connected');
    return json.result as T;
  }

  subscribeGlobal(listener: (event: DaemonEvent) => void): () => void {
    if (!this.endpoint || typeof EventSource === 'undefined') {
      return () => {};
    }
    const url = new URL(`${this.endpoint}/api/events/global`);
    if (this.deviceToken) {
      url.searchParams.set('token', this.deviceToken);
    }
    const es = new EventSource(url.toString());
    const handleEvent = (ev: MessageEvent) => {
      try {
        const parsed = JSON.parse(ev.data) as Record<string, unknown>;
        const eventType = typeof parsed.type === 'string' ? parsed.type : ev.type || 'daemon';
        listener({ type: eventType, payload: parsed });
      } catch {
        // Ignore malformed SSE heartbeats
      }
    };
    es.addEventListener('daemon', handleEvent as EventListener);
    es.onmessage = handleEvent;
    es.onerror = () => {
      if (this.state === 'connected') {
        this.setState('connecting');
      }
    };
    return () => es.close();
  }
}

