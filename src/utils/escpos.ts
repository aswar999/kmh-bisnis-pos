import { lineOptionsText, PrinterSettings, SaleTransaction } from '../types/models';
import { dueWords } from './orders';
import { formatAngka, formatRp, formatWaktuSingkat, labelMetodeBayar } from './formatters';
import { discountRowLabel } from './promo';

/** Tanggal ambil pesanan di struk: tanggal tetap, bukan "besok", karena struk dibaca belakangan. */
function dueLabel(sale: { dueAt?: string; dueTime?: string }): string {
  const d = new Date(sale.dueAt as string);
  const date = `${String(d.getDate()).padStart(2, '0')}-${String(d.getMonth() + 1).padStart(2, '0')}-${d.getFullYear()}`;
  return sale.dueTime ? `${date} ${sale.dueTime}` : date;
}

/**
 * Generator Struk Teks Rapi (32 karakter untuk 58mm, 48 karakter untuk 80mm)
 * dan Encoder Byte ESC/POS Standar Printer Thermal Bluetooth UMKM (seperti Kasir Pintar).
 */

/**
 * Printer thermal murah hanya mengenal huruf ASCII. Huruf beraksen diganti huruf dasarnya
 * ("Café" jadi "Cafe"), dan emoji serta simbol lain dibuang, supaya tidak tercetak "?" dan
 * lebar kolom tetap pas.
 */
export function toPrintable(text: string): string {
  return Array.from(text.normalize('NFD').replace(/[\u0300-\u036f]/g, ''))
    .map((ch) => {
      const code = ch.codePointAt(0) || 0;
      if (code === 10 || (code >= 32 && code <= 126)) return ch;
      return /\s/.test(ch) ? ' ' : '';
    })
    .join('')
    .replace(/ {2,}/g, ' ');
}

