import type { BridgeRpcClient } from '../../mobile-web-shell/bridge/client-state/bridge-rpc-client-contract'
import type { BridgeShellSession } from '../../mobile-web-shell/bridge/client-state/bridge-client-session'
import { ZERO_SAFE_AREA_INSETS } from '../../mobile-web-shell/bridge/page-geometry/bridge-safe-area-insets'
import type { ConnectionState } from '../connection/connection-state'
import type { MobileConnectionPath } from '../connection/stable-logical-rpc-client'
import type { RelayHostReachability } from '../relay/relay-host-reachability'
import type { RpcResponse, RpcSuccess } from '../rpc/rpc-wire-types'
import { CustosHttpSseRpcClient } from './custos-http-sse-client'
import { loadHosts } from '../../host-catalog/host-store'

/**
 * Standalone browser `BridgeRpcClient` adapter used when `apps/mobile` runs
 * directly in a browser (outside the native `OrcaMobileWebShell` WebView).
 * Routes RPCs through `CustosHttpSseRpcClient` to the active Custos daemon.
 */
export function createStandaloneWebBridgeClient(
  defaultEndpoint = 'http://127.0.0.1:3000',
  defaultToken = ''
): BridgeRpcClient {
  let inner = new CustosHttpSseRpcClient(defaultEndpoint, defaultToken)
  let currentEndpoint = defaultEndpoint
  const stateListeners = new Set<(state: ConnectionState) => void>()
  const pathListeners = new Set<() => void>()
  let unsubInner = inner.onStateChange((s) => {
    for (const l of stateListeners) l(s)
  })

  const refreshFromStoredHosts = async () => {
    const hosts = await loadHosts()
    const first = hosts[0]
    if (first?.endpoint && first.endpoint !== currentEndpoint && /^https?:\/\//i.test(first.endpoint)) {
      unsubInner()
      inner.close()
      currentEndpoint = first.endpoint
      inner = new CustosHttpSseRpcClient(first.endpoint, first.deviceToken ?? '')
      unsubInner = inner.onStateChange((s) => {
        for (const l of stateListeners) l(s)
      })
      for (const l of pathListeners) l()
    }
  }
  void refreshFromStoredHosts()

  const noopUnsub = () => () => {}
  const session: BridgeShellSession = {
    buildId: 'custos-web-standalone',
    sessionId: 'standalone-web',
    host: null,
    route: null,
    ownsHostArea: false,
    safeAreaInsets: ZERO_SAFE_AREA_INSETS,
    keyboardInset: 0,
    colorScheme: 'dark',
    pageGeometry: { occlusions: [], sideRail: false },
    foldDivision: null,
    terminalKeyRail: [],
    uiLocale: null,
    grants: {
      rpc: { maxPendingRequests: 32, maxSubscriptions: 16 },
      native: ['native.clipboard.write', 'native.clipboard.read', 'native.link.open'],
    },
    pageRoutes: [],
    pageRouteGrants: [],
    storage: {},
    storageOversize: [],
    hostStatus: { protocolVersion: 1, capabilities: ['sovereign-personas.v1'] },
  }

  return {
    sendRequest: (method, params, options): Promise<RpcResponse> =>
      inner.sendRequest(method, params, options),
    subscribe: (method, params, onData, options) => inner.subscribe(method, params, onData, options),
    updateTerminalSubscriptionViewport: () => {},
    getState: () => inner.getState(),
    getReconnectAttempt: () => inner.getReconnectAttempt(),
    getLastConnectedAt: () => inner.getLastConnectedAt(),
    getLastInboundAt: () => inner.getLastInboundAt(),
    getActivePath: (): MobileConnectionPath => inner.getActivePath(),
    getPendingPath: (): MobileConnectionPath | null => inner.getPendingPath(),
    getRelayHostReachability: (): RelayHostReachability => 'connecting',
    onConnectionPathChange: (listener) => {
      pathListeners.add(listener)
      return () => pathListeners.delete(listener)
    },
    getShellHostStatus: () => ({ protocolVersion: 1, capabilities: ['sovereign-personas.v1'] }),
    onStateChange: (listener) => {
      stateListeners.add(listener)
      return () => stateListeners.delete(listener)
    },
    notifyForeground: (reason) => inner.notifyForeground(reason),
    probeLivenessNow: () => inner.probeLivenessNow(),
    close: () => {
      unsubInner()
      inner.close()
    },
    onReady: noopUnsub,
    onRouteUpdate: noopUnsub,
    onStorageUpdate: noopUnsub,
    onSafeAreaInsetsUpdate: noopUnsub,
    onKeyboardInsetUpdate: noopUnsub,
    onColorSchemeUpdate: noopUnsub,
    onPageGeometryUpdate: noopUnsub,
    onFoldDivisionUpdate: noopUnsub,
    onTerminalKeyRailUpdate: noopUnsub,
    onUiLocaleUpdate: noopUnsub,
    claimTerminalKeyRail: () => Object.assign(() => {}, { update: () => {} }),
    getShellSession: () => session,
    notifyNavigate: () => false,
    notifyNavigateBack: () => false,
    notifyExternalLink: (url) => {
      if (typeof window !== 'undefined') window.open(url, '_blank', 'noopener')
      return true
    },
    callNativeVerb: async (verb, params): Promise<RpcSuccess> => {
      if (verb === 'native.clipboard.write' && typeof navigator !== 'undefined' && navigator.clipboard) {
        const text = String((params as { text?: string } | null)?.text ?? '')
        await navigator.clipboard.writeText(text)
        return { id: 'web-verb', ok: true, result: { written: true } }
      }
      return { id: 'web-verb', ok: true, result: {} }
    },
    nativeRequestRoom: () => 8,
    notifyPagePainted: () => {},
    notifyPageLocation: () => {},
    claimBack: () => () => {},
    notifyStorageWrite: () => true,
    notifyHaptics: () => true,
    notifyPageFault: () => false,
    clearRouteParam: () => true,
  }
}

