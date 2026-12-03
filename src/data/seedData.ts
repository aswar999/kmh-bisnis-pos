import {
  AccessibilitySettings,
  GoogleSheetsDirectConfig,
  KmhAppState,
  PrinterSettings,
} from '../types/models';
import { WALLET_IDS } from '../utils/defaults';

export const DEFAULT_PRINTER_SETTINGS: PrinterSettings = {
  paperWidth: 58,
  printerName: '',
  printerAddress: '',
  autoPrintOnCheckout: false,
  useRawBtIntentFallback: true,
  shopHeaderName: '',
  shopSubtitle: '',
  shopPhone: '',
  footerMessage: 'Terima kasih atas kunjungan Anda',
};

export const DEFAULT_A11Y_SETTINGS: AccessibilitySettings = {
  theme: 'kmh_light',
  fontScale: 'normal',
  useDyslexicFont: false,
  hapticFeedback: true,
  soundEffects: true,
};

export const DEFAULT_GOOGLE_SHEETS_CONFIG: GoogleSheetsDirectConfig = {
  oauthClientIdAndroid: '',
  oauthClientIdWeb: '',
  accessToken: '',
  spreadsheetId: '',
  spreadsheetUrl: '',
  drivePermissionRole: 'unknown',
  autoSyncBackground: true,
  pendingSyncCount: 0,
};

/**
 * Pembukuan bersih untuk usaha apa pun: tanpa menu, bahan, atau stok contoh.
 * Hanya berisi satu unit usaha bawaan dan tiga dompet kas bersaldo Rp 0.
 */
export function createCleanProductionState(businessName = 'Usaha Saya'): KmhAppState {
  return {
    schemaVersion: 1,
    businessName,
    equipmentAssetValue: 0,
    units: [
      {
        id: 'unit-utama',
        code: 'UTAMA',
        name: 'Usaha Utama',
        type: 'campuran',
        description: '',
        defaultSharePercent: 0,
      },
    ],
    operators: [],
    suppliers: [],
    materials: [],
    stockMutations: [],
    recipes: [],
    catalog: [],
    wallets: [
      { id: WALLET_IDS.tunai, name: 'Kas Tunai', type: 'tunai', openingBalance: 0 },
      { id: WALLET_IDS.qris, name: 'Saldo QRIS', type: 'qris', openingBalance: 0 },
      { id: WALLET_IDS.bank, name: 'Rekening Bank', type: 'bank', openingBalance: 0 },
    ],
    shifts: [],
    sales: [],
    cashLedger: [],
    payables: [],
  };
}
