import { Linking, PermissionsAndroid, Platform } from 'react-native';
import * as Print from 'expo-print';
import { PrinterSettings, SaleTransaction } from '../types/models';
import { buildEscPosBase64, buildPlainReceiptText, buildReadableReceiptText } from '../utils/escpos';
import { makeInvoiceNo } from '../utils/formatters';
import { EscPosBluetooth } from '../../modules/escpos-bluetooth';
import { ReceiptShare } from '../../modules/receipt-share';

/** Logo diubah ke perintah gambar printer. Gagal atau build lama: struk tetap dicetak tanpa logo. */
async function logoRaster(printer: PrinterSettings): Promise<string | undefined> {
  if (!printer.logoBase64 || !EscPosBluetooth?.rasterizeImage) return undefined;
  try {
    const maxWidth = printer.paperWidth === 80 ? 384 : 256;
    return await EscPosBluetooth.rasterizeImage(printer.logoBase64, maxWidth, 160);
  } catch {
    return undefined;
  }
}

export interface PairedBluetoothPrinter {
  name: string;
  address: string;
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

  if (EscPosBluetooth) {
    try {
      const enabled = await EscPosBluetooth.isBluetoothEnabled();
      if (!enabled) {
        return {
          ok: false,
          devices: [],
          message: 'Bluetooth HP sedang mati. Nyalakan Bluetooth dulu, lalu cari printer lagi.',
        };
      }
      const devices = (await EscPosBluetooth.getPairedDevices()).filter((d) => Boolean(d.address));
      return {
        ok: true,
        devices,
        message:
          devices.length > 0
            ? `Ditemukan ${devices.length} perangkat Bluetooth yang sudah di-pairing. Pilih printernya.`
            : 'Belum ada perangkat yang di-pairing. Pairing printer dulu di Pengaturan Bluetooth HP.',
      };
    } catch (err) {
      return {
        ok: false,
        devices: [],
        message: `Gagal membaca daftar printer Bluetooth: ${err instanceof Error ? err.message : String(err)}`,
      };
    }
  }

  return {
    ok: true,
    devices: [],
    message:
      'Cetak langsung lewat Bluetooth hanya tersedia di aplikasi Android. Di sini nota dicetak lewat dialog cetak sistem.',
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
  let directError = '';

  // 1. Jalur Bluetooth langsung (modul Kotlin, profil SPP) ke printer yang dipilih
  if (EscPosBluetooth && printer.printerAddress) {
    try {
      const perm = await requestAndroidBluetoothPermissions();
      if (!perm.granted) throw new Error(perm.message);
      await EscPosBluetooth.printBase64(
        printer.printerAddress,
        buildEscPosBase64(sale, printer, await logoRaster(printer))
      );
      return {
        ok: true,
        message: `Nota ${sale.invoiceNumber} dicetak ke ${printer.printerName || 'printer Bluetooth'}.`,
      };
    } catch (err) {
      // Lanjut ke RawBT / dialog cetak sistem; transaksi tetap aman tersimpan.
      directError = err instanceof Error ? err.message : String(err);
    }
  }

  // 2. Jalur Direct ESC/POS Intent Android (RawBT Bluetooth Print Service — populer di UMKM Android)
  if (Platform.OS === 'android' && printer.useRawBtIntentFallback) {
    try {
      const base64EscPos = buildEscPosBase64(sale, printer, await logoRaster(printer));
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
          <body>${
            printer.logoBase64
              ? `<div style="text-align:center"><img alt="Logo" src="data:image/png;base64,${printer.logoBase64}" style="max-width:60%;max-height:30mm" /></div>`
              : ''
          }<pre>${escapedHtml}</pre></body>
        </html>`,
    });
    return {
      ok: true,
      message: directError
        ? `Printer Bluetooth gagal (${directError}). Dialog cetak sistem dibuka sebagai gantinya.`
        : `Dialog cetak nota ${sale.invoiceNumber} dibuka.`,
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
    eventName: 'Tes Printer',
    cashierName: 'Kasir',
    lines: [
      {
        catalogItemId: 'test-1',
        sku: 'TES-01',
        name: 'Tes Cetak Printer',
        shortSpokenName: 'Tes',
        unitId: 'unit-utama',
        kind: 'barang_jadi',
        unitLabel: 'pcs',
        unitPrice: 15_000,
        effectiveUnitHpp: 0,
        hppKnown: false,
        quantity: 1,
        operatorSharePercent: 0,
        subtotal: 15_000,
        totalHpp: 0,
        operatorShareAmount: 0,
      },
    ],
    subtotal: 15_000,
    discountAmount: 0,
    totalAmount: 15_000,
    totalHpp: 0,
    hasUnsetHppItems: true,
    totalOperatorShare: 0,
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

function normalizeWaPhone(raw?: string): string {
  const digits = (raw || '').replace(/D/g, '');
  return digits.startsWith('0') ? `62${digits.slice(1)}` : digits;
}

/** Kirim struk sebagai teks yang mudah dibaca, lewat tautan wa.me. */
export async function shareReceiptViaWhatsApp(
  sale: SaleTransaction,
  printer: PrinterSettings,
  targetPhone?: string
): Promise<void> {
  const encoded = encodeURIComponent(buildReadableReceiptText(sale, printer));
  const phone = normalizeWaPhone(targetPhone || sale.customerPhone);
  await Linking.openURL(phone ? `https://wa.me/${phone}?text=${encoded}` : `https://wa.me/?text=${encoded}`);
}

/** Bisa kirim gambar struk? Hanya di APK Android yang sudah memuat modul berbagi. */
export function canShareReceiptImage(): boolean {
  return ReceiptShare !== null;
}

/**
 * Kirim gambar struk beserta teksnya dalam satu pesan WhatsApp. Teks menjadi keterangan
 * gambar, jadi tetap terbaca oleh pembaca layar. Bila WhatsApp tidak ada, muncul pilihan aplikasi.
 */
export async function shareReceiptImage(
  imageUri: string,
  sale: SaleTransaction,
  printer: PrinterSettings,
  targetPhone?: string
): Promise<{ ok: boolean; message: string }> {
  if (!ReceiptShare) return { ok: false, message: 'Kirim gambar struk hanya tersedia di aplikasi Android.' };
  const text = buildReadableReceiptText(sale, printer);
  const phone = normalizeWaPhone(targetPhone || sale.customerPhone);
  const installed = await ReceiptShare.installedWhatsApp();
  // Bila hanya satu WhatsApp terpasang, langsung buka; bila dua, biarkan pengguna memilih.
  const pkg = installed.length === 1 ? installed[0] : null;
  await ReceiptShare.shareImage(imageUri, text, phone || null, pkg);
  return {
    ok: true,
    message: pkg ? 'WhatsApp dibuka dengan gambar dan teks struk' : 'Pilih aplikasi untuk mengirim struk',
  };
}
