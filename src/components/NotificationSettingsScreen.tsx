import * as Notifications from 'expo-notifications';
import React, { useCallback, useEffect, useState } from 'react';
import { AppState, Linking, ScrollView, View } from 'react-native';

import { useKmhStore } from '../context/KmhStoreContext';
import { notify } from '../services/a11yFeedback';
import { updateNotificationSettings, useNotificationSettings } from '../services/notificationSettings';
import { notifyNow, requestNotificationPermission, syncReminders } from '../services/notifications';
import { cleanDueTime } from '../utils/orders';
import { NotificationSettings } from '../utils/reminders';
import { A11yButton, A11yCard, A11yField, A11ySwitchRow, A11yText, useAccessibleTheme } from './A11yPrimitives';

type Permission = 'granted' | 'ask' | 'blocked' | 'unknown';

type SwitchKey = 'pesanan' | 'acara' | 'stok' | 'batasSimpan' | 'keuangan' | 'cadangan' | 'pembaruan' | 'sembunyikanRupiah';

const SWITCHES: { key: SwitchKey; label: string; description: string }[] = [
  { key: 'pesanan', label: 'Pesanan', description: 'Pesanan hari ini, besok, yang terlambat, dan yang perlu dikonfirmasi seminggu sebelumnya' },
  { key: 'acara', label: 'Acara besok', description: 'Sehari sebelum acara yang sudah dibuat, supaya stok disiapkan' },
  { key: 'stok', label: 'Stok menipis', description: 'Bahan yang sudah sampai batas stok menipis' },
  { key: 'batasSimpan', label: 'Batas simpan hasil produksi', description: 'Hasil produksi yang sudah melewati batas simpan' },
  { key: 'keuangan', label: 'Piutang dan utang', description: 'Ringkasan setiap Senin' },
  { key: 'cadangan', label: 'Cadangan data', description: 'Pengingat menyimpan cadangan setiap tanggal 1' },
  { key: 'pembaruan', label: 'Versi baru PeKa', description: 'Diperiksa sekitar dua kali sehari saat ada internet' },
];

