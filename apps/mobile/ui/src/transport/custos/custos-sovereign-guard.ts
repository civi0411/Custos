import { PersonaCommandHub } from '../../custos/features/PersonaCommandHub'
import { PersonaGroupRoomClient } from '../../custos/features/PersonaGroupRoom'
import { SovereignCommandDeck } from '../../custos/features/SovereignCommandDeck'
import { salvageRpcResult, type StableLogicalRpcClient } from '../../custos/rpc/StableLogicalRpcClient'
import type { RpcClient } from '../rpc/rpc-client-contract'

/**
 * Adapts any `RpcClient` (LAN HTTP/SSE or Relay) to `SovereignCommandDeck`,
 * `PersonaCommandHub`, and `PersonaGroupRoomClient`.
 */
export function createCustosSovereignServices(client: RpcClient) {
  const rpcAdapter = {
    request: async <T = unknown>(
      method: string,
      params: Record<string, unknown> = {},
      guard?: (v: unknown) => v is T
    ): Promise<T> => {
      const resp = await client.sendRequest(method, params)
      if (!resp.ok) {
        throw new Error(resp.error.message)
      }
      return salvageRpcResult<T>(JSON.stringify({ result: resp.result }), guard)
    },
  } as unknown as StableLogicalRpcClient

  return {
    deck: new SovereignCommandDeck(rpcAdapter),
    personas: new PersonaCommandHub(rpcAdapter),
    rooms: new PersonaGroupRoomClient(rpcAdapter),
  }
}

