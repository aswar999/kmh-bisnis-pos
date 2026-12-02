import { AccessibilityInfo, Alert, Platform } from 'react-native';
import * as Haptics from 'expo-haptics';
import * as Speech from 'expo-speech';

let lastSpokenWebBannerSetter: ((msg: string) => void) | null = null;

export function registerLiveBannerListener(fn: ((msg: string) => void) | null): void {
  lastSpokenWebBannerSetter = fn;
}

/**
 * Mengumumkan pesan singkat ke Android TalkBack / iOS VoiceOver menggunakan API native
 * `AccessibilityInfo.announceForAccessibility`, serta memperbarui region `aria-live` saat di Web.
 */
export function announceShort(message: string): void {
  if (!message) return;
  if (Platform.OS !== 'web') {
    AccessibilityInfo.announceForAccessibility(message);
  }
  if (lastSpokenWebBannerSetter) {
    lastSpokenWebBannerSetter(message);
  }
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
