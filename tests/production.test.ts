import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCleanProductionState } from '../src/data/seedData';
import { applyMarkDelivered, deductStockForSale } from '../src/utils/ledgerOps';
import { allocateRecipeHpp, applyProduction, defaultShelfLife, productionTargets, remainingBatches, shelfStatus } from '../src/utils/production';
import { computeSakReportFor } from '../src/utils/report';
import { stockMismatches } from '../src/utils/stockLedger';
import { CatalogMenuItem, KmhAppState, RawMaterial, SaleTransaction } from '../src/types/models';

let n = 0;
const makeId = (p: string) => `${p}-p${++n}`;
const DAY = 86_400_000;
const T0 = Date.parse('2026-12-01T01:00:00.000Z');
const iso = (days: number) => new Date(T0 + days * DAY).toISOString();

function mat(id: string, name: string, unit: string, cost: number, stock: number, extra: Partial<RawMaterial> = {}): RawMaterial {
  return {
    id, code: id, name, unitId: 'u1', category: 'bahan_utama', purchaseUnit: unit, recipeUnit: unit, conversionFactor: 1,
    lastPurchasePackPrice: 0, costPerRecipeUnit: cost, stockBasecamp: stock, stockBooth: 0, minStockAlert: 0, ...extra,
  } as RawMaterial;
}

/** KoPiCek: susu cream (racikan), kopsuren gelas (racik di tempat), kopsuren botol (buatan sendiri). */
function kedai(): KmhAppState {
  const s = createCleanProductionState('KoPiCek Uji');
  s.units = [{ ...s.units[0], id: 'u1' }];
  s.materials = [
    mat('uht', 'Susu UHT', 'ml', 20, 5000),
    mat('creamer', 'Creamer', 'gram', 50, 1000),
    mat('kopi', 'Biji Kopi', 'gram', 200, 1000),
    // 1.000 ml UHT + 100 g creamer = 1.100 ml susu cream
    mat('cream', 'Susu Cream', 'ml', 0, 0, { madeFrom: [{ rawMaterialId: 'uht', amount: 1000 }, { rawMaterialId: 'creamer', amount: 100 }], batchYield: 1100 }),
    // 13 g biji kopi = 40 ml espresso
    mat('esp', 'Espresso', 'ml', 0, 0, { madeFrom: [{ rawMaterialId: 'kopi', amount: 13 }], batchYield: 40 }),
  ];
  s.recipes = [
    { id: 'r-gelas', unitId: 'u1', title: 'Kopsuren', category: 'umum', yieldPortions: 1, prepMinutes: 0, equipment: [], overheadPerPortion: 0, steps: [], inclusiveTips: '', updatedAt: iso(0),
      ingredients: [{ rawMaterialId: 'esp', rawMaterialName: 'Espresso', amount: 40, recipeUnit: 'ml' }, { rawMaterialId: 'cream', rawMaterialName: 'Susu Cream', amount: 110, recipeUnit: 'ml' }] },
    { id: 'r-botol', unitId: 'u1', title: 'Kopsuren Botol', category: 'umum', yieldPortions: 1, prepMinutes: 0, equipment: [], overheadPerPortion: 0, steps: [], inclusiveTips: '', updatedAt: iso(0),
      ingredients: [{ rawMaterialId: 'esp', rawMaterialName: 'Espresso', amount: 40, recipeUnit: 'ml' }, { rawMaterialId: 'cream', rawMaterialName: 'Susu Cream', amount: 180, recipeUnit: 'ml' }] },
  ];
  const base: Omit<CatalogMenuItem, 'id' | 'name' | 'shortSpokenName' | 'sku'> = {
    unitId: 'u1', kind: 'racikan_resep', sellingPrice: 18000, hppMode: 'recipe_auto', manualHpp: 0, autoDeductBom: true, finishedStock: 0,
    minFinishedStock: 0, unitLabel: 'gelas', operatorSharePercent: 0, active: true,
  };
  s.catalog = [
    { ...base, id: 'c-gelas', sku: 'G', name: 'Kopsuren', shortSpokenName: 'Kopsuren', recipeId: 'r-gelas' },
    { ...base, id: 'c-botol', sku: 'B', name: 'Kopsuren Botol', shortSpokenName: 'Botol', kind: 'barang_jadi', recipeId: 'r-botol', autoDeductBom: false, unitLabel: 'botol', sellingPrice: 25000 },
  ] as CatalogMenuItem[];
  // Stok awal bahan dasar lewat penyesuaian, seperti saldo awal.
  s.stockMutations = s.materials
    .filter((m) => m.stockBasecamp > 0)
    .map((m) => ({ id: `awal-${m.id}`, createdAt: iso(-1), rawMaterialId: m.id, rawMaterialName: m.name, mutationType: 'penyesuaian_stok' as const, quantityRecipeUnit: m.stockBasecamp, recipeUnit: m.recipeUnit, totalCostImpact: 0, location: 'basecamp' as const, note: 'awal', recordedBy: 'uji' }));
  return s;
}

