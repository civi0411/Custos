const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');

const projectRoot = __dirname;
const nativeRoot = path.resolve(projectRoot, '..', 'native');

const config = getDefaultConfig(projectRoot);

// Watch native/ for Universal Expo bundling.
config.watchFolders = Array.from(new Set([...(config.watchFolders ?? []), nativeRoot]));

config.resolver.extraNodeModules = {
  ...config.resolver.extraNodeModules,
  react: path.join(projectRoot, 'node_modules', 'react'),
  'react-native': path.join(projectRoot, 'node_modules', 'react-native'),
};

module.exports = config;
