module.exports = ({ config }) => {
  const android = process.env.GOOGLE_NAV_ANDROID_KEY;
  const ios = process.env.GOOGLE_NAV_IOS_KEY;
  const push = process.env.AJUDAPET_EAS_PROJECT_ID;
  const plugins = [...config.plugins];
  if (push) plugins.push(['expo-notifications', { defaultChannel: 'pagamentos-atrasados' }]);
  return {
    ...config, plugins,
    android: { ...config.android,
      ...(android && { config: { googleMaps: { apiKey: android } } }),
      ...(process.env.GOOGLE_SERVICES_JSON && { googleServicesFile: process.env.GOOGLE_SERVICES_JSON }) },
    ios: { ...config.ios, ...(ios && { config: { googleMapsApiKey: ios } }) },
    extra: { ...config.extra, navegacao: { android: Boolean(android), ios: Boolean(ios) }, push: Boolean(push),
      ...(push && { eas: { projectId: push } }) }
  };
};