const get = (s: KmhAppState, id: string) => s.materials.find((m) => m.id === id) as RawMaterial;
const total = (m: RawMaterial) => Math.round((m.stockBasecamp + m.stockBooth) * 100) / 100;

test('yang bisa diproduksi: racikan dan barang jadi yang punya resep', () => {
  const names = productionTargets(kedai()).map((t) => t.name);
  assert.deepEqual(names, ['Susu Cream', 'Espresso', 'Kopsuren Botol']);
});

test('produksi racikan: bahan dasar berkurang, racikan punya stok dan modal', () => {
  const r = applyProduction(kedai(), { kind: 'material', id: 'cream', quantity: 2200, location: 'basecamp', shelfLifeDays: 7, by: 'Uji' }, iso(0), makeId);
  assert.ok(r.ok);
  const s = r.state;
  assert.equal(total(get(s, 'uht')), 3000);
  assert.equal(total(get(s, 'creamer')), 800);
  assert.equal(total(get(s, 'cream')), 2200);
  // 2.000 ml x Rp20 + 200 g x Rp50 = Rp50.000 untuk 2.200 ml
  assert.equal(r.cost, 50_000);
  assert.ok(Math.abs(get(s, 'cream').costPerRecipeUnit - 50_000 / 2200) < 0.001);
  assert.equal(get(s, 'cream').shelfLifeDays, 7);
  assert.deepEqual(stockMismatches(s), []);
});

test('produksi tidak mengubah laba, hanya memindahkan nilai persediaan', () => {
  const s0 = kedai();
  const s1 = applyProduction(s0, { kind: 'material', id: 'cream', quantity: 1100, location: 'basecamp', by: 'Uji' }, iso(0), makeId).state;
  const r0 = computeSakReportFor(s0, {}, 'all');
  const r1 = computeSakReportFor(s1, {}, 'all');
  assert.equal(r1.netProfit, r0.netProfit);
  assert.equal(r1.totalInventoryValue, r0.totalInventoryValue);
});

test('jual per gelas: stok racikan dipakai dulu, kekurangannya diracik di tempat', () => {
  // 220 ml susu cream siap; dua gelas butuh 220 ml (pas), gelas ketiga dari UHT dan creamer.
  const s = applyProduction(kedai(), { kind: 'material', id: 'cream', quantity: 220, location: 'basecamp', by: 'Uji' }, iso(0), makeId).state;
  const uhtBefore = total(get(s, 'uht'));
  const out = deductStockForSale(s, [{ catalogItemId: 'c-gelas', quantity: 3 }], 'booth', { saleId: 's1', invoiceNumber: 'INV-1', by: 'Kasir' }, iso(0), makeId);
  const next = { ...s, ...out };
  assert.equal(total(get(next, 'cream')), 0);
  // Gelas ketiga: 110 ml susu cream = 100 ml UHT + 10 g creamer
  assert.equal(Math.round((uhtBefore - total(get(next, 'uht'))) * 100) / 100, 100);
  // Espresso belum diproduksi: biji kopi dipotong 3 x 13 g
  assert.equal(total(get(next, 'kopi')), 1000 - 39);
  assert.deepEqual(stockMismatches({ ...next, recipeCost: undefined } as unknown as KmhAppState), []);
});

