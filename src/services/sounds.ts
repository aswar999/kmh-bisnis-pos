import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';

/**
 * Suara dan getar untuk hasil tindakan, mengikuti pola infiApp.
 * - Suara bercampur dengan TalkBack (mixWithOthers), tidak menghentikannya.
 * - Ikut mode senyap HP. Getar tetap jalan untuk pengguna Tuli atau saat suara dimatikan.
 * - Suara dibuat oleh tools/sounds/generate-sounds.js.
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
}

const players = new Map<Cue, AudioPlayer>();
let modeSet = false;

function player(name: Cue): AudioPlayer {
  let p = players.get(name);
  if (!p) {
    p = createAudioPlayer(SOURCES[name]);
    p.volume = VOLUME;
    players.set(name, p);
  }
  return p;
}

/** Putar suara (bila dinyalakan) dan getar padanannya. Tidak pernah melempar. */
export function cue(name: Cue): void {
  if (prefs.haptic && Platform.OS !== 'web') {
    HAPTIC[name]().catch(() => {});
  }
  if (!prefs.sound) return;
  try {
    if (!modeSet) {
      modeSet = true;
      setAudioModeAsync({ playsInSilentMode: false, interruptionMode: 'mixWithOthers' }).catch(() => {});
    }
    const p = player(name);
    p.seekTo(0)
      .catch(() => {})
      .finally(() => p.play());
  } catch {
    // Suara hanya pelengkap: teks dan pengumuman tetap jalan.
  }
}
