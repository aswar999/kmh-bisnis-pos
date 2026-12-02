import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';

export interface PairedDevice {
  name: string;
  address: string;
}

interface EscPosBluetoothNative {
  isBluetoothEnabled(): Promise<boolean>;
  getPairedDevices(): Promise<PairedDevice[]>;
  printBase64(address: string, base64: string): Promise<boolean>;
}

/**
 * Modul native hanya ada di APK/development build Android.
 * Di web, iOS, dan Expo Go nilainya null sehingga aplikasi memakai jalur cetak lain.
 */
export const EscPosBluetooth: EscPosBluetoothNative | null =
  Platform.OS === 'android' ? requireOptionalNativeModule<EscPosBluetoothNative>('EscPosBluetooth') : null;