test('modal di nota sama dengan nilai bahan yang terpotong, walau harga bahan naik setelah produksi', () => {
  let s = applyProduction(kedai(), { kind: 'material', id: 'cream', quantity: 1100, location: 'basecamp', by: 'Uji' }, iso(0), makeId).state;
  // Harga susu UHT naik: modal taksiran resep ikut naik, tapi susu cream di stok bermodal lama.
  s = { ...s, materials: s.materials.map((m) => (m.id === 'uht' ? { ...m, costPerRecipeUnit: 30 } : m)) };
  const out = deductStockForSale(s, [{ catalogItemId: 'c-gelas', quantity: 2 }], 'basecamp', { saleId: 's2', invoiceNumber: 'INV-2', by: 'Kasir' }, iso(1), makeId);
  const consumed = out.stockMutations.filter((m) => m.referenceId === 's2').reduce((a, m) => a + m.totalCostImpact, 0);
  assert.equal(out.recipeCost, consumed);
  const lines = allocateRecipeHpp([{ catalogItemId: 'c-gelas', quantity: 2, totalHpp: 99_999, effectiveUnitHpp: 49_999.5, hppKnown: true }], s.catalog, out.recipeCost);
  assert.equal(lines[0].totalHpp, consumed);
});

test('pesanan PO botolan: produksi dulu, stok botol berkurang saat diserahkan', () => {
  let s = applyProduction(kedai(), { kind: 'material', id: 'cream', quantity: 2200, location: 'basecamp', by: 'Uji' }, iso(0), makeId).state;
  const prod = applyProduction(s, { kind: 'item', id: 'c-botol', quantity: 10, location: 'basecamp', shelfLifeDays: 7, by: 'Uji' }, iso(0), makeId);
  assert.ok(prod.ok);
  s = prod.state;
  const botol = s.catalog.find((c) => c.id === 'c-botol') as CatalogMenuItem;
  assert.equal(botol.finishedStock, 10);
  assert.equal(botol.hppMode, 'manual');
  assert.equal(botol.manualHpp, Math.round(prod.cost / 10));
  // Susu cream terpakai 10 x 180 ml dari stok produksi
  assert.equal(total(get(s, 'cream')), 400);
  assert.deepEqual(stockMismatches(s), []);

  const order: SaleTransaction = {
    id: 'po1', invoiceNumber: 'INV-PO', createdAt: iso(0), stockSource: 'basecamp', cashierName: 'Kasir',
    lines: [{ catalogItemId: 'c-botol', sku: 'B', name: 'Kopsuren Botol', shortSpokenName: 'Botol', unitId: 'u1', kind: 'barang_jadi', unitLabel: 'botol', unitPrice: 25000, effectiveUnitHpp: 0, hppKnown: false, quantity: 4, subtotal: 100000, totalHpp: 0, operatorShareAmount: 0 }],
    subtotal: 100000, discountAmount: 0, totalAmount: 100000, totalHpp: 0, hasUnsetHppItems: true, totalOperatorShare: 0,
    paymentMethod: 'transfer', walletId: s.wallets[0].id, amountPaid: 100000, changeAmount: 0, remainingDebt: 0, paymentStatus: 'lunas',
    fulfillment: 'pesanan', installments: [], syncedToSheets: false,
  } as unknown as SaleTransaction;
  const delivered = applyMarkDelivered({ ...s, sales: [order] }, 'po1', 'Kasir', iso(1), makeId);
  assert.equal(delivered.catalog.find((c) => c.id === 'c-botol')?.finishedStock, 6);
  assert.equal(delivered.sales[0].totalHpp, 4 * botol.manualHpp);
  assert.deepEqual(stockMismatches(delivered), []);
});

