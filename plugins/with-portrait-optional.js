// Orientation "portrait" makes Google Play infer android.hardware.screen.portrait as a required feature, which
// hides the app from devices that can't rotate to portrait (Play Console warning). Declare it optional instead.
const { withAndroidManifest } = require('expo/config-plugins');

module.exports = function withPortraitOptional(config) {
  return withAndroidManifest(config, (cfg) => {
    const manifest = cfg.modResults.manifest;
    const name = 'android.hardware.screen.portrait';
    manifest['uses-feature'] = (manifest['uses-feature'] || []).filter((f) => f.$?.['android:name'] !== name);
    manifest['uses-feature'].push({ $: { 'android:name': name, 'android:required': 'false' } });
    return cfg;
  });
};
