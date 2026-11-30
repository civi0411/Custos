import { Clipboard, Laptop, ScanQrCode, Server } from 'lucide-react-native'
import { useState } from 'react'
import { Platform, ScrollView, View } from 'react-native'
import { savePairedHost } from '../host-catalog/host-store'
import { SheetPrimaryButton } from '../components/sheets/SheetPrimaryButton'
import { SheetSecondaryButton } from '../components/sheets/SheetSecondaryButton'
import { TextInputModal } from '../components/sheets/TextInputModal'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { spacing } from '../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../theme/themed-styles'
import { MobileHomeTabEmpty } from './tabs/MobileHomeTabEmpty'

/** Feed with nothing paired: what to open on the computer, then Scan code or Paste code above the tabs. */
export function MobileHomeEmptyState(props: {
  contentMaxWidth: number
  isWideLayout: boolean
  onScanCode: () => void
  onPasteCode: (code: string) => void
  onLocalDaemonConnected?: () => void
}) {
  const styles = useThemedStyles(stylesSheet)
  const t = useMobileTranslation()
  const [pasting, setPasting] = useState(false)
  const [connectingLocal, setConnectingLocal] = useState(false)

  const connectLocalDaemon = async () => {
    setConnectingLocal(true)
    try {
      const endpoint = 'http://127.0.0.1:3000'
      const res = await fetch(`${endpoint}/api/health`)
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      await savePairedHost({
        id: 'local-custos-daemon',
        name: 'Custos Local Daemon',
        endpoint,
        deviceToken: '',
        publicKeyB64: '',
        lastConnected: Date.now(),
      })
      props.onLocalDaemonConnected?.()
      if (typeof window !== 'undefined') window.location.reload()
    } finally {
      setConnectingLocal(false)
    }
  }
  const wide = props.isWideLayout && {
    maxWidth: props.contentMaxWidth,
    width: '100%' as const,
    alignSelf: 'center' as const
  }
  return (
    <>
      {/* Scrolls because a phone in landscape is shorter than the message and the buttons together. */}
      <ScrollView contentContainerStyle={[styles.content, wide]}>
        <MobileHomeTabEmpty
          centred
          icon={Laptop}
          title={t('home.emptyState.connectComputer', 'Connect your computer')}
          message={t(
            'home.emptyState.openSettingsMobile',
            'Open Custos on your computer, then Settings → Mobile.'
          )}
        />
      </ScrollView>
      <View style={[styles.foot, wide]}>
        <SheetPrimaryButton
          icon={ScanQrCode}
          label={t('app.pairScan.scanCode', 'Scan code')}
          onPress={props.onScanCode}
        />
        <SheetSecondaryButton
          icon={Clipboard}
          label={t('app.pairScan.pasteCode', 'Paste code')}
          onPress={() => setPasting(true)}
        />
        {Platform.OS === 'web' ? (
          <SheetSecondaryButton
            icon={Server}
            label={connectingLocal ? 'Connecting 127.0.0.1:3000…' : 'Connect Local Daemon (127.0.0.1:3000)'}
            onPress={() => void connectLocalDaemon()}
          />
        ) : null}
      </View>
      <TextInputModal
        visible={pasting}
        title={t('app.pairScan.pasteCodeTitle', 'Paste pairing code')}
        message={t(
          'app.pairScan.pasteCodeMessage',
          'Copy the code shown under the QR on your computer.'
        )}
        placeholder={t(
          'app.pairScan.pasteCodePlaceholder',
          'custos://pair?code=... or paste the code'
        )}
        onSubmit={(code) => {
          setPasting(false)
          props.onPasteCode(code)
        }}
        onCancel={() => setPasting(false)}
      />
    </>
  )
}

const stylesSheet = themedStyleSheet(() => ({
  content: { flexGrow: 1, paddingHorizontal: spacing.lg },
  foot: { gap: spacing.sm, paddingHorizontal: spacing.lg, paddingBottom: spacing.lg }
}))
