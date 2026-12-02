const { withAppBuildGradle } = require('expo/config-plugins');

/**
 * APK Dev Client (build debug) diberi package id berakhiran ".dev",
 * mis. org.komunitasmatahati.bisnispos.dev, sehingga bisa terpasang berdampingan
 * dengan APK rilis di HP yang sama tanpa saling menimpa data.
 * APK rilis tetap memakai package id asli agar pembaruan di dalam aplikasi tetap jalan.
 */
module.exports = function withDevClientSuffix(config) {
  return withAppBuildGradle(config, (modConfig) => {
    const gradle = modConfig.modResults.contents;
    if (gradle.includes('applicationIdSuffix ".dev"')) return modConfig;
    const pattern = /(buildTypes\s*\{\s*debug\s*\{)/;
    if (!pattern.test(gradle)) {
      throw new Error('withDevClientSuffix: blok buildTypes.debug tidak ditemukan di app/build.gradle');
    }
    modConfig.modResults.contents = gradle.replace(
      pattern,
      '$1\n            applicationIdSuffix ".dev"\n            versionNameSuffix "-dev"'
    );
    return modConfig;
  });
};
