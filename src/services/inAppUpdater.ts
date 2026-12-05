import { Linking, Platform } from 'react-native';
import Constants from 'expo-constants';
import * as Application from 'expo-application';
import * as Updates from 'expo-updates';
import * as FileSystem from 'expo-file-system/legacy';
import * as IntentLauncher from 'expo-intent-launcher';
import { announceShort } from './a11yFeedback';
import { selectReleaseApk } from '../utils/apkSelect';

/**
 * Jenis prosesor HP dari expo-device. Bila modulnya belum ada di aplikasi yang terpasang
 * (mis. Dev Client lama), hasilnya kosong dan pembaruan memakai APK universal.
 */
function deviceCpuAbis(): string[] | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const Device = require('expo-device') as { supportedCpuArchitectures: string[] | null };
    return Device.supportedCpuArchitectures;
  } catch {
    return null;
  }
}

export interface AppUpdateInfo {
  hasUpdate: boolean;
  kind: 'none' | 'ota_js' | 'github_apk';
  currentVersion: string;
  latestVersion: string;
  apkDownloadUrl?: string;
  releaseNotes?: string;
  message: string;
}

const DEFAULT_GITHUB_REPO = 'aswar999/peka';

export function getInstalledAppVersion(): string {
  return (
    Application.nativeApplicationVersion ||
    Constants.expoConfig?.version ||
    '1.0.0'
  );
}

function normalizeSemver(v: string): number[] {
  return v
    .replace(/^v/i, '')
    .trim()
    .split(/[-.+]/)[0]
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
}

/**
 * Mengembalikan true jika remoteVer > localVer (contoh: "v1.0.2" > "1.0.0")
 */
export function isNewerVersion(remoteTag: string, localVer: string): boolean {
  const cleanRemote = remoteTag.replace(/^v/i, '').split('-')[0];
  const cleanLocal = localVer.replace(/^v/i, '').split('-')[0];
  const r = [
    ...cleanRemote.split('.').map((n) => parseInt(n, 10) || 0),
    0,
    0,
    0,
  ];
  const l = [
    ...cleanLocal.split('.').map((n) => parseInt(n, 10) || 0),
    0,
    0,
    0,
  ];
  for (let i = 0; i < 3; i++) {
    if (r[i] > l[i]) return true;
    if (r[i] < l[i]) return false;
  }
  return normalizeSemver(remoteTag).join('.') !== normalizeSemver(localVer).join('.');
}

/**
 * Mengecek pembaruan 2 lapis:
 * 1. Pembaruan kilat kode JS/UI via `expo-updates` (OTA — tanpa download APK sama sekali)
 * 2. Pembaruan rilis APK dari GitHub Releases (`api.github.com/repos/aswar999/peka/releases/latest`)
 */
export async function checkForAppUpdates(): Promise<AppUpdateInfo> {
  const currentVersion = getInstalledAppVersion();

  // 1. Cek OTA JS Update jika fitur expo-updates aktif di Release APK
  try {
    if (Updates.isEnabled && !__DEV__) {
      const ota = await Updates.checkForUpdateAsync();
      if (ota.isAvailable) {
        return {
          hasUpdate: true,
          kind: 'ota_js',
          currentVersion,
          latestVersion: `${currentVersion} (Pembaruan Cepat)`,
          message: 'Pembaruan fitur ringan tersedia dan siap dipasang langsung tanpa unduh APK.',
        };
      }
    }
  } catch {
    // Lanjut cek GitHub Releases
  }

  // 2. Cek GitHub Releases terbaru
  const repo =
    (Constants.expoConfig?.extra?.githubRepo as string | undefined) ||
    DEFAULT_GITHUB_REPO;

  try {
    const res = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
      headers: { Accept: 'application/vnd.github+json' },
    });

    if (res.status === 404) {
      return {
        hasUpdate: false,
        kind: 'none',
        currentVersion,
        latestVersion: currentVersion,
        message: `Aplikasi versi ${currentVersion} sudah yang paling baru.`,
      };
    }

    if (!res.ok) {
      return {
        hasUpdate: false,
        kind: 'none',
        currentVersion,
        latestVersion: currentVersion,
        message: `Gagal mengecek rilis GitHub (HTTP ${res.status}).`,
      };
    }

    const release = (await res.json()) as {
      tag_name?: string;
      body?: string;
      assets?: { name: string; browser_download_url: string }[];
    };

    const tagName = release.tag_name || '';
    if (!tagName || !isNewerVersion(tagName, currentVersion)) {
      return {
        hasUpdate: false,
        kind: 'none',
        currentVersion,
        latestVersion: tagName || currentVersion,
        message: `Aplikasi sudah menggunakan versi terbaru (${currentVersion}).`,
      };
    }

    const assets = release.assets || [];
    // APK yang cocok dengan prosesor HP (lebih kecil), atau APK universal. Bukan dev-client.
    const releaseApk = selectReleaseApk(assets, deviceCpuAbis());

    if (!releaseApk) {
      return {
        hasUpdate: false,
        kind: 'none',
        currentVersion,
        latestVersion: tagName,
        message: `Versi ${tagName} ditemukan di GitHub namun paket APK sedang dirakit.`,
      };
    }

    return {
      hasUpdate: true,
      kind: 'github_apk',
      currentVersion,
      latestVersion: tagName,
      apkDownloadUrl: releaseApk.browser_download_url,
      releaseNotes: release.body || '',
      message: `Tersedia PeKa versi baru ${tagName}.`,
    };
  } catch (err) {
    return {
      hasUpdate: false,
      kind: 'none',
      currentVersion,
      latestVersion: currentVersion,
      message: `Tidak dapat memeriksa pembaruan saat offline: ${String(err)}`,
    };
  }
}