test('batas simpan: stok tertua dihitung dari produksi yang belum terpakai', () => {
  let s = applyProduction(kedai(), { kind: 'material', id: 'cream', quantity: 1100, location: 'basecamp', shelfLifeDays: 7, by: 'Uji' }, iso(0), makeId).state;
  s = applyProduction(s, { kind: 'material', id: 'cream', quantity: 1100, location: 'basecamp', by: 'Uji' }, iso(5), makeId).state;
  // Terpakai 1.100 ml: produksi hari ke-0 habis lebih dulu.
  const out = deductStockForSale(s, [{ catalogItemId: 'c-gelas', quantity: 10 }], 'basecamp', { saleId: 's3', invoiceNumber: 'INV-3', by: 'Kasir' }, iso(6), makeId);
  s = { ...s, ...out };
  const batches = remainingBatches(s.stockMutations, { kind: 'material', id: 'cream' });
  assert.equal(batches.length, 1);
  assert.equal(batches[0].madeAt, iso(5));

  const target = { kind: 'material' as const, id: 'cream', shelfLifeDays: 7 };
  assert.equal(shelfStatus(s.stockMutations, target, T0 + 8 * DAY)?.status, 'aman');
  assert.equal(shelfStatus(s.stockMutations, target, T0 + 11 * DAY)?.status, 'hampir');
  const late = shelfStatus(s.stockMutations, target, T0 + 12 * DAY);
  assert.equal(late?.status, 'lewat');
  assert.equal(late?.expiredQty, 1100);
});

test('produksi tanpa resep atau jumlah ditolak dengan pesan jelas', () => {
  const s = kedai();
  assert.equal(applyProduction(s, { kind: 'material', id: 'cream', quantity: 0, location: 'basecamp', by: 'Uji' }, iso(0), makeId).ok, false);
  const r = applyProduction(s, { kind: 'material', id: 'uht', quantity: 100, location: 'basecamp', by: 'Uji' }, iso(0), makeId);
  assert.equal(r.ok, false);
  assert.match(r.message, /resep/);
});

test('batas simpan tidak punya angka bawaan; yang terakhir diisi diingat', () => {
  assert.equal(defaultShelfLife(), '');
  assert.equal(defaultShelfLife(5), '5');
  const s = applyProduction(kedai(), { kind: 'material', id: 'cream', quantity: 1100, location: 'basecamp', by: 'Uji' }, iso(0), makeId).state;
  assert.equal(shelfStatus(s.stockMutations, { kind: 'material', id: 'cream', shelfLifeDays: get(s, 'cream').shelfLifeDays }, T0 + 30 * DAY), null);
});

import { applyMakeProducedGood } from '../src/store/ops';
import { createDemoState } from '../src/data/demoScenarios';
import { productionTargets as targetsOf } from '../src/utils/production';

test('racikan bisa dijadikan barang yang dibuat lebih dulu, resepnya tetap', () => {
  const s = createDemoState('campuran');
  const mix = s.catalog.find((c) => c.kind === 'racikan_resep' && c.recipeId)!;
  assert.ok(mix, 'ada racikan berresep di data contoh');
  assert.ok(!targetsOf(s).some((t) => t.id === mix.id));
  const after = applyMakeProducedGood(s, mix.id);
  const item = after.catalog.find((c) => c.id === mix.id)!;
  assert.equal(item.kind, 'barang_jadi');
  assert.equal(item.recipeId, mix.recipeId);
  assert.equal(item.autoDeductBom, false);
  assert.ok(targetsOf(after).some((t) => t.id === mix.id), 'muncul di Catat Produksi');
});
