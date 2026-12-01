const { withAndroidManifest } = require('@expo/config-plugins');

/**
 * Expo Config Plugin untuk menyuntikkan:
 * 1. Izin Bluetooth Android 12+ (API 31+) & versi lama untuk Printer Thermal ESC/POS (58mm & 80mm).
 * 2. Izin REQUEST_INSTALL_PACKAGES agar In-App Updater via GitHub Releases dapat langsung
 *    membuka pemasang pembaruan sistem Android dari dalam aplikasi tanpa buka browser.
 */
module.exports = function withBluetoothEscPosPermissions(config) {
  return withAndroidManifest(config, async (modConfig) => {
    const androidManifest = modConfig.modResults.manifest;
    androidManifest['uses-permission'] = androidManifest['uses-permission'] || [];

    const requiredPermissions = [
      { $: { 'android:name': 'android.permission.BLUETOOTH', 'android:maxSdkVersion': '30' } },
      { $: { 'android:name': 'android.permission.BLUETOOTH_ADMIN', 'android:maxSdkVersion': '30' } },
      {
        $: {
          'android:name': 'android.permission.BLUETOOTH_SCAN',
          'android:usesPermissionFlags': 'neverForLocation',
        },
      },
      { $: { 'android:name': 'android.permission.BLUETOOTH_CONNECT' } },
      { $: { 'android:name': 'android.permission.REQUEST_INSTALL_PACKAGES' } },
    ];

    for (const perm of requiredPermissions) {
      const permName = perm.$['android:name'];
      const exists = androidManifest['uses-permission'].some(
        (existing) => existing.$ && existing.$['android:name'] === permName
      );
      if (!exists) {
        androidManifest['uses-permission'].push(perm);
      }
    }

    return modConfig;
  });
};
