import * as Notifications from 'expo-notifications';
import { useRouter } from 'expo-router';
import { useEffect } from 'react';

import { useKmhStore } from '../context/KmhStoreContext';
import { setBackgroundTask } from '../services/backgroundTask';
import { useNotificationSettings } from '../services/notificationSettings';
import { syncReminders } from '../services/notifications';

/** Jeda setelah data berubah sebelum jadwal disusun ulang, supaya tidak berulang tiap ketukan. */
const RESYNC_DELAY_MS = 3000;

/**
 * Tidak tampil apa pun. Menyusun ulang pengingat setiap data atau pengaturan berubah, dan
 * membuka layar yang tepat saat notifikasi diketuk.
 */
export function ReminderSync() {
  const { state, ready } = useKmhStore();
  const settings = useNotificationSettings();
  const router = useRouter();
  const last = Notifications.useLastNotificationResponse();

  useEffect(() => {
    if (!ready || !settings) return;
    const t = setTimeout(() => {
      syncReminders(state, settings);
    }, RESYNC_DELAY_MS);
    return () => clearTimeout(t);
  }, [state, settings, ready]);

  useEffect(() => {
    if (settings) setBackgroundTask(settings.enabled);
  }, [settings]);

  useEffect(() => {
    if (!ready || !last || last.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
    const route = last.notification.request.content.data?.route;
    if (typeof route === 'string' && route) {
      router.push(route as never);
      Notifications.clearLastNotificationResponseAsync().catch(() => {});
    }
  }, [last, ready, router]);

  return null;
}
