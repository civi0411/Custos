/**
 * Single-Host Command Deck & QR Pairing + WebShell Bridge (ported cleanly from Orca Mobile structure).
 */

import { AuthorityEpochWatcher, NativeE2eeCodec, type E2eeKeyPair } from '../crypto/NativeE2eeCodec';
import type { AsyncAeadCipher } from '../crypto/WebCryptoAesGcmCipher';
import { PersonaCommandHub } from '../features/PersonaCommandHub';
import { PersonaGroupRoomClient } from '../features/PersonaGroupRoom';
import { SovereignCommandDeck } from '../features/SovereignCommandDeck';
import { StableLogicalRpcClient } from '../rpc/StableLogicalRpcClient';

export interface CustosPairingUri {
  readonly hostId: string
  readonly lanEndpoint?: string
  readonly relayUrl?: string
  readonly publicKeyHex: string
  readonly epoch: number
  readonly ticket?: string
}

export function parseCustosPairingUri(rawUri: string): CustosPairingUri {
  if (!rawUri.startsWith('custos://pair?')) {
    throw new Error('Invalid Custos pairing URI scheme');
  }
  const query = rawUri.slice('custos://pair?'.length);
  const pairs = new Map<string, string>();
  for (const part of query.split('&')) {
    const eq = part.indexOf('=');
    if (eq > 0) {
      pairs.set(decodeURIComponent(part.slice(0, eq)), decodeURIComponent(part.slice(eq + 1)));
    }
  }
  const hostId = pairs.get('host');
  const publicKeyHex = pairs.get('pk');
  const epochRaw = Number(pairs.get('epoch') ?? '1');
  if (!hostId || !publicKeyHex || !Number.isFinite(epochRaw) || epochRaw < 1) {
    throw new Error('Custos pairing URI missing host, pk, or valid epoch');
  }
  return {
    hostId,
    lanEndpoint: pairs.get('lan'),
    relayUrl: pairs.get('relay'),
    publicKeyHex,
    epoch: Math.floor(epochRaw),
    ticket: pairs.get('ticket'),
  };
}

export async function exchangeCustosPairingTicket(
  uri: CustosPairingUri,
  deviceName: string,
  clientPublicKeyHex: string
): Promise<{ deviceId: string; deviceToken: string; authorityEpoch: number }> {
  if (!uri.lanEndpoint || !uri.ticket) {
    throw new Error('Custos pairing URI missing lan endpoint or one-time ticket');
  }
  const base = uri.lanEndpoint.replace(/\/+$/, '');
  const res = await fetch(`${base}/api/rpc`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Custos-Caller-Scope': 'mobile' },
    body: JSON.stringify({
      id: `pair-${Date.now()}`,
      method: 'v1.pairing.exchange',
      params: {
        ticket: uri.ticket,
        device_name: deviceName,
        public_key_hex: clientPublicKeyHex,
      },
    }),
  });
  const json = (await res.json()) as {
    result?: { device_id?: string; device_token?: string; authority_epoch?: number };
    error?: string;
  };
  if (json.error || !json.result?.device_token || !json.result?.device_id) {
    throw new Error(json.error ?? 'Custos pairing exchange failed');
  }
  return {
    deviceId: json.result.device_id,
    deviceToken: json.result.device_token,
    authorityEpoch: json.result.authority_epoch ?? uri.epoch,
  };
}

export class CustosMobileHostSession {
  readonly rpc = new StableLogicalRpcClient();
  readonly deck = new SovereignCommandDeck(this.rpc);
  readonly personas = new PersonaCommandHub(this.rpc);
  readonly rooms = new PersonaGroupRoomClient(this.rpc);
  readonly epochWatcher = new AuthorityEpochWatcher();
  readonly e2ee: NativeE2eeCodec;

  constructor(keyPair: E2eeKeyPair, asyncCipher?: AsyncAeadCipher) {
    this.e2ee = new NativeE2eeCodec(keyPair, undefined, this.epochWatcher, asyncCipher);
  }

  observeHostEpoch(epoch: number, onRevoked: () => void): void {
    this.epochWatcher.observeEpoch(epoch, onRevoked);
  }
}

