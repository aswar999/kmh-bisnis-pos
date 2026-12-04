import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';

interface UiSoundsNative {
  load(name: string, fileUri: string): boolean;
  play(name: string, volume: number): boolean;
}

/** Hanya ada di APK Android. Di web nilainya null. */
export const UiSounds: UiSoundsNative | null =
  Platform.OS === 'android' ? requireOptionalNativeModule<UiSoundsNative>('UiSounds') : null;
