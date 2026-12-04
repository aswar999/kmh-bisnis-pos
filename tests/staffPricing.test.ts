import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyStaffPricing, usedFreeAllowance } from '../src/utils/staffPricing';
import { computeSakReportFor } from '../src/utils/report';
import { createDemoState } from '../src/data/demoScenarios';
import { CartLine, CatalogMenuItem, SaleLineRecord, SaleTransaction } from '../src/types/models';

const NOW = Date.parse('2026-12-02T12:00:00+07:00');

const kopi = {
  id: 'kopi',
  sellingPrice: 15000,
  staffPrice: 10000,
  staffFreePerShift: 1,
} as CatalogMenuItem;

const line = (qty: number): CartLine => ({
  catalogItemId: 'kopi',
  sku: 'K',
  name: 'Kopi Susu',
  shortSpokenName: 'Kopi Susu',
  unitId: 'u1',
  kind: 'racikan_resep',
  unitLabel: 'gelas',
  unitPrice: 15000,
  effectiveUnitHpp: 5000,
  hppKnown: true,
  quantity: qty,
  operatorSharePercent: 0,
});

test('jatah gratis dipakai dulu, sisanya harga karyawan', () => {
  const r = applyStaffPricing([line(3)], [kopi], new Map());
  assert.equal(r.lines.length, 2);
  assert.deepEqual(
    r.lines.map((l) => [l.quantity, l.unitPrice, Boolean(l.staffFree)]),
    [
      [1, 0, true],
      [2, 10000, false],
    ]
  );
  assert.equal(r.savings, 15000 + 2 * 5000);
  assert.ok(r.explanations[0].includes('1 gratis dari jatah'));
});

test('jatah yang sudah terpakai di shift ini tidak dipakai lagi', () => {
  const sale = {
    id: 's1',
    createdAt: new Date(NOW).toISOString(),
    shiftId: 'sh1',
    staffOperatorId: 'op1',
    lines: [{ ...line(1), unitPrice: 0, staffFree: true } as SaleLineRecord],
  } as SaleTransaction;
  const used = usedFreeAllowance([sale], 'op1', 'sh1', new Date(NOW));
  assert.equal(used.get('kopi'), 1);
  const r = applyStaffPricing([line(1)], [kopi], used);
  assert.equal(r.lines[0].unitPrice, 10000);
  // Shift lain: jatah baru
  assert.equal(usedFreeAllowance([sale], 'op1', 'sh2', new Date(NOW)).size, 0);
});

test('laporan: jatah gratis bukan penjualan, harga karyawan dicatat sebagai potongan', () => {
  const s = createDemoState('produk', NOW);
  const base = computeSakReportFor(s, {}, 'all');
  const free = { ...line(1), unitPrice: 0, listPrice: 15000, staffFree: true, subtotal: 0, totalHpp: 5000, operatorShareAmount: 0 };
  const staff = { ...line(2), unitPrice: 10000, listPrice: 15000, subtotal: 20000, totalHpp: 10000, operatorShareAmount: 0 };
  const sale = {
    ...s.sales[0],
    id: 'staff-sale',
    voidedAt: undefined,
    fulfillment: undefined,
    lines: [free, staff],
    subtotal: 20000,
    discountAmount: 0,
    totalAmount: 20000,
  } as SaleTransaction;
  const r = computeSakReportFor({ ...s, sales: [sale, ...s.sales] }, {}, 'all');
  assert.equal(r.grossRevenue - base.grossRevenue, 30000);
  assert.equal(r.staffPriceDiscounts - base.staffPriceDiscounts, 10000);
  assert.equal(r.netRevenue - base.netRevenue, 20000);
  assert.equal(r.staffAllowanceCost - base.staffAllowanceCost, 5000);
  assert.equal(r.soldItemsHpp - base.soldItemsHpp, 10000);
});
