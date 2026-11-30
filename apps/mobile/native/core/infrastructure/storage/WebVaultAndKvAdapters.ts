import type { HostRecord, HostVaultPort } from '../../domain/pairing/PairingModels';

const HOSTS_KEY = 'custos.mobile.core.hosts.v1';
const ACTIVE_KEY = 'custos.mobile.core.activeHostId.v1';

export class WebVaultAdapter implements HostVaultPort {
  private readonly mem = new Map<string, string>();

  private readRaw(key: string): string | null {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem(key);
    }
    return this.mem.get(key) ?? null;
  }

  private writeRaw(key: string, value: string | null): void {
    if (typeof window !== 'undefined' && window.localStorage) {
      if (value === null) window.localStorage.removeItem(key);
      else window.localStorage.setItem(key, value);
      return;
    }
    if (value === null) this.mem.delete(key);
    else this.mem.set(key, value);
  }

  async listHosts(): Promise<HostRecord[]> {
    const raw = this.readRaw(HOSTS_KEY);
    if (!raw) return [];
    try {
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
    this.writeRaw(HOSTS_KEY, JSON.stringify(next));
  }

  async removeHost(hostId: string): Promise<void> {
    const hosts = await this.listHosts();
    const next = hosts.filter((h) => h.id !== hostId);
    this.writeRaw(HOSTS_KEY, JSON.stringify(next));
    const active = await this.getActiveHostId();
    if (active === hostId) {
      await this.setActiveHostId(next[0]?.id ?? null);
    }
  }

  async getActiveHostId(): Promise<string | null> {
    return this.readRaw(ACTIVE_KEY);
  }

  async setActiveHostId(hostId: string | null): Promise<void> {
    this.writeRaw(ACTIVE_KEY, hostId);
  }
}

