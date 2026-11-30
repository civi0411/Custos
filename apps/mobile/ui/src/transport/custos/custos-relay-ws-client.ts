import {
  CalmConnectionState,
  MicrotaskCandidateRacer,
  type PhysicalChannel,
} from '../../custos/rpc/StableLogicalRpcClient'
import type { AsyncAeadCipher } from '../../custos/crypto/WebCryptoAesGcmCipher'
import { CommandIdPolicy as RetryIdempotencyPolicy } from '@mobile-core/transport/TransportPorts'
import type { ConnectionState, ForegroundNudgeReason } from '../connection/connection-state'
import type { MobileConnectionPath } from '../connection/stable-logical-rpc-client'
import type { ConnectOptions } from '../rpc/direct-rpc-connect'
import type { RpcClient } from '../rpc/rpc-client-contract'
import type { RpcStreamSubscribeOptions } from '../rpc/rpc-client-stream-request'
import type { RpcResponse } from '../rpc/rpc-wire-types'
import type { SendRequestOptions } from '../rpc/unvalidated-rpc-request-port'
import {
  toMobileRpcResponse,
  translateToCustosRpc,
  tryHandleLocalUiOrDisabledRpc,
} from './custos-rpc-translator'
import { CustosHttpSseRpcClient } from './custos-http-sse-client'

/**
 * WebSocket client for `custos-cloud` blind E2EE relay (`ws://` or `wss://`).
 */
export class CustosRelayWsClient implements RpcClient {
  private ws: WebSocket | null = null
  private state: ConnectionState = 'connecting'
  private reconnectAttempt = 0
  private lastConnectedAt: number | null = null
  private lastInboundAt: number | null = null
  private closed = false
  private seq = 0
  private readonly calm = new CalmConnectionState(2000)
  private readonly stateListeners = new Set<(state: ConnectionState) => void>()
  private readonly eventListeners = new Set<(payload: unknown) => void>()
  private readonly pending = new Map<
    string,
    { resolve: (res: RpcResponse) => void; timer: ReturnType<typeof setTimeout> }
  >()

