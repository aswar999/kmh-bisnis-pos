import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';

interface ReceiptShareNative {
  installedWhatsApp(): Promise<string[]>;
  shareImage(fileUri: string, text: string, phone: string | null, whatsappPackage: string | null): Promise<boolean>;
}

/** Hanya ada di APK Android. Di web dan Expo Go nilainya null, jadi struk dikirim sebagai teks. */
export const ReceiptShare: ReceiptShareNative | null =
  Platform.OS === 'android' ? requireOptionalNativeModule<ReceiptShareNative>('ReceiptShare') : null;
