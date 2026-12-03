import { AccessibilityInfo, Alert, Platform } from 'react-native';
import * as Haptics from 'expo-haptics';
import * as Speech from 'expo-speech';

import { cue, Cue } from './sounds';

export type NoticeTone = 'info' | 'success' | 'warning' | 'error';
export interface NoticeMessage {
  id: number;
  message: string;
  tone: NoticeTone;
}

let noticeListener: ((n: NoticeMessage) => void) | null = null;
let webLiveListener: ((msg: string) => void) | null = null;
let noticeSeq = 0;

/** Kotak pesan di layar (NoticeHost) mendaftar di sini. */
export function registerNoticeListener(fn: ((n: NoticeMessage) => void) | null): void {
  noticeListener = fn;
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
export function notify(message: string, tone: NoticeTone = 'info', sound?: Cue | false): void {
  if (!message) return;
  const play = sound === undefined ? TONE_CUE[tone] : sound;
  // Suara dulu, baru pengumuman, supaya ucapan TalkBack tidak terpotong.
  if (play) cue(play);
  announceShort(message);
  noticeListener?.({ id: ++noticeSeq, message, tone });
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

export function speakStepIndonesian(text: string): void {
  try {
    Speech.stop();
    Speech.speak(text, {
      language: 'id-ID',
      rate: 1.0,
    });
  } catch {
    // Abaikan jika modul TTS tidak tersedia
  }
}

export function stopSpeaking(): void {
  try {
    Speech.stop();
  } catch {
    // Abaikan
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
  destructive = true
): Promise<boolean> {
  if (Platform.OS === 'web') {
    const g = globalThis as { confirm?: (msg: string) => boolean };
    return Promise.resolve(g.confirm ? g.confirm(`${title}\n\n${message}`) : true);
  }
  return new Promise((resolve) => {
    Alert.alert(
      title,
      message,
      [
        { text: 'Batal', style: 'cancel', onPress: () => resolve(false) },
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
