import { CalmConnectionState } from '../../custos/rpc/StableLogicalRpcClient'
import { CommandIdPolicy as RetryIdempotencyPolicy } from '@mobile-core/domain/transport/TransportPorts'
import type { ConnectionState, ForegroundNudgeReason } from '../connection/connection-state'
import type { RpcClient } from '../rpc/rpc-client-contract'
import type { RpcStreamSubscribeOptions } from '../rpc/rpc-client-stream-request'
import type { RpcResponse } from '../rpc/rpc-wire-types'
import type { SendRequestOptions } from '../rpc/unvalidated-rpc-request-port'
import type { ConnectOptions } from '../rpc/direct-rpc-connect'
import {
  toMobileRpcResponse,
  translateToCustosRpc,
  tryHandleLocalUiOrDisabledRpc,
} from './custos-rpc-translator'

/**
 * Direct LAN / Tailscale HTTP + SSE client for `custos-daemon`.
 * Enforces `X-Custos-Caller-Scope: mobile` and maps Orca `RpcClient` semantics cleanly.
 */
export class CustosHttpSseRpcClient implements RpcClient {
  private readonly baseUrl: string
  private state: ConnectionState = 'connecting'
  private reconnectAttempt = 0
  private lastConnectedAt: number | null = null
  private lastInboundAt: number | null = null
  private closed = false
  private seq = 0
  private readonly calm = new CalmConnectionState(2000)
  private readonly stateListeners = new Set<(state: ConnectionState) => void>()
  private readonly eventListeners = new Set<(payload: unknown) => void>()
  private sseAbort: AbortController | null = null

  constructor(
    endpoint: string,
    private readonly deviceToken: string,
    private readonly options: ConnectOptions = {}
  ) {
    this.baseUrl = endpoint.replace(/\/+$/, '')
    if (options.onStateChange) {
      this.stateListeners.add(options.onStateChange)
    }
    void this.probeAndConnect()
  }

  private publishState(next: ConnectionState): void {
    if (this.state === next) {
      return
    }
    this.state = next
    for (const listener of this.stateListeners) {
      listener(next)
    }
  }

  private authHeaders(): Record<string, string> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-Custos-Caller-Scope': 'mobile',
    }
    if (this.deviceToken.trim().length > 0) {
      headers['Authorization'] = `Bearer ${this.deviceToken.trim()}`
      headers['X-Custos-Token'] = this.deviceToken.trim()
    }
    return headers
  }

  private async probeAndConnect(): Promise<void> {
    if (this.closed) {
      return
    }
    this.publishState('connecting')
    const ping = await this.sendRequest('v1.ping', {}, { timeoutMs: 4000 })
    if (this.closed) {
      return
    }
    if (ping.ok) {
      this.reconnectAttempt = 0
      this.lastConnectedAt = Date.now()
      this.calm.onConnected()
      this.publishState('connected')
      this.startGlobalSse()
    } else {
      this.reconnectAttempt += 1
      if (this.calm.onDisconnected() === 'degraded') {
        this.publishState('reconnecting')
      }
    }
  }

  private startGlobalSse(): void {
    if (this.closed || this.sseAbort !== null || typeof EventSource === 'undefined') {
      return
    }
    const tokenQuery = this.deviceToken.trim()
      ? `?token=${encodeURIComponent(this.deviceToken.trim())}`
      : ''
    const es = new EventSource(`${this.baseUrl}/api/events/global${tokenQuery}`)
    const abort = new AbortController()
    this.sseAbort = abort
    abort.signal.addEventListener('abort', () => es.close(), { once: true })

    es.addEventListener('daemon', (ev) => {
      this.lastInboundAt = Date.now()
      try {
        const parsed: unknown = JSON.parse((ev as MessageEvent<string>).data)
        for (const cb of this.eventListeners) {
          cb(parsed)
        }
      } catch {
        // Ignore malformed SSE event payload
      }
    })
    es.onerror = () => {
      es.close()
      if (this.sseAbort === abort) {
        this.sseAbort = null
      }
      if (!this.closed) {
        setTimeout(() => {
          if (!this.closed && this.sseAbort === null) {
            this.startGlobalSse()
          }
        }, 3000)
      }
    }
  }

  async sendRequest(
    method: string,
    params?: unknown,
    options?: SendRequestOptions
  ): Promise<RpcResponse> {
    const id = `custos-${++this.seq}-${Date.now()}`
    if (this.closed) {
      return { id, ok: false, error: { code: 'closed', message: 'Client closed' } }
    }
    const translated = translateToCustosRpc(method, params)
    const local = tryHandleLocalUiOrDisabledRpc(method, translated.params)
    if (local.handled) {
      return { id, ok: true, result: local.result }
    }
    const controller = new AbortController()
    const timeoutMs = options?.timeoutMs ?? 15_000
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    options?.signal?.addEventListener('abort', () => controller.abort(), { once: true })

    try {
      options?.beforeSend?.()
      const idempotentParams = RetryIdempotencyPolicy.ensureCommandId(
        translated.method,
        translated.params
      )
      const res = await fetch(`${this.baseUrl}/api/rpc`, {
        method: 'POST',
        headers: this.authHeaders(),
        body: JSON.stringify({ id, method: translated.method, params: idempotentParams }),
        signal: controller.signal,
      })
      const json: unknown = await res.json()
      this.lastInboundAt = Date.now()
      if (res.status === 401) {
        this.publishState('auth-failed')
        return { id, ok: false, error: { code: 'unauthorized', message: 'Invalid IPC token' } }
      }
      this.calm.onConnected()
      if (this.state !== 'connected') {
        this.lastConnectedAt = Date.now()
        this.publishState('connected')
      }
      return toMobileRpcResponse(id, json, method)
    } catch (err) {
      if (this.calm.onDisconnected() === 'degraded' && !this.closed) {
        this.publishState('reconnecting')
      }
      const message = err instanceof Error ? err.message : 'Network request failed'
      return { id, ok: false, error: { code: 'transport_error', message } }
    } finally {
      clearTimeout(timer)
    }
  }

  subscribe(
    method: string,
    _params: unknown,
    onData: (result: unknown) => void,
    _options?: RpcStreamSubscribeOptions
  ): () => void {
    this.eventListeners.add(onData)
    this.startGlobalSse()
    void this.options
    void method
    return () => {
      this.eventListeners.delete(onData)
    }
  }

  updateTerminalSubscriptionViewport(): void {}

  getState = (): ConnectionState => this.state
  getReconnectAttempt = (): number => this.reconnectAttempt
  getLastConnectedAt = (): number | null => this.lastConnectedAt
  getLastInboundAt = (): number | null => this.lastInboundAt
  getActivePath = () => (/^https?:\/\/100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(this.baseUrl) ? 'tailscale' : 'lan') as 'lan' | 'tailscale'
  getPendingPath = () => null

  onStateChange = (listener: (state: ConnectionState) => void): (() => void) => {
    this.stateListeners.add(listener)
    return () => {
      this.stateListeners.delete(listener)
    }
  }

  notifyForeground(_reason?: ForegroundNudgeReason): void {
    if (!this.closed) {
      void this.probeAndConnect()
    }
  }

  probeLivenessNow = (): void => {
    void this.probeAndConnect()
  }

  close(): void {
    this.closed = true
    this.sseAbort?.abort()
    this.sseAbort = null
    this.eventListeners.clear()
    this.publishState('disconnected')
  }
}

