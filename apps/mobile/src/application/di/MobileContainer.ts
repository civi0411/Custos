import * as CustosCore from '../../custos'
import {
  AuthorityEpochWatcher,
  CustosMobileHostSession,
  DoubleQueueTerminalBridge,
  NativeE2eeCodec,
  PersonaCommandHub,
  PersonaGroupRoomClient,
  SovereignCommandDeck,
  StableLogicalRpcClient,
  WebCryptoAesGcmCipher,
} from '../../custos'
import { AuthorityEpochPolicy, RetryIdempotencyPolicy, TriagePriorityPolicy } from '../../domain/policies/CustosPolicies'
import type { IKeyValueStore, ISecureVault } from '../../domain/ports/CustosPorts'
import { WebKeyValueStoreAdapter, WebSecureVaultAdapter } from '../../infrastructure/storage/WebStorageAdapters'
import { CUSTOS_PALETTES, WORKBENCH_ACCENTS } from '../../infrastructure/theme/CustosTokens'
import { CustosHttpSseRpcClient } from '../../transport/custos/custos-http-sse-client'
import { raceCustosChannels } from '../../transport/custos/custos-relay-ws-client'
import { createCustosSovereignServices } from '../../transport/custos/custos-sovereign-guard'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'

/**
 * Layer 2 (Application — Composition Root):
 * Single DI container uniting `src/custos/` OOP core, Domain policies, and Transport/Storage adapters.
 */
export class MobileContainer {
  readonly vault: ISecureVault
  readonly kv: IKeyValueStore
  readonly epochWatcher = new AuthorityEpochWatcher()
  readonly terminalBridge = new DoubleQueueTerminalBridge()
  readonly palettes = CUSTOS_PALETTES
  readonly workbenchAccents = WORKBENCH_ACCENTS

  constructor(deps?: { vault?: ISecureVault; kv?: IKeyValueStore }) {
    this.vault = deps?.vault ?? new WebSecureVaultAdapter()
    this.kv = deps?.kv ?? new WebKeyValueStoreAdapter()
  }

  createLanClient(endpoint: string, deviceToken = ''): RpcClient {
    return new CustosHttpSseRpcClient(endpoint, deviceToken)
  }

  connectAuto(args: { hostId: string; lanEndpoint?: string; relayWsUrl?: string; deviceToken: string }) {
    return raceCustosChannels(args)
  }

  createSovereignServices(client: RpcClient) {
    return createCustosSovereignServices(client)
  }

  createHostSession(
    keyPair: { publicKeyHex: string; secretKeyHex: string; epoch: number },
    cryptoKey?: unknown
  ) {
    const cipher = cryptoKey ? new WebCryptoAesGcmCipher(cryptoKey) : undefined
    return new CustosMobileHostSession(keyPair, cipher)
  }

  static readonly policies = {
    triage: TriagePriorityPolicy,
    epoch: AuthorityEpochPolicy,
    retry: RetryIdempotencyPolicy,
  }

  static readonly coreExports = {
    ...CustosCore,
    NativeE2eeCodec,
    PersonaCommandHub,
    PersonaGroupRoomClient,
    SovereignCommandDeck,
    StableLogicalRpcClient,
  }
}

let sharedContainer: MobileContainer | null = null

export function getMobileContainer(): MobileContainer {
  if (!sharedContainer) {
    sharedContainer = new MobileContainer()
  }
  return sharedContainer
}