  constructor(
    private readonly wsUrl: string,
    private readonly deviceToken: string,
    private readonly options: ConnectOptions = {},
    private readonly cipher?: AsyncAeadCipher,
    private readonly requireE2ee = false
  ) {
    if (options.onStateChange) {
      this.stateListeners.add(options.onStateChange)
    }
    this.openSocket()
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

  private openSocket(): void {
    if (this.closed || typeof WebSocket === 'undefined') {
      return
    }
    this.publishState('connecting')
    const ws = new WebSocket(this.wsUrl)
    this.ws = ws
    ws.onopen = () => {
      if (this.closed) {
        ws.close()
        return
      }
      this.reconnectAttempt = 0
      this.lastConnectedAt = Date.now()
      this.calm.onConnected()
      this.publishState('connected')
    }
    ws.onmessage = (ev) => {
      this.lastInboundAt = Date.now()
      try {
        const parsed = JSON.parse(String(ev.data)) as Record<string, unknown>
        const id = typeof parsed.id === 'string' ? parsed.id : null
        if (id && this.pending.has(id)) {
          const entry = this.pending.get(id)!
          this.pending.delete(id)
          clearTimeout(entry.timer)
          entry.resolve(toMobileRpcResponse(id, parsed))
          return
        }
        for (const cb of this.eventListeners) {
          cb(parsed)
        }
      } catch {
        // Ignore malformed frame
      }
    }
    ws.onclose = () => {
      if (this.ws === ws) {
        this.ws = null
      }
      if (!this.closed) {
        this.reconnectAttempt += 1
        if (this.calm.onDisconnected() === 'degraded') {
          this.publishState('reconnecting')
        }
      }
    }
  }

  sendRequest(method: string, params?: unknown, options?: SendRequestOptions): Promise<RpcResponse> {
    const id = `relay-${++this.seq}-${Date.now()}`
    const translated = translateToCustosRpc(method, params)
    const local = tryHandleLocalUiOrDisabledRpc(method, translated.params)
    if (local.handled) {
      return Promise.resolve({ id, ok: true, result: local.result })
    }
    if (this.closed || !this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return Promise.resolve({
        id,
        ok: false,
        error: { code: 'transport_error', message: 'Relay WebSocket not connected' },
      })
    }
    const idempotentParams = RetryIdempotencyPolicy.ensureCommandId(
      translated.method,
      translated.params
    )
    if (this.requireE2ee && !this.cipher) {
      return Promise.resolve({
        id,
        ok: false,
        error: { code: 'e2ee_required', message: 'Refusing cleartext relay transmission without E2EE cipher' },
      })
    }
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        resolve({ id, ok: false, error: { code: 'timeout', message: 'Relay RPC timeout' } })
      }, options?.timeoutMs ?? 15_000)
      this.pending.set(id, { resolve, timer })
      const payload = JSON.stringify({
        id,
        method: translated.method,
        params: idempotentParams,
        token: this.deviceToken,
      })
      if (this.cipher) {
        void this.cipher
          .sealAsync(payload, 1)
          .then((ct) => this.ws?.send(JSON.stringify({ e2ee: true, epoch: 1, ct })))
          .catch((err: unknown) => {
            this.pending.delete(id)
            clearTimeout(timer)
            resolve({ id, ok: false, error: { code: 'e2ee_error', message: String(err) } })
          })
      } else {
        this.ws!.send(payload)
      }
    })
  }

  subscribe(
    _method: string,
    _params: unknown,
    onData: (result: unknown) => void,
    _options?: RpcStreamSubscribeOptions
  ): () => void {
    this.eventListeners.add(onData)
    return () => {
      this.eventListeners.delete(onData)
    }
  }

  updateTerminalSubscriptionViewport(): void {}
  getState = (): ConnectionState => this.state
  getReconnectAttempt = (): number => this.reconnectAttempt
  getLastConnectedAt = (): number | null => this.lastConnectedAt
  getLastInboundAt = (): number | null => this.lastInboundAt
  getActivePath = (): MobileConnectionPath => 'relay'
  getPendingPath = () => null

  onStateChange = (listener: (state: ConnectionState) => void): (() => void) => {
    this.stateListeners.add(listener)
    return () => this.stateListeners.delete(listener)
  }

  notifyForeground(_reason?: ForegroundNudgeReason): void {
    if (!this.closed && (!this.ws || this.ws.readyState !== WebSocket.OPEN)) {
      this.openSocket()
    }
  }

  close(): void {
    this.closed = true
    this.ws?.close()
    this.ws = null
    for (const [id, entry] of this.pending) {
      clearTimeout(entry.timer)
      entry.resolve({ id, ok: false, error: { code: 'closed', message: 'Client closed' } })
    }
    this.pending.clear()
    this.publishState('disconnected')
  }
}

/** Races LAN Direct HTTP/SSE against Cloud Relay WS using `MicrotaskCandidateRacer`. */
export async function raceCustosChannels(args: {
  hostId: string
  lanEndpoint?: string
  relayWsUrl?: string
  deviceToken: string
  options?: ConnectOptions
}): Promise<RpcClient> {
  const racer = new MicrotaskCandidateRacer()
  const toChannel = (client: RpcClient, kind: 'lan_direct' | 'e2ee_relay'): PhysicalChannel => ({
    kind,
    sendFrame: async (payload: string) => {
      const req = JSON.parse(payload) as { method: string; params?: Record<string, unknown> }
      const res = await client.sendRequest(req.method, req.params)
      return JSON.stringify(res.ok ? { result: res.result } : { error: res.error.message })
    },
    close: () => client.close(),
  })

  const created: { lan: RpcClient | null; relay: RpcClient | null } = { lan: null, relay: null }
  const chosen = await racer.race(
    args.hostId,
    async () => {
      if (!args.lanEndpoint) throw new Error('No LAN endpoint')
      const client = new CustosHttpSseRpcClient(args.lanEndpoint, args.deviceToken, args.options)
      created.lan = client
      const pong = await client.sendRequest('v1.ping', {}, { timeoutMs: 2500 })
      if (!pong.ok) {
        client.close()
        throw new Error('LAN ping failed')
      }
      return toChannel(client, 'lan_direct')
    },
    async () => {
      if (!args.relayWsUrl) throw new Error('No Relay URL')
      const client = new CustosRelayWsClient(args.relayWsUrl, args.deviceToken, args.options)
      created.relay = client
      return toChannel(client, 'e2ee_relay')
    }
  )

  if (chosen.kind === 'lan_direct' && created.lan) {
    created.relay?.close()
    return created.lan
  }
  if (created.relay) {
    created.lan?.close()
    return created.relay
  }
  throw new Error('No Custos transport channel succeeded')
}

