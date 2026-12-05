/**
 * Memilih APK pembaruan yang cocok dengan prosesor HP. Rilis berisi APK per jenis prosesor
 * (mis. peka-release-v1.5.1-arm64-v8a.apk, sekitar 30 MB) dan satu APK universal
 * (peka-release-v1.5.1.apk). Bila jenis prosesor tidak diketahui atau tidak ada APK-nya,
 * dipakai APK universal yang cocok untuk semua HP.
 */
export interface ReleaseAsset {
  name: string;
  browser_download_url: string;
}

const KNOWN_ABIS = ['arm64-v8a', 'armeabi-v7a', 'x86_64', 'x86'];

export function selectReleaseApk(assets: readonly ReleaseAsset[], deviceAbis: readonly string[] | null | undefined): ReleaseAsset | undefined {
  const apks = assets.filter((a) => a.name.endsWith('.apk') && !a.name.toLowerCase().includes('dev-client'));
  // Urutan dari Android: jenis prosesor terbaik lebih dulu, mis. arm64-v8a sebelum armeabi-v7a.
  for (const abi of deviceAbis || []) {
    const hit = apks.find((a) => a.name.endsWith(`-${abi}.apk`));
    if (hit) return hit;
  }
  const universal = apks.find((a) => !KNOWN_ABIS.some((abi) => a.name.endsWith(`-${abi}.apk`)));
  return universal || apks[0];
}
