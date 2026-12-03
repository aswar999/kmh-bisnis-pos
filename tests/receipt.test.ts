import { test } from 'node:test';
import assert from 'node:assert/strict';
import { base64ToBytes, buildEscPosBase64, buildReadableReceiptText, bytesToBase64 } from '../src/utils/escpos';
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
