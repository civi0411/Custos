export interface ParsedPairingQr {
  version: number;
  hostNodeId: string;
  endpoint: string;
  ticket: string;
  hostEd25519PkHex: string;
  hostX25519PkHex: string;
  sasPreview: string;
}

export function parsePairingQrUri(rawUri: string): ParsedPairingQr {
  const url = new URL(rawUri.trim());
  if (url.protocol !== 'custos:') {
    throw new Error(`Unsupported pairing URI scheme: ${url.protocol}`);
  }
  const hostNodeId = url.searchParams.get('host') ?? '';
  const endpoint = url.searchParams.get('ep') ?? '';
  const ticket = url.searchParams.get('t') ?? '';
  const hostEd25519PkHex = url.searchParams.get('ed') ?? '';
  const hostX25519PkHex = url.searchParams.get('x') ?? '';
  const sasPreview = url.searchParams.get('sas') ?? '';
  if (!hostNodeId || !ticket || !hostEd25519PkHex) {
    throw new Error('Incomplete pairing QR payload');
  }
  return {
    version: Number(url.searchParams.get('v') ?? '1'),
    hostNodeId,
    endpoint,
    ticket,
    hostEd25519PkHex,
    hostX25519PkHex,
    sasPreview,
  };
}

export function deriveSasCode(hostPkHex: string, mobilePkHex: string, ticket: string): string {
  const alphabet = '0123456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  const input = `${hostPkHex.toLowerCase()}|${mobilePkHex.toLowerCase()}|${ticket}`;
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  const chars: string[] = [];
  for (let i = 0; i < 6; i += 1) {
    h = (Math.imul(h, 1664525) + 1013904223) >>> 0;
    chars.push(alphabet[h % alphabet.length]);
  }
  return `${chars.slice(0, 3).join('')}-${chars.slice(3, 6).join('')}`;
}
