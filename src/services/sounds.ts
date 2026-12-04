import { Asset } from 'expo-asset';
import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';
import { UiSounds } from '../../modules/ui-sounds';

/**
 * Suara dan getar untuk hasil tindakan, mengikuti pola infiApp.
 * - Suara bercampur dengan TalkBack dan ikut jalur suara aktif (headset Bluetooth).
 * - Ikut mode senyap HP. Getar tetap jalan untuk pengguna Tuli atau saat suara dimatikan.
 * - Sumber suara: assets/sounds/CREDITS.md (rekaman CC0 dan tools/sounds/system-sounds.js).
 */
const SOURCES = {
  add: require('../../assets/sounds/add.wav'),
  remove: require('../../assets/sounds/remove.wav'),
  success: require('../../assets/sounds/success.wav'),
  saved: require('../../assets/sounds/saved.wav'),
  sent: require('../../assets/sounds/sent.wav'),
  paid: require('../../assets/sounds/paid.wav'),
  warning: require('../../assets/sounds/warning.wav'),
  error: require('../../assets/sounds/error.wav'),
  notify: require('../../assets/sounds/notify.wav'),
} as const;

export type Cue = keyof typeof SOURCES;

const VOLUME = 0.7;

const HAPTIC: Record<Cue, () => Promise<void>> = {
  add: () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light),
  remove: () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light),
  success: () => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success),
  saved: () => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success),
  sent: () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light),
  paid: () => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success),
  warning: () => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning),
  error: () => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error),
  notify: () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium),
};

const prefs = { sound: true, haptic: true };

/** Dipanggil dari store setiap pengaturan aksesibilitas berubah. */
export function setFeedbackPrefs(next: { sound: boolean; haptic: boolean }): void {
  prefs.sound = next.sound;
  prefs.haptic = next.haptic;
  if (next.sound) preloadSounds().catch(() => {});
}

let loading: Promise<void> | null = null;
const webAudio = new Map<Cue, HTMLAudioElement>();

/**
 * Muat semua suara sekali. Di Android lewat modul UiSounds (SoundPool): tidak mengambil
 * fokus audio dan tidak memaksa speaker, jadi suara dan TalkBack tetap di headset Bluetooth.
 */
export function preloadSounds(): Promise<void> {
  if (loading) return loading;
  loading = (async () => {
    const names = Object.keys(SOURCES) as Cue[];
    await Promise.all(
      names.map(async (name) => {
        try {
          const asset = Asset.fromModule(SOURCES[name]);
          if (Platform.OS === 'web') {
            if (typeof Audio === 'undefined') return;
            const el = new Audio(asset.uri);
            el.volume = VOLUME;
            webAudio.set(name, el);
            return;
          }
          if (!UiSounds) return;
          await asset.downloadAsync();
          if (asset.localUri) UiSounds.load(name, asset.localUri);
        } catch {
          // Suara hanya pelengkap.
        }
      })
    );
  })();
  return loading;
}

/** Putar suara (bila dinyalakan) dan getar padanannya. Tidak pernah melempar. */
export function cue(name: Cue): void {
  if (prefs.haptic && Platform.OS !== 'web') {
    HAPTIC[name]().catch(() => {});
  }
  if (!prefs.sound) return;
  try {
    if (Platform.OS === 'web') {
      const el = webAudio.get(name);
      if (el) {
        el.currentTime = 0;
        el.play().catch(() => {});
      } else preloadSounds().catch(() => {});
      return;
    }
    if (!UiSounds) return;
    if (!UiSounds.play(name, VOLUME)) {
      // Belum termuat: muat lalu coba sekali lagi.
      preloadSounds()
        .then(() => UiSounds?.play(name, VOLUME))
        .catch(() => {});
    }
  } catch {
    // Suara hanya pelengkap: teks dan pengumuman tetap jalan.
  }
}
