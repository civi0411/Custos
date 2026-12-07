const APS_ENVIRONMENT =
  process.env.CUSTOS_IOS_APS_ENVIRONMENT === 'production' ? 'production' : 'development';

module.exports = ({ config }) => ({
  ...config,
  ios: {
    ...config.ios,
    entitlements: { ...config.ios?.entitlements, 'aps-environment': APS_ENVIRONMENT },
  },
  plugins: (config.plugins ?? []).map((plugin) =>
    plugin === 'expo-notifications'
      ? [
          'expo-notifications',
          {
            enableBackgroundRemoteNotifications: true,
            mode: APS_ENVIRONMENT,
            icon: './assets/notification-icon.png',
          },
        ]
      : plugin,
  ),
});
