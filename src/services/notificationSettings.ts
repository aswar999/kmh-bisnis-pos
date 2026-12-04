import { useEffect, useState } from 'react';

import { DEFAULT_NOTIFICATION_SETTINGS, NotificationSettings } from '../utils/reminders';
import { loadNotificationSettings, saveNotificationSettings } from './localSqliteStore';

/** Pengaturan notifikasi HP ini, dibagi ke semua layar yang memakainya. */
let current: NotificationSettings = DEFAULT_NOTIFICATION_SETTINGS;
let loaded = false;
const listeners = new Set<(s: NotificationSettings) => void>();

export async function getNotificationSettings(): Promise<NotificationSettings> {
  if (!loaded) {
    current = await loadNotificationSettings();
    loaded = true;
  }
  return current;
}

export async function updateNotificationSettings(patch: Partial<NotificationSettings>): Promise<NotificationSettings> {
  const base = await getNotificationSettings();
  current = { ...base, ...patch };
  await saveNotificationSettings(current);
  listeners.forEach((fn) => fn(current));
  return current;
}

/** Pengaturan terbaru; null sampai selesai dimuat. */
export function useNotificationSettings(): NotificationSettings | null {
  const [s, setS] = useState<NotificationSettings | null>(loaded ? current : null);
  useEffect(() => {
    let alive = true;
    getNotificationSettings().then((v) => alive && setS(v));
    const fn = (v: NotificationSettings) => setS(v);
    listeners.add(fn);
    return () => {
      alive = false;
      listeners.delete(fn);
    };
  }, []);
  return s;
}
