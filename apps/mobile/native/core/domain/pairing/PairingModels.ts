export type TransportKind = 'direct_lan' | 'relay_e2ee';

export interface HostRecord {
  id: string;
  name: string;
  endpoint: string;
  deviceId: string;
  deviceToken: string;
  transport: TransportKind;
  authorityEpoch: number;
  lastConnectedAt?: number;
}

export interface PairingOfferInput {
  endpoint: string;
  offerId: string;
  exchangeSecret: string;
  deviceName?: string;
}

export class AuthorityEpochPolicy {
  static isTokenStale(tokenEpoch: number, currentEpoch: number): boolean {
    return tokenEpoch < currentEpoch;
  }

  static nextEpoch(currentEpoch: number): number {
    return Math.max(1, currentEpoch + 1);
  }
}

export interface HostVaultPort {
  listHosts(): Promise<HostRecord[]>;
  saveHost(host: HostRecord): Promise<void>;
  removeHost(hostId: string): Promise<void>;
  getActiveHostId(): Promise<string | null>;
  setActiveHostId(hostId: string | null): Promise<void>;
}

