import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDemoState } from '../src/data/demoScenarios';
import { productSales } from '../src/utils/productSales';
import { computeSakReportFor } from '../src/utils/report';

test('produk terlaris: jumlah penjualan bersih semua produk sama dengan penjualan bersih laporan', () => {
  const s = createDemoState('produk');
  const { products } = productSales(s, undefined, 'all', 'penjualan');
  assert.ok(products.length > 0);
  const r = computeSakReportFor(s, {}, 'all');
  const total = products.reduce((a, p) => a + p.netSales, 0);
  assert.ok(Math.abs(total - r.netRevenue) <= products.length, `produk ${total}, laporan ${r.netRevenue}`);
  // Urut menurut penjualan, lalu menurut jumlah.
  for (let i = 1; i < products.length; i++) assert.ok(products[i - 1].netSales >= products[i].netSales);
  const byQty = productSales(s, undefined, 'all', 'jumlah').products;
  for (let i = 1; i < byQty.length; i++) assert.ok(byQty[i - 1].quantity >= byQty[i].quantity);
});

test('pilihan terjual dihitung per pilihan', () => {
  const s = createDemoState('produk');
  const base = s.sales.find((x) => !x.voidedAt && x.lines.length && !x.lines[0].staffFree && !x.fulfillment)!;
  const line = { ...base.lines[0], options: [{ group: 'Ukuran', name: 'Besar', priceDelta: 5_000 }] };
  const sale = { ...base, id: 'uji', lines: [line] };
  const { options } = productSales({ ...s, sales: [sale] }, undefined, 'all');
  assert.equal(options.length, 1);
  assert.equal(options[0].quantity, line.quantity);
  assert.equal(options[0].extraSales, 5_000 * line.quantity);
});
