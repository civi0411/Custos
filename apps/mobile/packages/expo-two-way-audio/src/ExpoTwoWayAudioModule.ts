import { Platform } from 'react-native'
import { requireNativeModule } from 'expo-modules-core'

// Load JSI module, falling back to NativeModulesProxy under remote debugger.
export default Platform.OS === 'web' ? ({} as Record<string, unknown>) : requireNativeModule('ExpoTwoWayAudio')