/** Pengaturan Notifikasi dan Pengingat untuk HP ini. */
export function NotificationSettingsScreen() {
  const { state } = useKmhStore();
  const { palette } = useAccessibleTheme();
  const settings = useNotificationSettings();
  const [permission, setPermission] = useState<Permission>('unknown');
  const [times, setTimes] = useState<{ reminderTime: string; shiftTime: string; lupaCatatTime: string; ringkasanTime: string } | null>(null);
  const [timeErr, setTimeErr] = useState('');

  const checkPermission = useCallback(
    () =>
      Notifications.getPermissionsAsync()
        .then((p) => setPermission(p.granted ? 'granted' : p.canAskAgain ? 'ask' : 'blocked'))
        .catch(() => setPermission('unknown')),
    []
  );

  useEffect(() => {
    Notifications.getPermissionsAsync()
      .then((p) => setPermission(p.granted ? 'granted' : p.canAskAgain ? 'ask' : 'blocked'))
      .catch(() => setPermission('unknown'));
    // Kembali dari pengaturan HP: periksa lagi izinnya.
    const sub = AppState.addEventListener('change', (s) => s === 'active' && checkPermission());
    return () => sub.remove();
  }, [checkPermission]);

  if (settings && !times) {
    setTimes({
      reminderTime: settings.reminderTime,
      shiftTime: settings.shiftTime,
      lupaCatatTime: settings.lupaCatatTime,
      ringkasanTime: settings.ringkasanTime,
    });
  }

  if (!settings || !times) return <A11yText style={{ padding: 16 }}>Memuat pengaturan.</A11yText>;

  /** Simpan, susun ulang jadwal, lalu beri tahu hasilnya. */
  const save = async (patch: Partial<NotificationSettings>, message?: string) => {
    const next = await updateNotificationSettings(patch);
    const count = await syncReminders(state, next);
    if (message) notify(next.enabled && count ? `${message} ${count} pengingat terjadwal.` : message, 'success');
  };

  const askPermission = async (): Promise<boolean> => {
    const ok = await requestNotificationPermission();
    await checkPermission();
    if (!ok) notify('Izin notifikasi belum diberikan. Buka pengaturan HP untuk mengizinkannya.', 'error');
    return ok;
  };

  const toggleEnabled = async (on: boolean) => {
    if (!on) {
      await save({ enabled: false }, 'Pengingat dimatikan.');
      return;
    }
    const daily = cleanDueTime(times.reminderTime);
    if (!daily) {
      setTimeErr('Isi jam pengingat harian dulu, misalnya 07.00');
      notify('Isi jam pengingat harian dulu, misalnya 07.00', 'error');
      return;
    }
    if (!(await askPermission())) return;
    await save({ enabled: true, reminderTime: daily }, 'Pengingat dinyalakan.');
  };

  const saveTimes = async () => {
    const daily = cleanDueTime(times.reminderTime);
    if (!daily) {
      setTimeErr('Jam pengingat harian belum sesuai. Tulis seperti 07.00.');
      notify('Jam pengingat harian belum sesuai. Tulis seperti 07.00.', 'error');
      return;
    }
    const optional = (raw: string, name: string): string | null => {
      if (!raw.trim()) return '';
      const t = cleanDueTime(raw);
      if (!t) {
        setTimeErr(`Jam ${name} belum sesuai. Tulis seperti 21.00, atau kosongkan.`);
        notify(`Jam ${name} belum sesuai. Tulis seperti 21.00, atau kosongkan.`, 'error');
        return null;
      }
      return t;
    };
    const shift = optional(times.shiftTime, 'shift belum ditutup');
    if (shift === null) return;
    const lupa = optional(times.lupaCatatTime, 'belum ada penjualan');
    if (lupa === null) return;
    const ringkasan = optional(times.ringkasanTime, 'ringkasan hari ini');
    if (ringkasan === null) return;
    setTimeErr('');
    const clean = { reminderTime: daily, shiftTime: shift, lupaCatatTime: lupa, ringkasanTime: ringkasan };
    setTimes(clean);
    await save(clean, 'Jam pengingat disimpan.');
  };

  const sendTest = async () => {
    if (permission !== 'granted' && !(await askPermission())) return;
    await notifyNow('Uji notifikasi PeKa', 'Notifikasi PeKa sudah berjalan di HP ini.', '/pengaturan/notifikasi');
    notify('Notifikasi uji dikirim. Periksa panel notifikasi HP.', 'success');
  };

  return (
    <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 48 }} keyboardShouldPersistTaps="handled">
      <A11yText variant="caption" color={palette.textSecondary} style={{ marginBottom: 12 }}>
        Pengingat disusun dari data di HP ini, dan tetap muncul walau PeKa ditutup. Isinya diperbarui setiap PeKa dibuka, dan
        sekitar dua kali sehari bila Android mengizinkan.
      </A11yText>

      {permission === 'ask' || permission === 'blocked' ? (
        <A11yCard style={{ borderColor: palette.warnBorder, borderWidth: 2 }}>
          <A11yText bold style={{ marginBottom: 8 }}>
            {permission === 'blocked'
              ? 'Notifikasi PeKa diblokir di HP ini. Izinkan lewat pengaturan HP.'
              : 'PeKa belum diizinkan mengirim notifikasi.'}
          </A11yText>
          {permission === 'blocked' ? (
            <A11yButton variant="secondary" label="Buka Pengaturan HP" onPress={() => Linking.openSettings()} />
          ) : (
            <A11yButton variant="secondary" label="Izinkan Notifikasi" onPress={askPermission} />
          )}
        </A11yCard>
      ) : null}

      <A11yField
        label="Jam pengingat harian (wajib)"
        placeholder="Misal: 07.00"
        keyboardType="numbers-and-punctuation"
        value={times.reminderTime}
        error={timeErr && timeErr.includes('harian') ? timeErr : undefined}
        onChangeText={(v) => {
          setTimes({ ...times, reminderTime: v });
          setTimeErr('');
        }}
        helperText="Pengingat pesanan, acara, stok, dan lainnya muncul pada jam ini."
      />
      <A11ySwitchRow
        label="Nyalakan pengingat"
        description={settings.enabled ? `Menyala, setiap hari pukul ${settings.reminderTime}` : 'Mati'}
        value={settings.enabled}
        onValueChange={toggleEnabled}
      />

      {settings.enabled ? (
        <>
          <A11yText variant="subheading" isHeader style={{ marginTop: 16, marginBottom: 8 }}>
            Yang Diingatkan
          </A11yText>
          {SWITCHES.map((sw) => (
            <A11ySwitchRow
              key={sw.key}
              label={sw.label}
              description={sw.description}
              value={settings[sw.key]}
              onValueChange={(on) => save({ [sw.key]: on }, `${sw.label} ${on ? 'dinyalakan' : 'dimatikan'}.`)}
            />
          ))}

          <A11yText variant="subheading" isHeader style={{ marginTop: 16, marginBottom: 4 }}>
            Pengingat dengan Jam Sendiri
          </A11yText>
          <A11yText variant="caption" color={palette.textSecondary} style={{ marginBottom: 8 }}>
            Boleh dikosongkan. Kosong berarti pengingat itu mati.
          </A11yText>
          <A11yField
            label="Shift belum ditutup, ingatkan pukul"
            placeholder="Misal: 21.00"
            keyboardType="numbers-and-punctuation"
            value={times.shiftTime}
            onChangeText={(v) => setTimes({ ...times, shiftTime: v })}
          />
          <A11yField
            label="Belum ada penjualan sampai pukul"
            placeholder="Misal: 12.00"
            keyboardType="numbers-and-punctuation"
            value={times.lupaCatatTime}
            onChangeText={(v) => setTimes({ ...times, lupaCatatTime: v })}
          />
          <A11yField
            label="Ringkasan penjualan hari ini pukul"
            placeholder="Misal: 21.30"
            keyboardType="numbers-and-punctuation"
            value={times.ringkasanTime}
            onChangeText={(v) => setTimes({ ...times, ringkasanTime: v })}
          />
          {timeErr && !timeErr.includes('harian') ? (
            <A11yText color={palette.dangerText} style={{ marginBottom: 8 }}>
              {timeErr}
            </A11yText>
          ) : null}

          <A11yText variant="subheading" isHeader style={{ marginTop: 16, marginBottom: 8 }}>
            Privasi
          </A11yText>
          <A11ySwitchRow
            label="Sembunyikan rupiah dan nama pelanggan"
            description="Notifikasi tampil di layar kunci dan bisa dilihat orang lain. Pengingat pesanan hanya menyebut jumlahnya."
            value={settings.sembunyikanRupiah}
            onValueChange={(on) =>
              save({ sembunyikanRupiah: on }, on ? 'Rupiah dan nama pelanggan disembunyikan.' : 'Rupiah dan nama pelanggan ditampilkan.')
            }
          />
        </>
      ) : null}

      <View style={{ gap: 8, marginTop: 16 }}>
        <A11yButton label="Simpan Jam Pengingat" onPress={saveTimes} />
        <A11yButton variant="outline" label="Kirim Notifikasi Uji" onPress={sendTest} />
      </View>
    </ScrollView>
  );
}
