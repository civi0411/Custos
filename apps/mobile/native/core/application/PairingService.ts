import type { HostRecord, HostVaultPort, PairingOfferInput } from '../domain/pairing/PairingModels';
import type { DaemonTransportPort } from '../domain/transport/TransportPorts';

export class PairingService {
  constructor(
    private readonly vault: HostVaultPort,
    private readonly transport: DaemonTransportPort
  ) {}

  async listHosts(): Promise<HostRecord[]> {
    return this.vault.listHosts();
  }

  async getActiveHost(): Promise<HostRecord | null> {
    const [hosts, activeId] = await Promise.all([
      this.vault.listHosts(),
      this.vault.getActiveHostId(),
    ]);
    if (hosts.length === 0) return null;
    const match = activeId ? hosts.find((h) => h.id === activeId) : undefined;
    return match ?? hosts[0];
  }

  async activateHost(hostId: string): Promise<HostRecord | null> {
    const hosts = await this.vault.listHosts();
    const host = hosts.find((h) => h.id === hostId) ?? null;
    if (!host) return null;
    await this.vault.setActiveHostId(host.id);
    this.transport.configure(host.endpoint, host.deviceToken);
    return host;
  }

  async connectLocalDaemon(endpoint = 'http://127.0.0.1:3000'): Promise<HostRecord> {
    const clean = endpoint.trim().replace(/\/+$/, '');
    const res = await fetch(`${clean}/api/health`);
    if (!res.ok) {
      throw new Error(`Daemon health check failed (${res.status})`);
    }
    const host: HostRecord = {
      id: 'local-custos-daemon',
      name: 'Local Custos Daemon',
      endpoint: clean,
      deviceId: 'web-local-operator',
      deviceToken: '',
      transport: 'direct_lan',
      authorityEpoch: 1,
      lastConnectedAt: Date.now(),
    };
    await this.vault.saveHost(host);
    await this.vault.setActiveHostId(host.id);
    this.transport.configure(host.endpoint, host.deviceToken);
    return host;
  }

  async exchangePairingOffer(input: PairingOfferInput): Promise<HostRecord> {
    const clean = input.endpoint.trim().replace(/\/+$/, '');
    this.transport.configure(clean, '');
    const exchanged = await this.transport.call<{
      device_id: string;
      device_token: string;
      authority_epoch?: number;
      host_name?: string;
    }>('v1.pairing.exchange', {
      offer_id: input.offerId,
      exchange_secret: input.exchangeSecret,
      device_name: input.deviceName ?? 'Custos Mobile',
    });

    const host: HostRecord = {
      id: `paired-${exchanged.device_id}`,
      name: exchanged.host_name ?? 'Paired Custos Host',
      endpoint: clean,
      deviceId: exchanged.device_id,
      deviceToken: exchanged.device_token,
      transport: 'direct_lan',
      authorityEpoch: exchanged.authority_epoch ?? 1,
      lastConnectedAt: Date.now(),
    };
    await this.vault.saveHost(host);
    await this.vault.setActiveHostId(host.id);
    this.transport.configure(host.endpoint, host.deviceToken);
    return host;
  }

  async reconnectActiveHost(): Promise<boolean> {
    const host = await this.getActiveHost();
    if (!host) return false;
    this.transport.configure(host.endpoint, host.deviceToken);
    await this.transport.call('v1.health', {});
    return true;
  }

  async disconnectHost(): Promise<void> {
    this.transport.configure('', '');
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
}

