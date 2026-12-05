import '../host-catalog/host-profile'
import {
  PairingOfferSchema,
  type PairingOffer
} from '@custos-shared/remote-runtime/pairing/mobile-relay-pairing-offer'
import { normalizePairingBase64 } from '@custos-shared/remote-runtime/pairing/mobile-pairing-base64'
import { PAIRING_INPUT_MAX_CHARACTERS } from '@custos-shared/remote-runtime/pairing/mobile-pairing-protocol-limits'

// Keep parsing aligned with src/shared/pairing.ts; use mobile base64 APIs instead of Node Buffer.

export function decodePairingUrl(url: string): PairingOffer | null {
  try {
    const code = extractPairingCodeFromUrl(url)
    if (!code) {
      return null
    }
    return decodePairingBase64(code)
  } catch {
    return null
  }
}

// Share custom-scheme extraction across camera, paste and external deep-link pairing.
export function extractPairingCodeFromUrl(url: string): string | null {
  if (url.length > PAIRING_INPUT_MAX_CHARACTERS) {
    return null
  }
  const trimmed = url.trim()
  const match = /^(?:orca|custos):\/\/([^/?#]*)([^?#]*)?/i.exec(trimmed)
  if (!match) {
    return null
  }
  const host = match[1]?.toLowerCase()
  const pathname = match[2] ?? ''
  if (host !== 'pair' || (pathname !== '' && pathname !== '/')) {
    return null
  }

  const rest = trimmed.slice(match[0].length)
  const queryIndex = rest.indexOf('?')
  if (queryIndex !== -1) {
    const query = rest.slice(queryIndex + 1).split('#')[0] ?? ''
    const params = new URLSearchParams(query)
    const code = params.get('code')
    if (code) {
      return code
    }
    const ticket = params.get('ticket')
    if (ticket) {
      return ticket
    }
  }
  const hashIndex = rest.indexOf('#')
  if (hashIndex !== -1) {
    return rest.slice(hashIndex + 1) || null
  }
  return null
}

export function parsePairingCode(input: string): PairingOffer | null {
  if (input.length > PAIRING_INPUT_MAX_CHARACTERS) {
    return null
  }
  const trimmed = input.trim()
  if (!trimmed) {
    return null
  }
  try {
    if (/^(?:orca|custos):\/\//i.test(trimmed)) {
      const custMatch = /^custos:\/\/pair\?(.+)$/i.exec(trimmed)
      if (custMatch) {
        const params = new URLSearchParams(custMatch[1].split('#')[0] ?? '')
        const ticket = params.get('ticket')
        if (ticket) {
          const lan = params.get('lan') || undefined
          const relay = params.get('relay') || undefined
          const host = params.get('host') || 'Custos Host'
          const pk = params.get('pk') || ''
          return {
            version: 1,
            token: ticket,
            serverPublicKeyB64: pk,
            daemonName: host,
            lanUrl: lan,
            relayUrl: relay,
          } as unknown as PairingOffer
        }
      }
      return decodePairingUrl(trimmed)
    }
    return decodePairingBase64(trimmed)
  } catch {
    return null
  }
}

function decodePairingBase64(base64url: string): PairingOffer {
  // Restore desktop-stripped QR padding for runtimes that reject unpadded atob input.
  const json = atob(normalizePairingBase64(base64url))
  return PairingOfferSchema.parse(JSON.parse(json))
}
