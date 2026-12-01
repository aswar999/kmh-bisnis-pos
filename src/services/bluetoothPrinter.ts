import { Linking, PermissionsAndroid, Platform } from 'react-native';
import * as Print from 'expo-print';
import { PrinterSettings, SaleTransaction } from '../types/models';
import { buildEscPosBase64, buildPlainReceiptText } from '../utils/escpos';
import { makeInvoiceNo } from '../utils/formatters';

export interface PairedBluetoothPrinter {
  name: string;
  address: string;
}

interface NativeEscPosBridge {
  BluetoothManager?: {
    isBluetoothEnabled: () => Promise<boolean>;
    enableBluetooth: () => Promise<string[]>;
    scanDevices: () => Promise<string>;
    connect: (address: string) => Promise<void>;
  };
  BluetoothEscposPrinter?: {
    printText: (text: string, opts: Record<string, unknown>) => Promise<void>;
  };
}

function getOptionalNativeBluetoothModule(): NativeEscPosBridge | null {
  if (Platform.OS !== 'android') return null;
  try {
    // Pada APK / Expo Development Build yang menyertakan modul native ESC/POS,
    // jembatan ini aktif otomatis tanpa merusak jalannya aplikasi di Expo Go atau Web.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('react-native-bluetooth-escpos-printer') as NativeEscPosBridge;
  } catch {
    return null;
  }
}

export async function requestAndroidBluetoothPermissions(): Promise<{
  granted: boolean;
  message: string;
}> {
  if (Platform.OS !== 'android') {
    return {
      granted: true,
      message: 'Mode non-Android aktif (menggunakan dialog cetak sistem / pratinjau struk).',
    };
  }

  try {
    const apiLevel = typeof Platform.Version === 'number' ? Platform.Version : 31;
    if (apiLevel >= 31) {
      const results = await PermissionsAndroid.requestMultiple([
        PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
        PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
      ]);
      const ok =
        results[PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN] ===
          PermissionsAndroid.RESULTS.GRANTED &&
        results[PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT] ===
          PermissionsAndroid.RESULTS.GRANTED;
      return {
        granted: ok,
        message: ok
          ? 'Izin Bluetooth Android diberikan.'
          : 'Izin Bluetooth belum diizinkan di Pengaturan HP.',
      };
    }
    return { granted: true, message: 'Izin Bluetooth siap.' };
  } catch (err) {
    return { granted: false, message: `Gagal meminta izin Bluetooth: ${String(err)}` };
  }
}

export async function scanPairedBluetoothPrinters(): Promise<{
  ok: boolean;
  devices: PairedBluetoothPrinter[];
  message: string;
}> {
  const perm = await requestAndroidBluetoothPermissions();
  if (!perm.granted) {
    return { ok: false, devices: [], message: perm.message };
  }

  const nativeBridge = getOptionalNativeBluetoothModule();
  if (nativeBridge?.BluetoothManager) {
    try {
      const enabled = await nativeBridge.BluetoothManager.isBluetoothEnabled();
      if (!enabled) {
        await nativeBridge.BluetoothManager.enableBluetooth();
      }
      const raw = await nativeBridge.BluetoothManager.scanDevices();
      const parsed = JSON.parse(raw || '{}') as {
        paired?: PairedBluetoothPrinter[];
        found?: PairedBluetoothPrinter[];
      };
      const combined = [...(parsed.paired || []), ...(parsed.found || [])].filter(
        (d) => Boolean(d.address)
      );
      return {
        ok: true,
        devices: combined,
        message:
          combined.length > 0
            ? `Ditemukan ${combined.length} perangkat Bluetooth.`
            : 'Belum ada printer yang di-pairing di Pengaturan Bluetooth HP.',
      };
    } catch (err) {
      return {
        ok: false,
        devices: [],
        message: `Gagal memindai printer Bluetooth: ${String(err)}`,
      };
    }
  }

  return {
    ok: true,
    devices: [],
    message:
      'Mode Universal ESC/POS (RawBT / Sistem Android) siap digunakan. Untuk daftar pairing langsung tanpa aplikasi pendamping, gunakan APK Native Build.',
  };
}

/**
 * Mencetak nota kasir ke Printer Thermal Bluetooth 58mm / 80mm:
 * 1. Jika modul Native Bluetooth SPP terhubung -> cetak langsung via socket ESC/POS.
 * 2. Jika mode RawBT Intent aktif di Android -> kirim byte ESC/POS langsung ke `rawbt:base64,...`
 * 3. Fallback ke System Print Dialog (`expo-print`) agar tidak pernah gagal di perangkat mana pun.
 */
