import type { RpcResponse } from '../../transport/rpc/rpc-wire-types'

/**
 * Layer 1 (Domain — Ports): Dependency-Inversion interfaces isolating Domain/Application
 * from Expo, React Native, AsyncStorage, WebCrypto, and HTTP/WS transport details.
 */

export interface IRpcTransport {
  sendRequest(method: string, params?: unknown, options?: { timeoutMs?: number }): Promise<RpcResponse>
  subscribe(method: string, params: unknown, onData: (result: unknown) => void): () => void
  close(): void
}

export interface ISecureVault {
  getSecret(key: string): Promise<string | null>
  setSecret(key: string, value: string): Promise<void>
  deleteSecret(key: string): Promise<void>
}

export interface IKeyValueStore {
  getItem(key: string): Promise<string | null>
  setItem(key: string, value: string): Promise<void>
  removeItem(key: string): Promise<void>
}

export interface IPlatformCapabilities {
  readonly isWeb: boolean
  copyText(text: string): Promise<boolean>
  triggerHaptic(kind: 'light' | 'medium' | 'success' | 'warning'): void
  openExternalUrl(url: string): Promise<boolean>
}

