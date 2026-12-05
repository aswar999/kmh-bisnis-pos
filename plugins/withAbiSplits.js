const { withAppBuildGradle } = require('expo/config-plugins');

/**
 * APK rilis dipecah per jenis prosesor HP (armeabi-v7a untuk HP 32-bit, arm64-v8a untuk HP 64-bit),
 * sekitar 30 MB masing-masing, ditambah satu APK universal untuk unduhan manual dan versi lama.
 * Hanya aktif bila Gradle dijalankan dengan -PpekaAbiSplits (lihat .github/workflows/build-android.yml),
 * jadi Dev Client dan build lokal tetap satu APK.
 */
module.exports = function withAbiSplits(config) {
  return withAppBuildGradle(config, (modConfig) => {
    const gradle = modConfig.modResults.contents;
    if (gradle.includes('pekaAbiSplits')) return modConfig;
    const pattern = /(\nandroid\s*\{)/;
    if (!pattern.test(gradle)) {
      throw new Error('withAbiSplits: blok android tidak ditemukan di app/build.gradle');
    }
    modConfig.modResults.contents = gradle.replace(
      pattern,
      `$1
    splits {
        abi {
            enable project.hasProperty('pekaAbiSplits')
            reset()
            include 'armeabi-v7a', 'arm64-v8a'
            universalApk true
        }
    }`
    );
    return modConfig;
  });
};
