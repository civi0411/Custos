import type { ConnectionState } from '../domain/MobileModels';
import {
  CommandIdPolicy,
  type DaemonEvent,
  type DaemonTransportPort,
} from '../domain/TransportPorts';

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

  getEndpoint(): string {
    return this.endpoint;
  }

  getDeviceToken(): string {
    return this.deviceToken;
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
      throw new Error('No computer connected yet');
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
      throw new Error(`Couldn't reach your computer (${res.status})`);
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
          : json.error?.message ?? 'Request failed';
      throw new Error(msg);
    }
    this.setState('connected');
    return json.result as T;
  }

  subscribeGlobal(listener: (event: DaemonEvent) => void): () => void {
    if (!this.endpoint) return () => {};
    if (typeof EventSource !== 'undefined') {
      const url = new URL(`${this.endpoint}/api/events/global`);
      if (this.deviceToken) url.searchParams.set('token', this.deviceToken);
      const es = new EventSource(url.toString());
      const handleEvent = (ev: MessageEvent) => {
        try {
          const parsed = JSON.parse(String(ev.data)) as Record<string, unknown>;
          const eventType = typeof parsed.type === 'string' ? parsed.type : ev.type || 'update';
          listener({ type: eventType, payload: parsed });
        } catch {
          // Ignore keepalive frames
        }
      };
      es.addEventListener('daemon', handleEvent as EventListener);
      es.onopen = () => {
        this.setState('connected');
      };
      es.onmessage = handleEvent;
      es.onerror = () => {
        if (this.state === 'connected') this.setState('connecting');
      };
      return () => es.close();
    }
    // React Native Hermes fallback heartbeat so Inbox/Team stay fresh without EventSource.
    const timer = setInterval(() => {
      listener({ type: 'poll_tick', payload: {} });
    }, 6000);
    return () => clearInterval(timer);
  }
}
