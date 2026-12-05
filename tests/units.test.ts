import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describeUnit, findUnit, formatQty, materialUnits, toBaseQty, unitChoices } from '../src/utils/units';

const gula = { recipeUnit: 'gram', purchaseUnit: 'kg (1.000 gram)', conversionFactor: 1000 };
const air = { recipeUnit: 'botol', purchaseUnit: 'dus', conversionFactor: 24 };
const beras = { recipeUnit: 'gram', purchaseUnit: 'kg', conversionFactor: 1000, packUnits: [{ name: 'karung', factor: 50_000, contains: 50, containsUnit: 'kg' }] };

test('satuan baku dikenali otomatis dari satuan dasar', () => {
  const names = materialUnits(gula).map((u) => u.name);
  assert.deepEqual(names, ['gram', 'ons', 'kg', 'kuintal', 'ton']);
  assert.equal(findUnit(gula, 'kilo')?.factor, 1000);
  assert.equal(findUnit(gula, 'ons')?.factor, 100, 'ons = 100 gram');
  assert.ok(!unitChoices(gula).some((u) => u.name === 'ton'), 'ton tidak di daftar utama');
  const ml = { recipeUnit: 'ml', purchaseUnit: 'liter', conversionFactor: 1000 };
  assert.equal(toBaseQty(ml, 1.5, 'liter'), 1500);
});

test('satuan beli lama menjadi kemasan, tanpa migrasi data', () => {
  const units = materialUnits(air);
  assert.deepEqual(units.map((u) => [u.name, u.factor, u.kind]), [
    ['botol', 1, 'dasar'],
    ['dus', 24, 'kemasan'],
  ]);
  assert.equal(toBaseQty(air, 3, 'dus'), 72);
});

test('stok ditampilkan dalam satuan yang mudah dibaca', () => {
  assert.equal(formatQty(gula, 1970), '1,97 kg');
  assert.equal(formatQty(gula, 15), '15 gram');
  assert.equal(formatQty(air, 53), '2 dus dan 5 botol');
  assert.equal(formatQty(air, 48), '2 dus');
  assert.equal(formatQty(beras, 62_500), '1 karung dan 12,5 kg');
  assert.equal(formatQty(air, -3), 'minus 3 botol');
  assert.equal(formatQty(air, 0), '0 botol');
});

test('satuan dibacakan lengkap untuk pembaca layar', () => {
  assert.equal(formatQty(gula, 1970, { spoken: true }), '1,97 kilogram');
  const susu = { recipeUnit: 'ml', purchaseUnit: 'liter', conversionFactor: 1000 };
  assert.equal(formatQty(susu, 250, { spoken: true }), '250 mililiter');
  const tisu = { recipeUnit: 'pcs', purchaseUnit: 'pak', conversionFactor: 10 };
  assert.equal(formatQty(tisu, 3, { spoken: true }), '3 buah');
});

test('kalimat pratinjau isi kemasan', () => {
  assert.equal(describeUnit(air, findUnit(air, 'dus')!), '1 dus berisi 24 botol');
  assert.equal(describeUnit(beras, findUnit(beras, 'karung')!, { spoken: true }), '1 karung berisi 50 kilogram');
});

test('kemasan bertingkat: dus berisi 4 pak isi 6', () => {
  const m = { recipeUnit: 'botol', purchaseUnit: 'botol', conversionFactor: 1, packUnits: [{ name: 'pak', factor: 6 }, { name: 'dus', factor: 24, contains: 4, containsUnit: 'pak' }] };
  assert.equal(formatQty(m, 31), '1 dus, 1 pak dan 1 botol');
  assert.equal(materialUnits(m).find((u) => u.name === 'dus')?.note, 'isi 4 pak');
});

import { convertQtyText, standardFactor } from '../src/utils/units';
import { parseDecimalInput } from '../src/utils/formatters';

test('konversi satuan baku tidak perlu diisi, dan angka ikut diubah saat satuan diganti', () => {
  assert.equal(standardFactor('kg', 'gram'), 1000);
  assert.equal(standardFactor('liter', 'ml'), 1000);
  assert.equal(standardFactor('dus', 'botol'), null);
  assert.equal(convertQtyText(gula, '2500', 'gram', 'kg', parseDecimalInput), '2,5');
  assert.equal(convertQtyText(air, '2', 'dus', 'botol', parseDecimalInput), '48');
});

import { isMeasureUnit } from '../src/utils/units';

test('satuan ukur boleh pecahan di Kasir, satuan hitungan tidak', () => {
  assert.equal(isMeasureUnit('kg'), true);
  assert.equal(isMeasureUnit('jam'), true);
  assert.equal(isMeasureUnit('meter'), true);
  assert.equal(isMeasureUnit('porsi'), false);
  assert.equal(isMeasureUnit('botol'), false);
});

import { splitIntoPacks } from '../src/utils/units';

test('stok dipecah ke kemasan untuk hitung ulang beberapa tingkat', () => {
  const r = splitIntoPacks(air, 53);
  assert.deepEqual(r.packs.map((p) => [p.name, p.count]), [['dus', 2]]);
  assert.equal(r.rest, 5);
  const b = splitIntoPacks(beras, 62_500);
  assert.deepEqual(b.packs.map((p) => [p.name, p.count]), [['karung', 1]]);
  assert.equal(b.rest, 12_500, 'sisa dalam gram: 12,5 kg');
  // Dijumlahkan kembali sama dengan stok semula.
  assert.equal(r.packs.reduce((a, p) => a + p.count * p.factor, 0) + r.rest, 53);
});
