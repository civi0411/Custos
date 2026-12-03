import { defineConfig } from 'vitest/config'
import { fileURLToPath } from 'node:url'

export default defineConfig({
  root: import.meta.dirname,
  define: { __DEV__: false },
  resolve: {
    alias: {
      '@custos-shared': fileURLToPath(new URL('./src/shared-contracts', import.meta.url)),
      '@mobile-core': fileURLToPath(new URL('../native/core', import.meta.url)),
      'expo-crypto': fileURLToPath(new URL('./vitest.expo-crypto.ts', import.meta.url)),
      'react-native': fileURLToPath(new URL('./node_modules/react-native-web/dist/index.js', import.meta.url)),
      'react-native-svg': fileURLToPath(new URL('./vitest.react-native-svg.ts', import.meta.url))
    }
  },
  test: {
    pool: 'threads',
    environment: 'node',
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx']
  }
})
