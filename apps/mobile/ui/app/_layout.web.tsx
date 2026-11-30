import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { useWindowDimensions, View } from 'react-native'
import { Slot, usePathname } from 'expo-router'
import { QueryClientProvider } from '@tanstack/react-query'
import {
  SafeAreaFrameContext,
  SafeAreaInsetsContext,
  SafeAreaProvider
} from 'react-native-safe-area-context'
import { createCustosQueryClient } from '../src/query/custos-query-client'
import { ZERO_SAFE_AREA_INSETS } from '../src/mobile-web-shell/bridge/page-geometry/bridge-safe-area-insets'
import { DetailCardHostProvider } from '../src/components/detail-cards/detail-card-host'
import { SideSafeArea } from '../src/layout/side-safe-area'
import { SideRailProvider } from '../src/layout/side-rail'
import {
  RpcClientProvider,
  usePageBridgeClientIfPresent
} from '../src/transport/connection/client-context.web'
import { createStandaloneWebBridgeClient } from '../src/transport/custos/standalone-web-bridge-client'
import { startMobileAppearance } from '../src/theme/mobile-appearance'
import { startMobileUiLanguage } from '../src/i18n/ui-language-preference'
import { themedStyleSheet, useThemedStyles } from '../src/theme/themed-styles'
import { isOverlayPageRoute } from '../src/new-workspace/overlay-page-route'

export { NativeScreenRecovery as ErrorBoundary } from '../src/components/feedback/NativeScreenRecovery'

const appearanceReady = startMobileAppearance()
const languageReady = startMobileUiLanguage()

export default function PageRootLayout() {
  const client = usePageBridgeClientIfPresent()
  if (!client) {
    return <StandaloneBrowserRootLayout />
  }
  return <EmbeddedWebShellLayout client={client} />
}

function StandaloneBrowserRootLayout() {
  const styles = useThemedStyles(stylesSheet)
  const [queryClient] = useState(createCustosQueryClient)
  const [standaloneClient] = useState(() => createStandaloneWebBridgeClient())
  useEffect(() => {
    void Promise.all([appearanceReady, languageReady])
  }, [])
  return (
    <SafeAreaProvider>
      <RpcClientProvider client={standaloneClient}>
        <QueryClientProvider client={queryClient}>
          <SideRailProvider>
            <View style={styles.browserBackdrop}>
              <View style={styles.phoneFrame}>
                <DetailCardHostProvider>
                  <SideSafeArea>
                    <Slot />
                  </SideSafeArea>
                </DetailCardHostProvider>
              </View>
            </View>
          </SideRailProvider>
        </QueryClientProvider>
      </RpcClientProvider>
    </SafeAreaProvider>
  )
}

// Provide shell insets below ExpoRoot (WebView CSS env insets are zero); pad only sides to avoid DefaultNavigator’s duplicate all-edge SafeAreaView.
function EmbeddedWebShellLayout({
  client
}: {
  client: NonNullable<ReturnType<typeof usePageBridgeClientIfPresent>>
}) {
  const styles = useThemedStyles(stylesSheet)
  const insets = useSyncExternalStore(
    client.onSafeAreaInsetsUpdate,
    () => client.getShellSession()?.safeAreaInsets ?? ZERO_SAFE_AREA_INSETS
  )
  const { width, height } = useWindowDimensions()
  const transparent = isOverlayPageRoute(usePathname())
  const frame = useMemo(() => ({ x: 0, y: 0, width, height }), [width, height])
  return (
    <SafeAreaFrameContext.Provider value={frame}>
      <SafeAreaInsetsContext.Provider value={insets}>
        <View style={[styles.root, transparent && styles.transparent]}>
          <DetailCardHostProvider>
            <SideSafeArea>
              <Slot />
            </SideSafeArea>
          </DetailCardHostProvider>
        </View>
      </SafeAreaInsetsContext.Provider>
    </SafeAreaFrameContext.Provider>
  )
}

const stylesSheet = themedStyleSheet((colors) => ({
  root: {
    flex: 1,
    backgroundColor: colors.bgBase
  },
  browserBackdrop: {
    flex: 1,
    backgroundColor: '#050507',
    alignItems: 'center',
    justifyContent: 'center'
  },
  phoneFrame: {
    flex: 1,
    width: '100%',
    maxWidth: 430,
    backgroundColor: colors.bgBase,
    overflow: 'hidden'
  },
  transparent: {
    backgroundColor: 'transparent'
  }
}))
