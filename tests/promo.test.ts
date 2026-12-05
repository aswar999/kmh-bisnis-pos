import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDemoState } from '../src/data/demoScenarios';
import { Promo, SaleTransaction } from '../src/types/models';
import { combineDiscounts, computeDiscount, describePromo, discountRowLabel, itemDiscountAmount, promoUsage, saleLineDiscounts, validatePromo } from '../src/utils/promo';
import { computeSakReportFor } from '../src/utils/report';

const lines = [
  { catalogItemId: 'a', unitPrice: 20000, quantity: 2 },
  { catalogItemId: 'b', unitPrice: 15000, quantity: 1 },
  { catalogItemId: 'c', unitPrice: 0, quantity: 1, staffFree: true },
];

test('diskon persen dibagi ke baris menurut harga dan tidak menyentuh jatah gratis', () => {
  const r = computeDiscount(lines, { kind: 'persen', value: 10 });
  assert.equal(r.total, 5500);
  assert.deepEqual(r.perLine, [4000, 1500, 0]);
  assert.equal(r.applies, true);
});

test('diskon persen dibatasi potongan paling banyak', () => {
  const r = computeDiscount(lines, { kind: 'persen', value: 50, maxDiscount: 10000 });
  assert.equal(r.total, 10000);
  assert.equal(r.perLine.reduce((a, x) => a + x, 0), 10000);
});

test('promo menu tertentu hanya memotong menu itu', () => {
  const r = computeDiscount(lines, { kind: 'persen', value: 20, itemIds: ['b'] });
  assert.deepEqual(r.perLine, [0, 3000, 0]);
  const none = computeDiscount(lines, { kind: 'persen', value: 20, itemIds: ['x'] });
  assert.equal(none.applies, false);
  assert.equal(none.total, 0);
});

test('potongan rupiah per barang dikali jumlah, tidak melebihi harga', () => {
  const r = computeDiscount(lines, { kind: 'rupiah_per_barang', value: 2000 });
  assert.deepEqual(r.perLine, [4000, 2000, 0]);
  const big = computeDiscount(lines, { kind: 'rupiah_per_barang', value: 30000 });
  assert.deepEqual(big.perLine, [40000, 15000, 0]);
});

test('potongan rupiah per nota tidak melebihi total, dan pembulatan tetap pas', () => {
  const r = computeDiscount(lines, { kind: 'rupiah', value: 100000 });
  assert.equal(r.total, 55000);
  const odd = computeDiscount(
    [
      { catalogItemId: 'a', unitPrice: 10000, quantity: 1 },
      { catalogItemId: 'b', unitPrice: 10000, quantity: 1 },
      { catalogItemId: 'c', unitPrice: 10000, quantity: 1 },
    ],
    { kind: 'rupiah', value: 1000 }
  );
  assert.equal(odd.perLine.reduce((a, x) => a + x, 0), 1000);
});

test('diskon 100 persen menggratiskan, misalnya kunjungan gratis member', () => {
  const r = computeDiscount([{ catalogItemId: 'pijat', unitPrice: 100000, quantity: 1 }], { kind: 'persen', value: 100 });
  assert.equal(r.total, 100000);
});

test('nota lama tanpa bagian per baris dibagi menurut subtotal', () => {
  const shares = saleLineDiscounts({
    discountAmount: 3000,
    lines: [{ subtotal: 20000 }, { subtotal: 10000 }] as SaleTransaction['lines'],
  });
  assert.deepEqual(shares, [2000, 1000]);
});

test('isian promo diperiksa', () => {
  assert.equal(validatePromo({ name: '', kind: 'persen', value: 10 }, false), 'Isi nama promo dulu');
  assert.equal(validatePromo({ name: 'A', kind: 'persen', value: 120 }, false), 'Diskon persen paling banyak 100');
  assert.equal(validatePromo({ name: 'A', kind: 'rupiah', value: 5000 }, true), 'Pilih paling sedikit satu produk');
  assert.equal(validatePromo({ name: 'A', kind: 'rupiah', value: 5000, itemIds: ['x'] }, true), null);
});