/**
 * Mengunduh & memasang pembaruan langsung dari dalam aplikasi tanpa membuka browser:
 * - Untuk `ota_js`: `Updates.fetchUpdateAsync()` -> `Updates.reloadAsync()`
 * - Untuk `github_apk`: mengunduh ke cache aplikasi dengan info progres TalkBack
 *   (`25%`, `50%`, `75%`, `100%`) lalu memicu pemasang sistem Android (`application/vnd.android.package-archive`).
 */
export async function applyInAppUpdate(
  updateInfo: AppUpdateInfo,
  onProgressPercent?: (pct: number) => void
): Promise<{ ok: boolean; message: string }> {
  if (updateInfo.kind === 'ota_js') {
    try {
      announceShort('Mengunduh pembaruan cepat');
      await Updates.fetchUpdateAsync();
      announceShort('Memuat ulang aplikasi dengan versi terbaru');
      await Updates.reloadAsync();
      return { ok: true, message: 'Aplikasi berhasil diperbarui.' };
    } catch (err) {
      return { ok: false, message: `Gagal memasang pembaruan cepat: ${String(err)}` };
    }
  }

  if (updateInfo.kind === 'github_apk' && updateInfo.apkDownloadUrl) {
    if (Platform.OS !== 'android') {
      await Linking.openURL(updateInfo.apkDownloadUrl);
      return { ok: true, message: 'Membuka tautan unduhan pembaruan.' };
    }

    try {
      const targetUri = `${FileSystem.cacheDirectory}peka-update-${updateInfo.latestVersion.replace(/[^a-zA-Z0-9.-]/g, '')}.apk`;
      let lastSpokenMilestone = 0;

      announceShort(`Mengunduh pembaruan ${updateInfo.latestVersion}`);

      const downloadResumable = FileSystem.createDownloadResumable(
        updateInfo.apkDownloadUrl,
        targetUri,
        {},
        (prog) => {
          if (prog.totalBytesExpectedToWrite > 0) {
            const pct = Math.min(
              100,
              Math.round((prog.totalBytesWritten / prog.totalBytesExpectedToWrite) * 100)
            );
            onProgressPercent?.(pct);
            // Umumkan ke TalkBack hanya di kelipatan 25% agar tidak bising
            const milestone = Math.floor(pct / 25) * 25;
            if (milestone > lastSpokenMilestone && milestone < 100) {
              lastSpokenMilestone = milestone;
              announceShort(`Unduhan ${milestone} persen`);
            }
          }
        }
      );

      const result = await downloadResumable.downloadAsync();
      if (!result || !result.uri) {
        return { ok: false, message: 'Unduhan paket pembaruan gagal diselesaikan.' };
      }

      onProgressPercent?.(100);
      announceShort('Unduhan selesai, membuka konfirmasi pasang sistem Android');

      const contentUri = await FileSystem.getContentUriAsync(result.uri);
      // FLAG_GRANT_READ_URI_PERMISSION = 1, FLAG_ACTIVITY_NEW_TASK = 268435456
      await IntentLauncher.startActivityAsync('android.intent.action.VIEW', {
        data: contentUri,
        flags: 1,
        type: 'application/vnd.android.package-archive',
      });

      return {
        ok: true,
        message: 'Silakan ketuk tombol Update pada jendela konfirmasi Android.',
      };
    } catch (err) {
      return {
        ok: false,
        message: `Gagal memasang langsung (${String(err)}). Pastikan izin Pasang Aplikasi diizinkan.`,
      };
    }
  }

  return { ok: false, message: 'Tidak ada paket pembaruan yang dipilih.' };
}
