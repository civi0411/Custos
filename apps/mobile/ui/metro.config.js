const path = require('node:path')
const { getDefaultConfig } = require('expo/metro-config')

const projectRoot = __dirname
const nativeRoot = path.resolve(projectRoot, '..', 'native')
const sharedRoot = path.resolve(projectRoot, 'src', 'shared-contracts')

const config = getDefaultConfig(projectRoot)

// Watch native/ and shared-contracts/ for Universal Expo bundling.
config.watchFolders = Array.from(new Set([...(config.watchFolders ?? []), nativeRoot, sharedRoot]))

// RN 0.88 registers assets through the bare `react-native/asset-registry` import, which Metro resolves from
// the asset's own folder. Shared assets live outside mobile/, so fall back to mobile's react-native.
// React Compiler also compiles those shared files, whose `react/compiler-runtime` import must reach mobile's React.
config.resolver.extraNodeModules = {
  ...config.resolver.extraNodeModules,
  react: path.join(projectRoot, 'node_modules', 'react'),
  'react-native': path.join(projectRoot, 'node_modules', 'react-native')
}

module.exports = config
