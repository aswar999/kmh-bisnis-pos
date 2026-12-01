import { PrinterSettings, SaleTransaction } from '../types/models';
import { formatAngka, formatWaktuSingkat, labelMetodeBayar } from './formatters';

/**
 * Generator Struk Teks Rapi (32 karakter untuk 58mm, 48 karakter untuk 80mm)
 * dan Encoder Byte ESC/POS Standar Printer Thermal Bluetooth UMKM (seperti Kasir Pintar).
 */

function padLeftRight(left: string, right: string, width: number): string {
  const cleanLeft = left.trim();
  let cleanRight = right.trim();
  const maxRight = Math.max(8, width - Math.min(cleanLeft.length, 8) - 1);
  if (cleanRight.length > maxRight) {
    cleanRight = cleanRight.slice(0, maxRight - 1) + '.';
  }
  const maxLeft = Math.max(1, width - cleanRight.length - 1);
  const clippedLeft =
    cleanLeft.length > maxLeft
      ? maxLeft > 2
        ? cleanLeft.slice(0, maxLeft - 1) + '.'
        : cleanLeft.slice(0, maxLeft)
      : cleanLeft;
  const spaces = Math.max(1, width - clippedLeft.length - cleanRight.length);
  return (clippedLeft + ' '.repeat(spaces) + cleanRight).slice(0, width);
}

function centerLine(text: string, width: number): string {
  const trimmed = text.trim();
  if (trimmed.length >= width) return trimmed.slice(0, width);
  const leftPad = Math.floor((width - trimmed.length) / 2);
  return ' '.repeat(leftPad) + trimmed;
}

export function buildPlainReceiptText(
  sale: SaleTransaction,
  printer: PrinterSettings
): string {
  const width = printer.paperWidth === 80 ? 48 : 32;
  const sep = '-'.repeat(width);
  const doubleSep = '='.repeat(width);
  const lines: string[] = [];

  lines.push(centerLine(printer.shopHeaderName || 'KOMUNITAS MATA HATI', width));
  if (printer.shopSubtitle) {
    lines.push(centerLine(printer.shopSubtitle, width));
  }
  if (printer.shopPhone) {
    lines.push(centerLine(`WA: ${printer.shopPhone}`, width));
  }
  lines.push(doubleSep);
  lines.push(padLeftRight('Nota:', sale.invoiceNumber, width));
  lines.push(padLeftRight('Waktu:', formatWaktuSingkat(sale.createdAt), width));
  lines.push(padLeftRight('Kasir:', sale.cashierName, width));
  lines.push(padLeftRight('Lokasi:', sale.eventName, width));
  if (sale.customerName) {
    lines.push(padLeftRight('Pelanggan:', sale.customerName, width));
  }
  lines.push(sep);

  for (const item of sale.lines) {
    lines.push(item.name.slice(0, width));
    const qtyPrice = `  ${item.quantity} x ${formatAngka(item.unitPrice)}`;
    const sub = `Rp${formatAngka(item.subtotal)}`;
    lines.push(padLeftRight(qtyPrice, sub, width));
    if (item.operatorName) {
      lines.push(`  Petugas: ${item.operatorName}`.slice(0, width));
    }
    if (item.note) {
      lines.push(`  Catatan: ${item.note}`.slice(0, width));
    }
  }

  lines.push(sep);
  if (sale.discountAmount > 0) {
    lines.push(padLeftRight('Subtotal', `Rp${formatAngka(sale.subtotal)}`, width));
    lines.push(padLeftRight('Diskon', `-Rp${formatAngka(sale.discountAmount)}`, width));
  }
  lines.push(padLeftRight('TOTAL', `Rp${formatAngka(sale.totalAmount)}`, width));
  lines.push(padLeftRight('Metode', labelMetodeBayar(sale.paymentMethod), width));
  lines.push(padLeftRight('Dibayar', `Rp${formatAngka(sale.amountPaid)}`, width));

  if (sale.paymentStatus === 'lunas') {
    lines.push(padLeftRight('Kembalian', `Rp${formatAngka(sale.changeAmount)}`, width));
  } else {
    lines.push(padLeftRight('Sisa Piutang/PO', `Rp${formatAngka(sale.remainingDebt)}`, width));
  }

  lines.push(doubleSep);
  if (printer.footerMessage) {
    // Pecah pesan penutup sesuai lebar kertas
    const words = printer.footerMessage.split(/\s+/);
    let current = '';
    for (const w of words) {
      if ((current + ' ' + w).trim().length <= width) {
        current = (current + ' ' + w).trim();
      } else {
        if (current) lines.push(centerLine(current, width));
        current = w;
      }
    }
    if (current) lines.push(centerLine(current, width));
  }
  lines.push('');
  return lines.join('\n');
}

function asciiBytes(str: string): number[] {
  const out: number[] = [];
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    // Konversi karakter non-ASCII sederhana ke ASCII aman untuk printer thermal murah
    out.push(code >= 32 && code <= 126 ? code : code === 10 ? 10 : 63);
  }
  return out;
}

/**
 * Menghasilkan byte biner protokol ESC/POS standar universal (Eppos, Panda, VSC, RPP02N, Iware)
 * serta string Base64 siap kirim ke intent RawBT / Bluetooth SPP socket.
 */
export function buildEscPosBase64(
  sale: SaleTransaction,
  printer: PrinterSettings
): string {
  const bytes: number[] = [];
  // ESC @ (Initialize printer)
  bytes.push(0x1b, 0x40);
  // ESC a 0 (Align left default, karena perataan tengah sudah dihitung presisi sesuai 32/48 kolom)
  bytes.push(0x1b, 0x61, 0x00);

  const receiptText = buildPlainReceiptText(sale, printer);
  const textLines = receiptText.split('\n');

  textLines.forEach((line, idx) => {
    const isTitle = idx === 0;
    const isTotalLine = line.startsWith('TOTAL ');
    if (isTitle || isTotalLine) {
      bytes.push(0x1b, 0x45, 0x01); // Bold ON
    }
    bytes.push(...asciiBytes(line), 0x0a);
    if (isTitle || isTotalLine) {
      bytes.push(0x1b, 0x45, 0x00); // Bold OFF
    }
  });

  // Feed 3 baris + GS V 66 0 (Cut paper bagi printer 80mm auto-cutter; aman diabaikan oleh 58mm manual tear)
  bytes.push(0x0a, 0x0a, 0x0a);
  bytes.push(0x1d, 0x56, 0x42, 0x00);

  // Encode ke Base64 tanpa ketergantungan Node Buffer agar berjalan di Hermes Android & Web
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let result = '';
  let i = 0;
  while (i < bytes.length) {
    const b1 = bytes[i++];
    const b2 = i < bytes.length ? bytes[i++] : NaN;
    const b3 = i < bytes.length ? bytes[i++] : NaN;

    const enc1 = b1 >> 2;
    const enc2 = ((b1 & 3) << 4) | (isNaN(b2) ? 0 : b2 >> 4);
    const enc3 = isNaN(b2) ? 64 : ((b2 & 15) << 2) | (isNaN(b3) ? 0 : b3 >> 6);
    const enc4 = isNaN(b3) ? 64 : b3 & 63;

    result +=
      chars.charAt(enc1) +
      chars.charAt(enc2) +
      (enc3 === 64 ? '=' : chars.charAt(enc3)) +
      (enc4 === 64 ? '=' : chars.charAt(enc4));
  }
  return result;
}
