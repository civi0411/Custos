import type { IKeyValueStore, ISecureVault } from '../../domain/ports/CustosPorts'

/**
 * Layer 3 (Infrastructure): Web/Universal Vault & KeyValue adapters
 * backed by browser localStorage with in-memory fallback for SSR/tests.
 */
export class WebKeyValueStoreAdapter implements IKeyValueStore {
  private readonly mem = new Map<string, string>()

  async getItem(key: string): Promise<string | null> {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem(key)
    }
    return this.mem.get(key) ?? null
  }

  async setItem(key: string, value: string): Promise<void> {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(key, value)
      return
    }
    this.mem.set(key, value)
  }

  async removeItem(key: string): Promise<void> {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(key)
      return
    }
    this.mem.delete(key)
  }
}

export class WebSecureVaultAdapter implements ISecureVault {
  private readonly store = new WebKeyValueStoreAdapter()

  getSecret(key: string): Promise<string | null> {
    return this.store.getItem(`custos.vault.${key}`)
  }

  setSecret(key: string, value: string): Promise<void> {
    return this.store.setItem(`custos.vault.${key}`, value)
  }

  deleteSecret(key: string): Promise<void> {
    return this.store.removeItem(`custos.vault.${key}`)
  }
}