export async function printSaleReceiptBluetooth(
  sale: SaleTransaction,
  printer: PrinterSettings
): Promise<{ ok: boolean; message: string }> {
  const plainText = buildPlainReceiptText(sale, printer);
  const nativeBridge = getOptionalNativeBluetoothModule();

  // 1. Jalur Native Bluetooth ESC/POS langsung
  if (nativeBridge?.BluetoothManager && nativeBridge?.BluetoothEscposPrinter && printer.printerAddress) {
    try {
      await nativeBridge.BluetoothManager.connect(printer.printerAddress);
      await nativeBridge.BluetoothEscposPrinter.printText(`${plainText}\n\n\n`, {});
      return {
        ok: true,
        message: `Nota ${sale.invoiceNumber} berhasil dicetak ke ${printer.printerName || 'Printer Bluetooth'}.`,
      };
    } catch {
      // Lanjut ke fallback RawBT / System Print tanpa membatalkan transaksi
    }
  }

  // 2. Jalur Direct ESC/POS Intent Android (RawBT Bluetooth Print Service — populer di UMKM Android)
  if (Platform.OS === 'android' && printer.useRawBtIntentFallback) {
    try {
      const base64EscPos = buildEscPosBase64(sale, printer);
      const rawBtUrl = `rawbt:base64,${base64EscPos}`;
      const canOpen = await Linking.canOpenURL(rawBtUrl);
      if (canOpen) {
        await Linking.openURL(rawBtUrl);
        return {
          ok: true,
          message: `Nota dikirim ke layanan cetak Bluetooth ESC/POS (${printer.paperWidth}mm).`,
        };
      }
    } catch {
      // Lanjut ke dialog cetak sistem Android
    }
  }

  // 3. Jalur Cetak Sistem Android / PDF Thermal Width
  try {
    const paperCssWidth = printer.paperWidth === 80 ? '72mm' : '48mm';
    const escapedHtml = plainText
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
    await Print.printAsync({
      html: `<!doctype html>
        <html lang="id">
          <head>
            <meta charset="utf-8" />
            <style>
              @page { margin: 2mm; }
              body { font-family: monospace; font-size: 11px; width: ${paperCssWidth}; margin: 0; color: #000; }
              pre { white-space: pre-wrap; margin: 0; line-height: 1.35; }
            </style>
          </head>
          <body><pre>${escapedHtml}</pre></body>
        </html>`,
    });
    return {
      ok: true,
      message: `Dialog cetak nota ${sale.invoiceNumber} dibuka.`,
    };
  } catch (err) {
    return {
      ok: false,
      message: `Printer belum merespons (${String(err)}). Transaksi tetap aman tersimpan; gunakan Cetak Ulang setelah printer siap.`,
    };
  }
}

export async function printTestReceipt(
  printer: PrinterSettings
): Promise<{ ok: boolean; message: string }> {
  const dummySale: SaleTransaction = {
    id: 'test-print',
    invoiceNumber: makeInvoiceNo(0),
    createdAt: new Date().toISOString(),
    stockSource: 'booth',
    eventName: 'Tes Koneksi Printer KMH',
    cashierName: 'Pengurus KMH',
    lines: [
      {
        catalogItemId: 'test-1',
        sku: 'KPC-01',
        name: 'Es Kopi Susu KoPiCek (Tes)',
        shortSpokenName: 'Kopi Susu',
        unitId: 'kopicek',
        kind: 'racikan_resep',
        unitLabel: 'gelas',
        unitPrice: 15_000,
        effectiveUnitHpp: 0,
        hppKnown: false,
        quantity: 1,
        operatorSharePercent: 20,
        subtotal: 15_000,
        totalHpp: 0,
        operatorShareAmount: 3_000,
      },
    ],
    subtotal: 15_000,
    discountAmount: 0,
    totalAmount: 15_000,
    totalHpp: 0,
    hasUnsetHppItems: true,
    totalOperatorShare: 3_000,
    paymentMethod: 'tunai',
    walletId: 'wal-tunai',
    amountPaid: 20_000,
    changeAmount: 5_000,
    remainingDebt: 0,
    paymentStatus: 'lunas',
    installments: [],
  };
  return printSaleReceiptBluetooth(dummySale, printer);
}

export async function shareReceiptViaWhatsApp(
  sale: SaleTransaction,
  printer: PrinterSettings,
  targetPhone?: string
): Promise<void> {
  const receipt = buildPlainReceiptText(sale, printer);
  const encoded = encodeURIComponent('```\n' + receipt + '\n```');
  const digits = (targetPhone || sale.customerPhone || '').replace(/\D/g, '');
  const normalizedPhone = digits.startsWith('0') ? `62${digits.slice(1)}` : digits;
  const waUrl = normalizedPhone
    ? `https://wa.me/${normalizedPhone}?text=${encoded}`
    : `https://wa.me/?text=${encoded}`;
  await Linking.openURL(waUrl);
}
