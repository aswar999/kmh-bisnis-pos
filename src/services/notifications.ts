import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { Platform } from 'react-native';

import { KmhAppState } from '../types/models';
import { NotificationSettings, planReminders } from '../utils/reminders';
import { recordError } from './errorLog';

/**
 * Notifikasi lokal di HP ini: pengingat yang dijadwalkan ke sistem Android dari data terakhir.
 * Semua jadwal milik PeKa, jadi menyusun ulang = batalkan semua lalu jadwalkan lagi.
 */

export const REMINDER_CHANNEL = 'pengingat';
export const UPDATE_CHANNEL = 'pembaruan';

// Tampil juga saat aplikasi sedang dibuka.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

/** Saluran notifikasi Android. Harus ada sebelum izin diminta (Android 13). */
export async function ensureChannels(): Promise<void> {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(REMINDER_CHANNEL, {
    name: 'Pengingat PeKa',
    description: 'Pesanan, stok, shift, dan pengingat lain dari data usaha di HP ini',
    importance: AndroidImportance.DEFAULT,
  });
  await Notifications.setNotificationChannelAsync(UPDATE_CHANNEL, {
    name: 'Pembaruan aplikasi',
    description: 'Pemberitahuan bila ada versi PeKa baru',
    importance: AndroidImportance.DEFAULT,
  });
}

export async function hasNotificationPermission(): Promise<boolean> {
  try {
    const p = await Notifications.getPermissionsAsync();
    return p.granted;
  } catch {
    return false;
  }
}

/** Minta izin notifikasi. Hasil: diizinkan atau tidak. */
export async function requestNotificationPermission(): Promise<boolean> {
  try {
    await ensureChannels();
    const current = await Notifications.getPermissionsAsync();
    if (current.granted) return true;
    const asked = await Notifications.requestPermissionsAsync();
    return asked.granted;
  } catch (e) {
    recordError(e, false);
    return false;
  }
}

/**
 * Susun ulang semua pengingat dari data dan pengaturan terbaru.
 * Hasil: jumlah pengingat yang terjadwal (0 bila mati atau belum diizinkan).
 */
export async function syncReminders(state: KmhAppState, settings: NotificationSettings, now = Date.now()): Promise<number> {
  try {
    await Notifications.cancelAllScheduledNotificationsAsync();
    if (!settings.enabled || !(await hasNotificationPermission())) return 0;
    await ensureChannels();
    const plan = planReminders(state, settings, now);
    for (const r of plan) {
      await Notifications.scheduleNotificationAsync({
        identifier: r.key,
        content: { title: r.title, body: r.body, data: { route: r.route } },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: r.at, channelId: REMINDER_CHANNEL },
      });
    }
    return plan.length;
  } catch (e) {
    recordError(e, false);
    return 0;
  }
}

/** Tampilkan satu notifikasi sekarang, mis. ada versi baru. */
export async function notifyNow(title: string, body: string, route: string, channelId = REMINDER_CHANNEL): Promise<void> {
  try {
    if (!(await hasNotificationPermission())) return;
    await ensureChannels();
    await Notifications.scheduleNotificationAsync({ content: { title, body, data: { route } }, trigger: { channelId } });
  } catch (e) {
    recordError(e, false);
  }
}
