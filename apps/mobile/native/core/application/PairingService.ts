import type { HostRecord, HostVaultPort, ParsedPairingUri } from '../domain/MobileModels';
import type { DaemonTransportPort } from '../domain/TransportPorts';

function generateRandomPublicKeyHex(): string {
  const bytes = new Uint8Array(32);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export class PairingService {
  constructor(
    private readonly vault: HostVaultPort,
    private readonly transport: DaemonTransportPort,
  ) {}

  /**
   * Parses a `custos://pair?...` URI OR an `http(s)://.../?pair=...` / `http(s)://.../#pair=...`
   * web pairing link from Desktop Settings or Companion Gateway.
   */
  static parsePairingUri(raw: string): ParsedPairingUri | null {
    const trimmed = raw.trim();
    if (!trimmed) return null;

    if (/^https?:\/\//i.test(trimmed)) {
      try {
        const url = new URL(trimmed);
        const hashQuery = url.hash.replace(/^#\/?\??/, '');
        const hashParams = new URLSearchParams(hashQuery.includes('=') ? hashQuery : '');
        const pairParam = (url.searchParams.get('pair') || hashParams.get('pair') || '').trim();
        if (pairParam) {
          if (/^(custos:\/\/pair|https?:\/\/)/i.test(pairParam)) {
            const nested = PairingService.parsePairingUri(pairParam);
            if (nested) return nested;
            if (/^custos:\/\/pair/i.test(pairParam)) {
              const inner = new URL(pairParam.replace(/^custos:\/\//i, 'https://custos.local/'));
              const innerTicket = (inner.searchParams.get('ticket') || '').trim();
              if (innerTicket) {
                const epochRaw = inner.searchParams.get('epoch');
                return {
                  endpoint: url.origin.replace(/\/+$/, ''),
                  ticket: innerTicket,
                  hostId: inner.searchParams.get('host') || undefined,
                  publicKeyHex: inner.searchParams.get('pk') || undefined,
                  epoch: epochRaw ? Number(epochRaw) : undefined,
                };
              }
            }
          }
          const explicitLan = (
            url.searchParams.get('lan') ||
            url.searchParams.get('endpoint') ||
            hashParams.get('lan') ||
            hashParams.get('endpoint') ||
            url.origin
          ).trim();
          const epochRaw = url.searchParams.get('epoch') || hashParams.get('epoch');
          return {
            endpoint: explicitLan.replace(/\/+$/, ''),
            ticket: pairParam,
            hostId: url.searchParams.get('host') || hashParams.get('host') || undefined,
            publicKeyHex: url.searchParams.get('pk') || hashParams.get('pk') || undefined,
            epoch: epochRaw ? Number(epochRaw) : undefined,
          };
        }

        const directTicket = (
          url.searchParams.get('ticket') ||
          hashParams.get('ticket') ||
          ''
        ).trim();
        if (directTicket) {
          const explicitLan = (
            url.searchParams.get('lan') ||
            url.searchParams.get('endpoint') ||
            hashParams.get('lan') ||
            hashParams.get('endpoint') ||
            url.origin
          ).trim();
          const epochRaw = url.searchParams.get('epoch') || hashParams.get('epoch');
          return {
            endpoint: explicitLan.replace(/\/+$/, ''),
            ticket: directTicket,
            hostId: url.searchParams.get('host') || hashParams.get('host') || undefined,
            publicKeyHex: url.searchParams.get('pk') || hashParams.get('pk') || undefined,
            epoch: epochRaw ? Number(epochRaw) : undefined,
          };
        }
      } catch {
        return null;
      }
      return null;
    }

    if (!trimmed.toLowerCase().startsWith('custos://pair')) return null;
    try {
      const normalized = trimmed.replace(/^custos:\/\//i, 'https://custos.local/');
      const url = new URL(normalized);
      const ticket = (url.searchParams.get('ticket') || '').trim();
      const lan = (url.searchParams.get('lan') || url.searchParams.get('endpoint') || '').trim();
      if (!ticket || !lan) return null;
      const epochRaw = url.searchParams.get('epoch');
      return {
        endpoint: lan.replace(/\/+$/, ''),
        ticket,
        hostId: url.searchParams.get('host') || undefined,
        publicKeyHex: url.searchParams.get('pk') || undefined,
        epoch: epochRaw ? Number(epochRaw) : undefined,
      };
    } catch {
      return null;
    }
  }

  async listHosts(): Promise<HostRecord[]> {
    return this.vault.listHosts();
  }

  async getActiveHost(): Promise<HostRecord | null> {
    const [hosts, activeId] = await Promise.all([
      this.vault.listHosts(),
      this.vault.getActiveHostId(),
    ]);
    if (hosts.length === 0) return null;
    return (activeId ? hosts.find((h) => h.id === activeId) : undefined) ?? hosts[0];
  }

  async activateHost(hostId: string): Promise<HostRecord | null> {
    const hosts = await this.vault.listHosts();
    const host = hosts.find((h) => h.id === hostId) ?? null;
    if (!host) return null;
    await this.vault.setActiveHostId(host.id);
    this.transport.configure(host.endpoint, host.deviceToken);
    return host;
  }

  async connectLocalComputer(endpoint = 'http://127.0.0.1:3000'): Promise<HostRecord> {
    const clean = endpoint.trim().replace(/\/+$/, '');
    const res = await fetch(`${clean}/api/health`);
    const ct = res.headers?.get?.('content-type') || '';
    if (!res.ok || !ct.toLowerCase().includes('application/json')) {
      throw new Error("Couldn't connect to Custos on this computer.");
    }
    const body = (await res.json().catch(() => null)) as { status?: string } | null;
    if (!body || body.status !== 'ok') {
      throw new Error("Couldn't connect to Custos on this computer.");
    }
    const host: HostRecord = {
      id: 'local-computer',
      name: 'This Computer',
      endpoint: clean,
      deviceId: 'local-mobile-web',
      deviceToken: '',
      authorityEpoch: 1,
      isLocal: true,
      lastConnectedAt: Date.now(),
    };
    await this.vault.saveHost(host);
    await this.vault.setActiveHostId(host.id);
    this.transport.configure(host.endpoint, host.deviceToken);
    return host;
  }

  async pairWithTicket(input: {
    endpoint: string;
    ticket: string;
    deviceName?: string;
    hostName?: string;
    publicKeyHex?: string;
  }): Promise<HostRecord> {
    const clean = input.endpoint.trim().replace(/\/+$/, '');
    const ticket = input.ticket.trim();
    if (!clean || !ticket) {
      throw new Error('Enter both the computer address and pairing code');
    }
    const prevHost = await this.getActiveHost();
    const prevEndpoint = this.transport.getEndpoint() || prevHost?.endpoint || '';
    const prevToken = this.transport.getDeviceToken?.() ?? prevHost?.deviceToken ?? '';
    const publicKeyHex = input.publicKeyHex?.trim() || generateRandomPublicKeyHex();

    this.transport.configure(clean, '');
    let exchanged: {
      device_id?: string;
      deviceId?: string;
      device_token: string;
      host_id?: string;
      authority_epoch?: number;
    };
    try {
      exchanged = await this.transport.call('v1.pairing.exchange', {
        ticket,
        device_name: input.deviceName?.trim() || 'Custos Mobile',
        public_key_hex: publicKeyHex,
      });
    } catch (err) {
      this.transport.configure(prevEndpoint, prevToken);
      throw err;
    }

    const deviceId = exchanged.device_id || exchanged.deviceId || `mob_${Date.now()}`;
    const host: HostRecord = {
      id: `paired-${deviceId}`,
      name: input.hostName?.trim() || this.friendlyHostLabel(clean),
      endpoint: clean,
      deviceId,
      deviceToken: exchanged.device_token,
      authorityEpoch: exchanged.authority_epoch ?? 1,
      isLocal: false,
      lastConnectedAt: Date.now(),
    };
    await this.vault.saveHost(host);
    await this.vault.setActiveHostId(host.id);
    this.transport.configure(host.endpoint, host.deviceToken);
    return host;
  }

  async pairWithUri(rawUri: string, deviceName?: string): Promise<HostRecord> {
    const parsed = PairingService.parsePairingUri(rawUri);
    if (!parsed) {
      throw new Error('Invalid pairing link. Copy the pairing link from Desktop Settings.');
    }
    return this.pairWithTicket({
      endpoint: parsed.endpoint,
      ticket: parsed.ticket,
      deviceName,
      publicKeyHex: parsed.publicKeyHex,
    });
  }

  async reconnectActiveHost(): Promise<boolean> {
    const host = await this.getActiveHost();
    if (!host) return false;
    this.transport.configure(host.endpoint, host.deviceToken);
    await this.transport.call('v1.health', {});
    return true;
  }

  async forgetHost(hostId: string): Promise<void> {
    await this.vault.removeHost(hostId);
    const next = await this.getActiveHost();
    if (next) {
      this.transport.configure(next.endpoint, next.deviceToken);
    } else {
      this.transport.configure('', '');
    }
  }

  private friendlyHostLabel(endpoint: string): string {
    try {
      const host = new URL(endpoint).hostname;
      if (host === '127.0.0.1' || host === 'localhost') return 'This Computer';
      return `Desktop (${host})`;
    } catch {
      return 'Paired Desktop';
    }
  }
}
