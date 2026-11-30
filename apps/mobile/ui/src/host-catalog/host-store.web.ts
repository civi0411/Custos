import { readPageHostProfile } from '../mobile-web-shell/bridge/page-lifecycle/page-host-profile'
import type { MobileRelayEndpoint } from '@custos-shared/remote-runtime/relay/mobile-relay-credential-contract'
import type { HostCatalogEntry, HostProfile } from './host-profile'

const STORAGE_KEY = 'custos.mobile.hosts.v1'

export class RelayRoutingHostRemovedError extends Error {
  constructor(hostId: string) {
    super(`Host removed during relay routing: ${hostId}`)
    this.name = 'RelayRoutingHostRemovedError'
  }
}

function readStoredHosts(): HostProfile[] {
  if (typeof window === 'undefined' || !window.localStorage) {
    return []
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as HostProfile[]) : []
  } catch {
    return []
  }
}

function writeStoredHosts(hosts: HostProfile[]): void {
  if (typeof window === 'undefined' || !window.localStorage) {
    return
  }
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(hosts))
  } catch {
    // Ignore storage quota errors
  }
}

function pageOrStoredHosts(): HostProfile[] {
  const pageHost = readPageHostProfile()
  if (pageHost !== null) {
    return [{ ...pageHost, deviceToken: '', publicKeyB64: '' }]
  }
  return readStoredHosts()
}

export const loadHosts = (): Promise<HostProfile[]> => Promise.resolve(pageOrStoredHosts())

export const peekHosts = (): HostProfile[] | null => pageOrStoredHosts()

export const loadHostCatalog = (): Promise<HostCatalogEntry[]> =>
  Promise.resolve(
    pageOrStoredHosts().map((profile) => ({
      ...profile,
      credentialStatus: 'ready' as const,
      profile,
    }))
  )

export const savePairedHost = (host: HostProfile): Promise<void> => {
  const existing = readStoredHosts().filter((h) => h.id !== host.id)
  writeStoredHosts([host, ...existing])
  return Promise.resolve()
}

export const setRelayRouting = (hostId: string, relay: MobileRelayEndpoint): Promise<void> => {
  const hosts = readStoredHosts()
  const idx = hosts.findIndex((h) => h.id === hostId)
  if (idx < 0) {
    return Promise.reject(new RelayRoutingHostRemovedError(hostId))
  }
  hosts[idx] = { ...hosts[idx], relay }
  writeStoredHosts(hosts)
  return Promise.resolve()
}

export const removeHost = (hostId: string): Promise<void> => {
  writeStoredHosts(readStoredHosts().filter((h) => h.id !== hostId))
  return Promise.resolve()
}

export function updateHostNameAndEndpoint(
  hostId: string,
  updates: { personalName?: string | null; endpoint?: string }
): Promise<void> {
  const hosts = readStoredHosts().map((h) =>
    h.id === hostId
      ? {
          ...h,
          ...(updates.personalName !== undefined ? { name: updates.personalName ?? h.name } : {}),
          ...(updates.endpoint !== undefined ? { endpoint: updates.endpoint } : {}),
        }
      : h
  )
  writeStoredHosts(hosts)
  return Promise.resolve()
}

export function resolvePairingHostIdentity(hostId: string): Promise<HostProfile | null> {
  return Promise.resolve(readStoredHosts().find((h) => h.id === hostId) ?? null)
}

export function retryPendingHostCredentialCleanup(): Promise<void> {
  return Promise.resolve()
}
