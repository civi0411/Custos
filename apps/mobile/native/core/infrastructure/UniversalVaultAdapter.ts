import type { HostRecord, HostVaultPort } from '../domain/MobileModels';

const HOSTS_KEY = 'custos.mobile.hosts.v2';
const ACTIVE_HOST_KEY = 'custos.mobile.active_host.v2';
const THEME_KEY = 'custos.mobile.theme.v2';

export interface SimpleKvStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

class MemoryKvStore implements SimpleKvStore {
  private readonly map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
}

function defaultKvStore(): SimpleKvStore {
  if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
    return globalThis.localStorage;
  }
  return new MemoryKvStore();
}

export class UniversalVaultAdapter implements HostVaultPort {
  private readonly kv: SimpleKvStore;

  constructor(kv?: SimpleKvStore) {
    this.kv = kv ?? defaultKvStore();
  }

  async listHosts(): Promise<HostRecord[]> {
    try {
      const raw = this.kv.getItem(HOSTS_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as HostRecord[]) : [];
    } catch {
      return [];
    }
  }

  async saveHost(host: HostRecord): Promise<void> {
    const hosts = await this.listHosts();
    const next = hosts.filter((h) => h.id !== host.id);
    next.unshift(host);
    this.kv.setItem(HOSTS_KEY, JSON.stringify(next));
  }

  async removeHost(hostId: string): Promise<void> {
    const hosts = await this.listHosts();
    const next = hosts.filter((h) => h.id !== hostId);
    this.kv.setItem(HOSTS_KEY, JSON.stringify(next));
    const active = await this.getActiveHostId();
    if (active === hostId) {
      await this.setActiveHostId(next[0]?.id ?? null);
    }
  }

  async getActiveHostId(): Promise<string | null> {
    return this.kv.getItem(ACTIVE_HOST_KEY);
  }

  async setActiveHostId(hostId: string | null): Promise<void> {
    if (hostId) {
      this.kv.setItem(ACTIVE_HOST_KEY, hostId);
    } else {
      this.kv.removeItem(ACTIVE_HOST_KEY);
    }
  }

  async getTheme(): Promise<'dark' | 'light'> {
    const raw = this.kv.getItem(THEME_KEY);
    return raw === 'light' ? 'light' : 'dark';
  }

  async setTheme(mode: 'dark' | 'light'): Promise<void> {
    this.kv.setItem(THEME_KEY, mode);
  }
}