function padLeftRight(left: string, right: string, width: number): string {
  const cleanLeft = toPrintable(left).trim();
  let cleanRight = toPrintable(right).trim();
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
  const trimmed = toPrintable(text).trim();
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

  lines.push(centerLine(printer.shopHeaderName || 'NOTA PENJUALAN', width));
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
  if (sale.fulfillment === 'pesanan' && sale.dueAt) {
    lines.push(padLeftRight(`${dueWords(sale.lines).label}:`, dueLabel(sale), width));
  }
  if (sale.customerName) {
    lines.push(padLeftRight('Pelanggan:', sale.customerName, width));
  }
  if (sale.staffName) {
    lines.push(padLeftRight('Karyawan:', sale.staffName, width));
  }
  lines.push(sep);

  for (const item of sale.lines) {
    lines.push(item.name.slice(0, width));
    const qtyPrice = `  ${formatAngka(item.quantity)} x ${formatAngka(item.unitPrice)}`;
    const sub = `Rp${formatAngka(item.subtotal)}`;
    lines.push(padLeftRight(qtyPrice, sub, width));
    if (staffLineTag(item)) lines.push(`  ${staffLineTag(item)}`.slice(0, width));
    if (showWorker(item)) {
      lines.push(`  Dikerjakan: ${item.operatorName}`.slice(0, width));
    }
    if (lineOptionsText(item)) {
      lines.push(`  ${lineOptionsText(item)}`.slice(0, width));
    }
    if (item.note) {
      lines.push(`  Catatan: ${item.note}`.slice(0, width));
    }
  }

  lines.push(sep);
  if (sale.discountAmount > 0) {
    lines.push(padLeftRight('Subtotal', `Rp${formatAngka(sale.subtotal)}`, width));
    lines.push(padLeftRight(discountRowLabel(sale.discountLabel), `-Rp${formatAngka(sale.discountAmount)}`, width));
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

function asciiBytes(raw: string): number[] {
  const str = toPrintable(raw);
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
  printer: PrinterSettings,
  /** Perintah gambar raster logo (base64), hasil EscPosBluetooth.rasterizeImage. */
  logoRasterBase64?: string
): string {
  const bytes: number[] = [];
  // ESC @ (Initialize printer)
  bytes.push(0x1b, 0x40);
  if (logoRasterBase64) {
    // ESC a 1 (tengah), gambar logo, lalu satu baris kosong
    bytes.push(0x1b, 0x61, 0x01);
    bytes.push(...base64ToBytes(logoRasterBase64), 0x0a);
  }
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

  return bytesToBase64(bytes);
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** Encode ke Base64 tanpa ketergantungan Node Buffer agar berjalan di Hermes Android & Web. */
export function bytesToBase64(bytes: number[]): string {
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
      B64.charAt(enc1) +
      B64.charAt(enc2) +
      (enc3 === 64 ? '=' : B64.charAt(enc3)) +
      (enc4 === 64 ? '=' : B64.charAt(enc4));
  }
  return result;
}

export function base64ToBytes(b64: string): number[] {
  const clean = b64.replace(/[^A-Za-z0-9+/]/g, '');
  const out: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (let i = 0; i < clean.length; i++) {
    buffer = (buffer << 6) | B64.indexOf(clean[i]);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((buffer >> bits) & 0xff);
    }
  }
  return out;
}

/**
 * Struk dalam kalimat biasa untuk WhatsApp: tanpa garis pemisah dan tanpa kolom rata kanan,
 * supaya enak dibaca pembaca layar dan tetap rapi untuk pengguna awas.
 */
export function buildReadableReceiptText(sale: SaleTransaction, printer: PrinterSettings): string {
  // Spasi tak terputus dari Intl diganti spasi biasa supaya rapi di WhatsApp
  const rp = (v: number) => formatRp(v).replace(/ /g, ' ');
  const out: string[] = [];
  out.push(`*${printer.shopHeaderName || 'Nota Penjualan'}*`);
  if (printer.shopSubtitle) out.push(printer.shopSubtitle);
  if (printer.shopPhone) out.push(`WhatsApp: ${printer.shopPhone}`);
  out.push('');
  out.push(`Nomor nota: ${sale.invoiceNumber}`);
  out.push(`Waktu: ${formatWaktuSingkat(sale.createdAt)}`);
  out.push(`Kasir: ${sale.cashierName}`);
  if (sale.customerName) out.push(`Pelanggan: ${sale.customerName}`);
  if (sale.fulfillment === 'pesanan' && sale.dueAt) out.push(`${dueWords(sale.lines).label}: ${dueLabel(sale)}`);
  if (sale.fulfillment === 'pesanan' && sale.deliveryNote) out.push(`Catatan: ${sale.deliveryNote}`);
  if (sale.staffName) out.push(`Karyawan: ${sale.staffName}`);
  out.push('');
  out.push('Pesanan:');
  sale.lines.forEach((l, i) => {
    let line = `${i + 1}. ${l.name}, ${formatAngka(l.quantity)} ${l.unitLabel} kali ${rp(l.unitPrice)}, jumlah ${rp(l.subtotal)}`;
    if (staffLineTag(l)) line += `, ${staffLineTag(l).toLowerCase()}`;
    if (showWorker(l)) line += `, dikerjakan oleh ${l.operatorName}`;
    if (lineOptionsText(l)) line += `, ${lineOptionsText(l)}`;
    if (l.note) line += `, catatan: ${l.note}`;
    out.push(line);
  });
  out.push('');
  if (sale.discountAmount > 0) {
    out.push(`Subtotal: ${rp(sale.subtotal)}`);
    out.push(`${discountRowLabel(sale.discountLabel)}: ${rp(sale.discountAmount)}`);
  }
  out.push(`*Total: ${rp(sale.totalAmount)}*`);
  out.push(`Dibayar dengan ${labelMetodeBayar(sale.paymentMethod)}: ${rp(sale.amountPaid)}`);
  if (sale.paymentStatus === 'lunas') {
    if (sale.changeAmount > 0) out.push(`Kembalian: ${rp(sale.changeAmount)}`);
  } else {
    out.push(`Sisa yang belum dibayar: ${rp(sale.remainingDebt)}`);
  }
  if (printer.footerMessage) {
    out.push('');
    out.push(printer.footerMessage);
  }
  return out.join('\n');
}

/**
 * Nama petugas hanya ditulis di struk untuk jasa (pijat, potong rambut, servis), supaya
 * pelanggan tahu siapa yang mengerjakan. Untuk barang, nama petugas tidak berarti bagi pelanggan.
 */
export function showWorker(line: { operatorName?: string; kind?: string }): boolean {
  return Boolean(line.operatorName) && line.kind === 'jasa_layanan';
}

/**
 * Judul struk baru saat nama usaha berganti. Judul ikut berubah bila masih kosong, sama dengan
 * nama usaha lama, atau berasal dari data contoh. Judul yang diisi sendiri tidak ditimpa.
 */
export function nextShopHeader(current: string, oldBusinessName: string, newBusinessName: string): string {
  const cur = (current || '').trim().toUpperCase();
  const followsName = !cur || cur === (oldBusinessName || '').trim().toUpperCase() || cur.endsWith('(CONTOH)');
  return followsName ? newBusinessName.trim().toUpperCase() : current;
}

/** Keterangan baris pembelian karyawan di struk. */
export function staffLineTag(line: { staffFree?: boolean; listPrice?: number; unitPrice: number }): string {
  if (line.staffFree) return 'Jatah karyawan';
  if (line.listPrice && line.listPrice > line.unitPrice) return 'Harga karyawan';
  return '';
}
