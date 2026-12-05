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
  // Titik ribuan tanpa koma: "5.000" lima ribu, bukan lima
  assert.equal(parseDecimalInput('5.000'), 5000);
  assert.equal(parseDecimalInput('1.500.000'), 1_500_000);
  assert.equal(parseDecimalInput('Rp 25.000'), 25_000);
  assert.equal(parseDecimalInput('2.500'), 2500);
  assert.equal(parseDecimalInput('0.25'), 0.25);
  assert.equal(parseDecimalInput('12.50'), 12.5);
  assert.equal(parseDecimalInput(''), 0);
  assert.equal(parseDecimalInput('abc'), 0);
});

import { expenseInPeriod, prepaidRemaining } from '../src/utils/accounting';
import { CashLedgerEntry } from '../src/types/models';

const sewa = (coversMonths?: number): CashLedgerEntry => ({
  id: 'x',
  createdAt: '2026-01-01T00:00:00.000Z',
  direction: 'out',
  activity: 'operasi',
  category: 'sewa_dan_bazar',
  unitId: 'all',
  walletId: 'wal-bank',
  amount: 12_000_000,
  description: 'Sewa ruko',
  recordedBy: 'Pemilik',
  coversMonths,
});

test('sewa setahun dibebankan rata, tidak sekaligus di bulan bayar', () => {
  const jan = expenseInPeriod(sewa(12), '2026-01-01T00:00:00.000Z', '2026-01-31T23:59:59.000Z');
  assert.ok(jan > 900_000 && jan < 1_100_000, `Januari sekitar Rp1 juta, dapat ${jan}`);
  const full = expenseInPeriod(sewa(12), undefined, '2027-06-01T00:00:00.000Z');
  assert.equal(full, 12_000_000, 'setelah setahun seluruhnya sudah menjadi beban');
  assert.equal(expenseInPeriod(sewa(), '2026-01-01T00:00:00.000Z', '2026-01-31T00:00:00.000Z'), 12_000_000, 'biaya biasa sekaligus');
  assert.equal(expenseInPeriod(sewa(), '2026-02-01T00:00:00.000Z', '2026-02-28T00:00:00.000Z'), 0);
});

test('sisa sewa dibayar di muka tercatat sebagai aset', () => {
  const rem = prepaidRemaining(sewa(12), '2026-07-02T00:00:00.000Z');
  assert.ok(rem > 5_800_000 && rem < 6_200_000, `setengah tahun tersisa sekitar Rp6 juta, dapat ${rem}`);
  assert.equal(prepaidRemaining(sewa(), '2026-07-02T00:00:00.000Z'), 0);
  // Beban + sisa selalu sama dengan uang yang dibayar
  const at = '2026-04-15T00:00:00.000Z';
  assert.equal(expenseInPeriod(sewa(12), undefined, at) + prepaidRemaining(sewa(12), at), 12_000_000);
});

import { formatRpLisan } from '../src/utils/formatters';

test('angka sangat besar dibacakan dengan miliar dan triliun', () => {
  assert.equal(formatRpLisan(1_250_000_000), '1 miliar 250 juta rupiah');
  assert.equal(formatRpLisan(12_000_000_000_000), '12 triliun rupiah');
  assert.equal(formatRpLisan(48_500), '48 ribu 500 rupiah');
});
