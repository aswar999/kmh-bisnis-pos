import { AccessibilityInfo, Alert, Platform } from 'react-native';
import * as Haptics from 'expo-haptics';

import { cue, Cue } from './sounds';

export type NoticeTone = 'info' | 'success' | 'warning' | 'error';
export interface NoticeMessage {
  id: number;
  message: string;
  tone: NoticeTone;
  /** Tetap tampil sampai ditutup, seperti pesan gagal (mis. ada pembaruan aplikasi). */
  sticky?: boolean;
}

/** Kotak pesan yang terdaftar, paling atas terakhir. Lembar yang terbuka menutupi layar di bawahnya. */
const noticeListeners: ((n: NoticeMessage) => void)[] = [];
let webLiveListener: ((msg: string) => void) | null = null;
let noticeSeq = 0;

/**
 * Kotak pesan di layar (NoticeHost) mendaftar di sini. Pesan dikirim ke kotak yang paling akhir
 * mendaftar, yaitu yang ada di lembar paling atas, supaya pesan di dalam lembar terlihat.
 * Mengembalikan fungsi untuk melepas pendaftaran.
 */
export function registerNoticeListener(fn: (n: NoticeMessage) => void): () => void {
  noticeListeners.push(fn);
  return () => {
    const i = noticeListeners.lastIndexOf(fn);
    if (i >= 0) noticeListeners.splice(i, 1);
  };
}

/** Kirim ulang pesan ke kotak paling atas, mis. pesan gagal dari lembar yang baru ditutup. */
export function redeliverNotice(n: NoticeMessage): void {
  noticeListeners[noticeListeners.length - 1]?.(n);
}

/** Region aria-live tersembunyi untuk pembaca layar di web. */
export function registerLiveBannerListener(fn: ((msg: string) => void) | null): void {
  webLiveListener = fn;
}

/**
 * Pengumuman singkat untuk pembaca layar saja, untuk hal yang perubahannya sudah terlihat
 * di layar (jumlah barang, pilihan yang aktif). Hasil tindakan memakai notify().
 */
export function announceShort(message: string): void {
  if (!message) return;
  if (Platform.OS !== 'web') {
    AccessibilityInfo.announceForAccessibility(message);
  }
  webLiveListener?.(message);
}

const TONE_CUE: Record<NoticeTone, Cue | null> = {
  info: null,
  success: 'success',
  warning: 'warning',
  error: 'error',
};

/**
 * Hasil tindakan: tampil di layar, diumumkan ke pembaca layar, lalu bersuara dan bergetar
 * (seperti Notice di infiApp). Pesan gagal tetap tampil sampai ditutup.
 */
export function notify(message: string, tone: NoticeTone = 'info', sound?: Cue | false, opts?: { sticky?: boolean }): void {
  if (!message) return;
  const play = sound === undefined ? TONE_CUE[tone] : sound;
  // Suara dulu, baru pengumuman, supaya ucapan TalkBack tidak terpotong.
  if (play) cue(play);
  announceShort(message);
  noticeListeners[noticeListeners.length - 1]?.({ id: ++noticeSeq, message, tone, sticky: opts?.sticky });
}

export async function triggerHaptic(
  kind: 'tap' | 'success' | 'warning',
  enabled: boolean
): Promise<void> {
  if (!enabled || Platform.OS === 'web') return;
  try {
    if (kind === 'tap') {
      await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } else if (kind === 'success') {
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } else {
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    }
  } catch {
    // Abaikan pada perangkat tanpa motor getar
  }
}

/**
 * Dialog konfirmasi native (Android AlertDialog dibaca TalkBack dengan benar).
 * Di web memakai window.confirm karena Alert.alert tidak berfungsi di sana.
 */
export function confirmAction(
  title: string,
  message: string,
  confirmLabel = 'Ya, Lanjutkan',
  destructive = true,
  cancelLabel?: string
): Promise<boolean> {
  // Di konfirmasi yang tindakannya membatalkan sesuatu (Batalkan Nota, Batalkan Pesanan), tombol
  // "Batal" mudah dikira ikut membatalkan. Di sana dipakai "Tidak Jadi"; di tempat lain "Batal".
  const cancelText = cancelLabel ?? (/batalkan/i.test(confirmLabel) ? 'Tidak Jadi' : 'Batal');
  if (Platform.OS === 'web') {
    const g = globalThis as { confirm?: (msg: string) => boolean };
    return Promise.resolve(g.confirm ? g.confirm(`${title}\n\n${message}`) : true);
  }
  return new Promise((resolve) => {
    Alert.alert(
      title,
      message,
      [
        { text: cancelText, style: 'cancel', onPress: () => resolve(false) },
        {
          text: confirmLabel,
          style: destructive ? 'destructive' : 'default',
          onPress: () => resolve(true),
        },
      ],
      { cancelable: true, onDismiss: () => resolve(false) }
    );
  });
}

/**
 * Uang keluar yang membuat saldo dompet minus: tanya dulu. Biasanya belanja memakai uang pribadi
 * yang belum dicatat sebagai setoran modal. Mengembalikan true bila boleh lanjut.
 */
export async function confirmWalletShortfall(walletName: string, balance: number, amount: number): Promise<boolean> {
  if (amount <= 0 || balance - amount >= 0) return true;
  const rp = (n: number) => `Rp${Math.round(n).toLocaleString('id-ID')}`;
  return confirmAction(
    `Saldo ${walletName} tidak cukup`,
    `Saldo ${walletName} ${rp(balance)}, uang keluar ${rp(amount)}, jadi saldonya minus ${rp(amount - balance)}. Bila dibayar dengan uang pribadi, catat dulu Setoran Modal Pemilik di Keuangan, Catat Uang Masuk.`,
    'Tetap Simpan',
    false
  );
}
