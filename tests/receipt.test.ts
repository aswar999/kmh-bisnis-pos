import { test } from 'node:test';
import assert from 'node:assert/strict';
import { base64ToBytes, buildEscPosBase64, buildReadableReceiptText, bytesToBase64, nextShopHeader } from '../src/utils/escpos';
import { createDemoState } from '../src/data/demoScenarios';
import { DEFAULT_PRINTER_SETTINGS } from '../src/data/seedData';

const NOW = Date.parse('2026-12-02T12:00:00+07:00');

test('base64 bolak-balik utuh', () => {
  const bytes = Array.from({ length: 300 }, (_, i) => (i * 37) % 256);
  assert.deepEqual(base64ToBytes(bytesToBase64(bytes)), bytes);
  assert.equal(bytesToBase64([77, 97, 110]), 'TWFu');
});

test('teks struk WhatsApp mudah dibaca: tanpa garis pemisah, ada total', () => {
  const s = createDemoState('produk', NOW);
  const sale = s.sales[0];
  const text = buildReadableReceiptText(sale, { ...DEFAULT_PRINTER_SETTINGS, shopHeaderName: 'Kedai Kopi' });
  assert.ok(text.includes(`Nomor nota: ${sale.invoiceNumber}`));
  assert.ok(text.includes('Total: Rp'));
  assert.ok(text.includes('1. '));
  assert.ok(!/[-=]{4,}/.test(text), 'tidak ada deretan tanda hubung atau sama dengan');
  assert.ok(!text.includes('```'));
  assert.ok(!text.includes('\u00a0'));
});

test('logo disisipkan di awal data cetak, rata tengah', () => {
  const s = createDemoState('produk', NOW);
  const logo = bytesToBase64([0x1d, 0x76, 0x30, 0x00, 1, 0, 1, 0, 0xff]);
  const bytes = base64ToBytes(buildEscPosBase64(s.sales[0], DEFAULT_PRINTER_SETTINGS, logo));
  assert.deepEqual(bytes.slice(0, 14), [0x1b, 0x40, 0x1b, 0x61, 0x01, 0x1d, 0x76, 0x30, 0x00, 1, 0, 1, 0, 0xff]);
  const plain = base64ToBytes(buildEscPosBase64(s.sales[0], DEFAULT_PRINTER_SETTINGS));
  assert.deepEqual(plain.slice(0, 5), [0x1b, 0x40, 0x1b, 0x61, 0x00]);
});

test('struk menulis siapa yang mengerjakan hanya untuk jasa', () => {
  const s = createDemoState('campuran', NOW);
  const sale = s.sales.find((x) => x.lines.some((l) => l.kind === 'jasa_layanan') && x.lines.some((l) => l.kind !== 'jasa_layanan'))!;
  // Barang di nota ini juga diberi petugas, seperti yang dilakukan kasir
  const withStaff = { ...sale, lines: sale.lines.map((l) => ({ ...l, operatorName: l.operatorName || 'Bu Wati' })) };
  const text = buildReadableReceiptText(withStaff, DEFAULT_PRINTER_SETTINGS);
  withStaff.lines.forEach((l) => {
    const row = text.split('\n').find((r) => r.includes(l.name))!;
    assert.equal(row.includes('dikerjakan oleh'), l.kind === 'jasa_layanan', row);
  });
  assert.ok(!text.includes('petugas'));
});

test('judul struk mengikuti nama usaha kecuali diisi sendiri', () => {
  assert.equal(nextShopHeader('', 'Lama', 'Kedai Baru'), 'KEDAI BARU');
  assert.equal(nextShopHeader('KEDAI LAMA', 'Kedai Lama', 'Kedai Baru'), 'KEDAI BARU');
  assert.equal(nextShopHeader('KOMUNITAS MATA HATI (CONTOH)', 'Rumah Sehat (Contoh)', 'Laundry (Contoh)'), 'LAUNDRY (CONTOH)');
  assert.equal(nextShopHeader('Warung Bu Sri Cabang 2', 'Warung Bu Sri', 'Warung Sri'), 'Warung Bu Sri Cabang 2');
});

import { toPrintable } from '../src/utils/escpos';

test('struk: huruf beraksen jadi huruf dasar, emoji dibuang', () => {
  assert.equal(toPrintable('Café Crème'), 'Cafe Creme');
  assert.equal(toPrintable('Kopi ☕ Susu'), 'Kopi Susu');
  assert.equal(toPrintable('Es Teh 🍵'), 'Es Teh ');
  assert.equal(toPrintable('Rp 5.000'), 'Rp 5.000');
});

test('struk mencetak permintaan cepat', () => {
  const s = createDemoState('produk', NOW);
  const base = s.sales.find((x) => !x.voidedAt && x.lines.length > 0)!;
  const sale = { ...base, lines: [{ ...base.lines[0], options: [{ group: 'Permintaan', name: 'Kurang gula', priceDelta: 0 }] }] };
  assert.match(buildReadableReceiptText(sale, DEFAULT_PRINTER_SETTINGS), /Kurang gula/);
});
