const { cpSync, mkdirSync, readdirSync } = require('node:fs');
const { join } = require('node:path');
const { IOSConfig, withAppBuildGradle, withAppDelegate, withDangerousMod,
  withGradleProperties, withXcodeProject } = require('expo/config-plugins');
const { addCoreLibraryDesugaring } = require('@googlemaps/react-native-navigation-sdk/plugin/buildGradle');
const { enableJetifier } = require('@googlemaps/react-native-navigation-sdk/plugin/gradleProperties');
const { addGoogleMapsApiKey } = require('@googlemaps/react-native-navigation-sdk/plugin/appDelegate');

module.exports = function withNavigation(config) {
  config = withGradleProperties(config, mod => {
    mod.modResults = enableJetifier(mod.modResults);
    return mod;
  });
  config = withAppBuildGradle(config, mod => {
    mod.modResults.contents = addCoreLibraryDesugaring(mod.modResults.contents);
    return mod;
  });
  config = withAppDelegate(config, mod => {
    if (mod.ios?.config?.googleMapsApiKey) mod.modResults.contents = addGoogleMapsApiKey(mod.modResults.contents);
    return mod;
  });
  config = withDangerousMod(config, ['android', mod => {
    const destino = join(mod.modRequest.platformProjectRoot, 'app/src/main/assets');
    mkdirSync(destino, { recursive: true });
    cpSync(join(mod.modRequest.projectRoot, 'assets/marcadores'), destino, { recursive: true });
    return mod;
  }]);
  return withXcodeProject(config, mod => {
    const { projectRoot, platformProjectRoot } = mod.modRequest;
    const nome = IOSConfig.XcodeUtils.getProjectName(projectRoot);
    const origem = join(projectRoot, 'assets/marcadores');
    const destino = join(platformProjectRoot, nome, 'Marcadores');
    mkdirSync(destino, { recursive: true });
    cpSync(origem, destino, { recursive: true });
    for (const arquivo of readdirSync(origem)) {
      IOSConfig.XcodeUtils.addResourceFileToGroup({
        filepath: 'Marcadores/' + arquivo, groupName: nome, project: mod.modResults, isBuildFile: true
      });
    }
    return mod;
  });
};
