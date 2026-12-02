import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  accumulatedDepreciation,
  bookValue,
  depreciationInPeriod,
  isActiveSale,
} from '../src/utils/accounting';
import { parseDecimalInput } from '../src/utils/formatters';
import { FixedAsset, SaleTransaction } from '../src/types/models';

const mesinKopi: FixedAsset = {
  id: 'a1',
  name: 'Mesin Kopi',
  unitId: 'unit-utama',
  purchasedAt: '2026-01-01T00:00:00.000Z',
  cost: 4_800_000,
  usefulLifeMonths: 48,
};

test('penyusutan garis lurus: setengah umur pakai = setengah harga', () => {
  // 24 bulan rata-rata = 730,5 hari
  const half = new Date(Date.parse(mesinKopi.purchasedAt) + 730.5 * 86_400_000).toISOString();
  assert.equal(accumulatedDepreciation(mesinKopi, half), 2_400_000);
  assert.equal(bookValue(mesinKopi, half), 2_400_000);
});

test('penyusutan berhenti setelah umur pakai habis', () => {
  assert.equal(accumulatedDepreciation(mesinKopi, '2035-01-01T00:00:00.000Z'), 4_800_000);
  assert.equal(bookValue(mesinKopi, '2035-01-01T00:00:00.000Z'), 0);
});

test('belum ada penyusutan sebelum tanggal beli, dan aset tanpa umur tidak disusutkan', () => {
  assert.equal(accumulatedDepreciation(mesinKopi, '2025-06-01T00:00:00.000Z'), 0);
  const tanah = { ...mesinKopi, usefulLifeMonths: 0 };
  assert.equal(accumulatedDepreciation(tanah, '2030-01-01T00:00:00.000Z'), 0);
});

test('beban per periode dijumlah sama dengan akumulasi', () => {
  const jan = depreciationInPeriod(mesinKopi, '2026-01-01T00:00:00.000Z', '2026-02-01T00:00:00.000Z');
  const febDec = depreciationInPeriod(mesinKopi, '2026-02-01T00:00:00.000Z', '2027-01-01T00:00:00.000Z');
  assert.equal(jan + febDec, accumulatedDepreciation(mesinKopi, '2027-01-01T00:00:00.000Z'));
  // kira-kira Rp 100.000 per bulan
  assert.ok(Math.abs(jan - 100_000) < 3_000, `penyusutan Januari ${jan}`);
});

test('nota yang dibatalkan tidak dihitung', () => {
  const sale = { voidedAt: undefined } as unknown as SaleTransaction;
  assert.equal(isActiveSale(sale), true);
  assert.equal(isActiveSale({ ...sale, voidedAt: '2026-12-02T00:00:00.000Z' }), false);
});

test('angka desimal gaya Indonesia dibaca benar', () => {
  assert.equal(parseDecimalInput('1,5'), 1.5);
  assert.equal(parseDecimalInput('1.5'), 1.5);
  assert.equal(parseDecimalInput('1.250,5'), 1250.5);
  assert.equal(parseDecimalInput(''), 0);
  assert.equal(parseDecimalInput('abc'), 0);
});
