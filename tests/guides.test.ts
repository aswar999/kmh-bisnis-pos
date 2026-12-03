import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computePriceGuide } from '../src/utils/priceGuide';
import { computeWageGuide } from '../src/utils/wageGuide';
import { PROVINCE_WAGE_DATA } from '../src/data/bpsWageData';

test('harga jual gorengan: modal bahan, biaya lain, dan harga saran', () => {
  const r = computePriceGuide({
    batchCost: 60_000,
    batchYield: 50,
    packagingPerUnit: 100,
    monthlyCosts: 1_500_000,
    monthlyUnits: 1_500,
    profitMode: 'rupiah',
    profitValue: 500,
    marketPrice: 0,
  }, 'potong');
  assert.ok(r);
  assert.equal(Math.round(r.materialPerUnit), 1300);
  assert.equal(Math.round(r.overheadPerUnit), 1000);
  assert.equal(Math.round(r.fullCost), 2300);
  assert.equal(r.suggested, 3000);
  assert.ok(r.thin <= r.suggested && r.suggested <= r.safe);
});

test('persen dari harga jual berbeda dengan menaikkan modal', () => {
  const r = computePriceGuide({
    batchCost: 7_000,
    batchYield: 1,
    packagingPerUnit: 0,
    monthlyCosts: 0,
    monthlyUnits: 0,
    profitMode: 'persen',
    profitValue: 30,
    marketPrice: 0,
  });
  assert.ok(r);
  assert.equal(r.suggested, 10_000);
  assert.ok(r.warnings.some((w) => w.includes('gaji Anda sendiri')));
});

test('harga pasar di bawah modal diperingatkan', () => {
  const r = computePriceGuide({
    batchCost: 10_000,
    batchYield: 2,
    packagingPerUnit: 0,
    monthlyCosts: 0,
    monthlyUnits: 0,
    profitMode: 'rupiah',
    profitValue: 1000,
    marketPrice: 4000,
  });
  assert.ok(r?.warnings.some((w) => w.includes('lebih rendah dari modal penuh')));
});

test('data BPS lengkap 38 provinsi tanpa angka kosong (kecuali desa Jakarta)', () => {
  assert.equal(PROVINCE_WAGE_DATA.length, 38);
  PROVINCE_WAGE_DATA.forEach((p) => {
    assert.ok(p.povertyCity > 400_000 && p.consumption > 900_000, p.name);
    if (p.id !== 'dki-jakarta') assert.ok(p.povertyRural > 400_000, p.name);
  });
});

test('gaji: batas bawah Jawa Timur kota dan tiga pilihan', () => {
  const r = computeWageGuide({
    provinceId: 'jawa-timur',
    area: 'kota',
    daysPerMonth: 26,
    hoursPerDay: 8,
    dailyRevenue: 400_000,
    dailyGoodsCost: 200_000,
    dailyOtherCosts: 30_000,
    dailyUnits: 200,
  });
  assert.ok(r);
  // max(50% x 1.419.140, 125% x 630.615) = 788.269 -> dibulatkan ke atas
  assert.equal(r.floorMonthly, 789_000);
  assert.equal(r.options.length, 3);
  assert.ok(r.options[0].summary.includes('per hari'));
});

test('gaji: paruh waktu dihitung sebanding, usaha baru tanpa angka diminta melengkapi', () => {
  const full = computeWageGuide({ provinceId: 'bali', area: 'kota', daysPerMonth: 26, hoursPerDay: 8, dailyRevenue: 0, dailyGoodsCost: 0, dailyOtherCosts: 0, dailyUnits: 0 });
  const half = computeWageGuide({ provinceId: 'bali', area: 'kota', daysPerMonth: 26, hoursPerDay: 4, dailyRevenue: 0, dailyGoodsCost: 0, dailyOtherCosts: 0, dailyUnits: 0 });
  assert.ok(full && half);
  assert.ok(Math.abs(half.floorMonthly - full.floorMonthly / 2) <= 1000);
  assert.equal(full.options.length, 0);
  assert.ok(full.warnings[0].includes('perkiraan penjualan'));
});

test('jasa dengan bagi hasil: harga menutup modal setelah bagian petugas', () => {
  const r = computePriceGuide({
    kind: 'jasa', batchCost: 5_000, batchYield: 1, packagingPerUnit: 0, monthlyCosts: 0, monthlyUnits: 0,
    profitMode: 'rupiah', profitValue: 15_000, marketPrice: 0, sharePercent: 60,
  }, 'sesi');
  assert.ok(r);
  // (5.000 + 15.000) / 0,4 = 50.000
  assert.equal(r.suggested, 50_000);
  assert.ok(r.lines.some((l) => l.includes('Bagi hasil petugas 60 persen')));
});

test('jasa dengan upah per jam dan jual ulang', () => {
  const jasa = computePriceGuide({
    kind: 'jasa', batchCost: 0, batchYield: 1, packagingPerUnit: 0, monthlyCosts: 0, monthlyUnits: 0,
    profitMode: 'rupiah', profitValue: 10_000, marketPrice: 0, laborPerUnit: 20_000,
  }, 'sesi');
  assert.equal(jasa?.suggested, 30_000);
  const ulang = computePriceGuide({
    kind: 'jual_ulang', batchCost: 48_000, batchYield: 24, packagingPerUnit: 0, monthlyCosts: 0, monthlyUnits: 0,
    profitMode: 'rupiah', profitValue: 1_000, marketPrice: 0,
  }, 'botol');
  assert.equal(ulang?.suggested, 3_000);
  assert.ok(ulang?.lines[0].startsWith('Modal beli per botol'));
});

test('gaji: pilihan menyertakan cadangan THR seperduabelas', () => {
  const r = computeWageGuide({ provinceId: 'jawa-timur', area: 'kota', daysPerMonth: 26, hoursPerDay: 8, dailyRevenue: 400_000, dailyGoodsCost: 200_000, dailyOtherCosts: 30_000, dailyUnits: 0 });
  assert.ok(r);
  const o = r.options[0];
  assert.ok(Math.abs(o.monthlyWithThr - (o.monthly * 13) / 12) <= 1000);
  assert.ok(r.warnings.some((w) => w.startsWith('THR wajib')));
});
