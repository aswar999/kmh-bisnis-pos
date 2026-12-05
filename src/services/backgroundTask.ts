import * as BackgroundTask from 'expo-background-task';
import * as TaskManager from 'expo-task-manager';

import { checkForAppUpdates } from './inAppUpdater';
import { peekKmhState } from './localSqliteStore';
import { getNotificationSettings, updateNotificationSettings } from './notificationSettings';
import { notifyNow, syncReminders, UPDATE_CHANNEL } from './notifications';

/**
 * Tugas latar PeKa: sekitar dua kali sehari (waktu tepatnya diatur Android) menyusun ulang
 * pengingat dari data terbaru dan memeriksa versi baru. Harus didefinisikan di tingkat modul,
 * jadi file ini diimpor paling atas di app/_layout.tsx.
 */
export const DAILY_TASK = 'peka-pengingat-harian';

/** Paling cepat setiap 12 jam, dalam menit. */
const INTERVAL_MINUTES = 12 * 60;

TaskManager.defineTask(DAILY_TASK, async () => {
  try {
    const settings = await getNotificationSettings();
    if (!settings.enabled) return BackgroundTask.BackgroundTaskResult.Success;
    // Hanya membaca: tugas latar bisa berjalan saat aplikasi terbuka, dan tidak boleh mengganggu penyimpannya.
    const state = await peekKmhState();
    if (state) await syncReminders(state, settings);
    if (settings.pembaruan) {
      const info = await checkForAppUpdates();
      if (info.hasUpdate && info.latestVersion !== settings.lastUpdateNotified) {
        await notifyNow(
          'PeKa versi baru tersedia',
          `Versi ${info.latestVersion} siap dipasang. Buka PeKa, lalu ketuk kotak Pembaruan di bagian atas.`,
          '/',
          UPDATE_CHANNEL
        );
        await updateNotificationSettings({ lastUpdateNotified: info.latestVersion });
      }
    }
    return BackgroundTask.BackgroundTaskResult.Success;
  } catch {
    return BackgroundTask.BackgroundTaskResult.Failed;
  }
});

/** Nyalakan atau matikan tugas latar, mengikuti saklar notifikasi. */
export async function setBackgroundTask(on: boolean): Promise<void> {
  try {
    const registered = await TaskManager.isTaskRegisteredAsync(DAILY_TASK);
    if (on && !registered) await BackgroundTask.registerTaskAsync(DAILY_TASK, { minimumInterval: INTERVAL_MINUTES });
    if (!on && registered) await BackgroundTask.unregisterTaskAsync(DAILY_TASK);
  } catch {
    // Tugas latar tidak tersedia (mis. web atau Expo Go): pengingat tetap dijadwalkan saat aplikasi dibuka.
  }
}
