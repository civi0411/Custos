import { DirectRpcClient } from './direct-rpc-client'
import { CustosHttpSseRpcClient } from '../custos/custos-http-sse-client'
import { CustosRelayWsClient } from '../custos/custos-relay-ws-client'
import type { ConnectionLogSink } from '../../diagnostics/connection/connection-log-types'
import type { ConnectionState } from '../connection/connection-state'
import type { RpcClient } from './rpc-client-contract'

export type ConnectOptions = {
  onStateChange?: (state: ConnectionState) => void
  onLog?: ConnectionLogSink
  /** The paired host, so the capabilities its loaded page declares are advertised too. */
  hostId?: string
}

export function connect(
  endpoint: string,
  deviceToken: string,
  serverPublicKeyB64: string,
  optionsOrLegacy?: ConnectOptions | ((state: ConnectionState) => void)
): RpcClient {
  const options: ConnectOptions =
    typeof optionsOrLegacy === 'function'
      ? { onStateChange: optionsOrLegacy }
      : (optionsOrLegacy ?? {})
  if (/^https?:\/\//i.test(endpoint.trim())) {
    return new CustosHttpSseRpcClient(endpoint, deviceToken, options)
  }
  if (/^wss?:\/\/.+\/ws\/mobile/i.test(endpoint.trim())) {
    return new CustosRelayWsClient(endpoint, deviceToken, options)
  }
  return new DirectRpcClient(endpoint, deviceToken, serverPublicKeyB64, options)
}