test('laporan merinci potongan per promo dan per unit memakai bagian baris', () => {
  const s = createDemoState('campuran');
  const base = s.sales.find((x) => !x.voidedAt && !x.fulfillment && x.lines.length >= 1 && x.discountAmount === 0 && !x.lines[0].staffFree && x.lines[0].subtotal > 0)!;
  assert.ok(base, 'ada nota contoh');
  const line = base.lines[0];
  const promo: Promo = { id: 'promo-uji', name: 'Promo Uji', kind: 'persen', value: 10, active: true, createdAt: base.createdAt };
  const disc = Math.round(line.subtotal * 0.1);
  const sale: SaleTransaction = {
    ...base,
    id: 'sal-uji',
    invoiceNumber: 'INV-UJI',
    lines: [{ ...line, discount: disc }],
    subtotal: line.subtotal,
    discountAmount: disc,
    discountLabel: promo.name,
    promoId: promo.id,
    totalAmount: line.subtotal - disc,
  };
  const before = computeSakReportFor(s, {}, 'all');
  const after = computeSakReportFor({ ...s, sales: [...s.sales, sale], promos: [promo] }, {}, 'all');
  assert.equal(after.totalDiscounts - before.totalDiscounts, disc);
  assert.equal(after.discountsByLabel.find((d) => d.label === 'Promo Uji')?.amount, disc);
  const otherUnit = s.units.find((u) => u.id !== line.unitId);
  if (otherUnit) {
    const b = computeSakReportFor(s, {}, otherUnit.id);
    const a = computeSakReportFor({ ...s, sales: [...s.sales, sale] }, {}, otherUnit.id);
    assert.equal(a.totalDiscounts, b.totalDiscounts, 'unit lain tidak ikut menanggung diskon');
  }
  assert.deepEqual(promoUsage([sale], promo.id), { count: 1, total: disc });
  assert.match(describePromo(promo, s.catalog), /10 persen, untuk semua produk/);
});

test('diskon per produk: rupiah per barang dan persen, tidak melebihi harga', () => {
  assert.equal(itemDiscountAmount({ catalogItemId: 'a', unitPrice: 20000, quantity: 2, itemDiscount: { kind: 'rupiah', value: 5000 } }), 10000);
  assert.equal(itemDiscountAmount({ catalogItemId: 'a', unitPrice: 20000, quantity: 2, itemDiscount: { kind: 'persen', value: 25 } }), 10000);
  assert.equal(itemDiscountAmount({ catalogItemId: 'a', unitPrice: 20000, quantity: 1, itemDiscount: { kind: 'rupiah', value: 50000 } }), 20000);
  assert.equal(itemDiscountAmount({ catalogItemId: 'c', unitPrice: 0, quantity: 1, staffFree: true, itemDiscount: { kind: 'persen', value: 50 } }), 0);
});

test('diskon per produk lebih dulu, lalu diskon nota dari sisa harganya', () => {
  const withItem = [{ ...lines[0], itemDiscount: { kind: 'rupiah' as const, value: 5000 } }, lines[1], lines[2]];
  const onlyItem = combineDiscounts(withItem, null);
  assert.equal(onlyItem.total, 10000);
  assert.deepEqual(onlyItem.perLine, [10000, 0, 0]);
  // Sisa harga 30.000 + 15.000 = 45.000; diskon nota 10 persen = 4.500
  const both = combineDiscounts(withItem, { kind: 'persen', value: 10 });
  assert.equal(both.itemTotal, 10000);
  assert.equal(both.notaTotal, 4500);
  assert.equal(both.total, 14500);
  assert.deepEqual(both.perLine, [13000, 1500, 0]);
  // Tanpa diskon per produk, hasilnya sama dengan diskon nota biasa
  assert.deepEqual(combineDiscounts(lines, { kind: 'persen', value: 10 }).perLine, computeDiscount(lines, { kind: 'persen', value: 10 }).perLine);
});

test('tulisan diskon di struk tidak mengulang kata diskon', () => {
  assert.equal(discountRowLabel('Promo Pelajar'), 'Diskon Promo Pelajar');
  assert.equal(discountRowLabel('Diskon per produk'), 'Diskon per produk');
  assert.equal(discountRowLabel(undefined), 'Diskon');
});
