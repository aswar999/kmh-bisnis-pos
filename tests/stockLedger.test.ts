import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDemoState, DEMO_SCENARIOS } from '../src/data/demoScenarios';
import { createCleanProductionState } from '../src/data/seedData';
import { applyOpeningBalances } from '../src/utils/openingBalances';
import { applyRestockGood, deductStockForSale } from '../src/utils/ledgerOps';
import { cleanDeviceCode, makeInvoiceNo, nextInvoiceSeq } from '../src/utils/formatters';
import { computeSakReportFor } from '../src/utils/report';
import {
  applyDerivedStock,
  deriveStock,
  reconcileStockChange,
  reconcileStockFull,
  stockMismatches,
} from '../src/utils/stockLedger';
import { KmhAppState, StockMutation } from '../src/types/models';

let n = 0;
const makeId = (p: string) => `${p}-s${++n}`;
const NOW = '2026-12-01T05:00:00.000Z';
const ctx = (note = 'uji') => ({ nowIso: NOW, by: 'Penguji', note, makeId });

function baseState(): KmhAppState {
  const s = createCleanProductionState('Warung Uji');
  const unit = s.units[0].id;
  s.materials = [
    {
      id: 'm1', code: 'B1', name: 'Gula', unitId: unit, category: 'bahan_utama', purchaseUnit: 'kg (1.000 gram)', recipeUnit: 'gram',
      conversionFactor: 1000, lastPurchasePackPrice: 15_000, costPerRecipeUnit: 15, stockBasecamp: 0, stockBooth: 0, minStockAlert: 0,
    },
  ];
  s.recipes = [
    {
      id: 'r1', unitId: unit, title: 'Es Teh', category: 'umum', yieldPortions: 1, prepMinutes: 0, equipment: [],
      ingredients: [{ rawMaterialId: 'm1', rawMaterialName: 'Gula', amount: 20, recipeUnit: 'gram' }],
      overheadPerPortion: 0, steps: [], inclusiveTips: '', updatedAt: NOW,
    },
  ];
  s.catalog = [
    {
      id: 'g1', sku: 'G1', name: 'Air Mineral', shortSpokenName: 'Air', unitId: unit, kind: 'barang_jadi', sellingPrice: 4000, hppMode: 'manual',
      manualHpp: 2500, autoDeductBom: false, finishedStock: 0, minFinishedStock: 0, unitLabel: 'botol', operatorSharePercent: 0, active: true,
    },
    {
      id: 'c1', sku: 'C1', name: 'Es Teh', shortSpokenName: 'Es Teh', unitId: unit, kind: 'racikan_resep', sellingPrice: 5000, hppMode: 'recipe_auto',
      manualHpp: 0, recipeId: 'r1', autoDeductBom: true, finishedStock: 0, minFinishedStock: 0, unitLabel: 'gelas', operatorSharePercent: 0, active: true,
    },
  ] as KmhAppState['catalog'];
  return s;
}

/** Stok awal lewat jalur "isi langsung", seperti saldo awal. */
function stocked(): KmhAppState {
  const s0 = baseState();
  const s1: KmhAppState = {
    ...s0,
    materials: s0.materials.map((m) => ({ ...m, stockBasecamp: 1000, stockBooth: 50 })),
    catalog: s0.catalog.map((c) => (c.kind === 'barang_jadi' ? { ...c, finishedStock: 10 } : c)),
  };
  return reconcileStockChange(s0, s1, ctx('Saldo awal')).state;
}

test('stok dihitung dari mutasi, termasuk pindah tempat', () => {
  const muts: StockMutation[] = [
    { id: 'a', createdAt: NOW, rawMaterialId: 'm1', rawMaterialName: 'Gula', mutationType: 'restock_beli', quantityRecipeUnit: 1000, recipeUnit: 'gram', totalCostImpact: 15_000, location: 'basecamp', note: '', recordedBy: '' },
    { id: 'b', createdAt: NOW, rawMaterialId: 'm1', rawMaterialName: 'Gula', mutationType: 'kirim_ke_bazar', quantityRecipeUnit: 300, recipeUnit: 'gram', totalCostImpact: 0, location: 'transfer', note: '', recordedBy: '' },
    { id: 'c', createdAt: NOW, rawMaterialId: 'm1', rawMaterialName: 'Gula', mutationType: 'pakai_kasir_resep', quantityRecipeUnit: -40, recipeUnit: 'gram', totalCostImpact: 600, location: 'booth', note: '', recordedBy: '' },
    { id: 'd', createdAt: NOW, rawMaterialId: 'm1', rawMaterialName: 'Gula', mutationType: 'kembali_dari_bazar', quantityRecipeUnit: 60, recipeUnit: 'gram', totalCostImpact: 0, location: 'transfer', note: '', recordedBy: '' },
    { id: 'e', createdAt: NOW, rawMaterialId: 'g1', rawMaterialName: 'Air', catalogItemId: 'g1', mutationType: 'beli_barang_jadi', quantityRecipeUnit: 24, recipeUnit: 'botol', totalCostImpact: 0, location: 'basecamp', note: '', recordedBy: '' },
    { id: 'f', createdAt: NOW, rawMaterialId: 'g1', rawMaterialName: 'Air', catalogItemId: 'g1', mutationType: 'jual_barang_jadi', quantityRecipeUnit: -3, recipeUnit: 'botol', totalCostImpact: 0, location: 'booth', note: '', recordedBy: '' },
  ];
  const d = deriveStock(muts);
  assert.deepEqual(d.materials.get('m1'), { basecamp: 760, booth: 200 });
  assert.equal(d.goods.get('g1'), 21);
});

test('semua contoh usaha: stok tersimpan sama dengan hitungan dari mutasi', () => {
  for (const sc of DEMO_SCENARIOS) {
    const s = createDemoState(sc.id, Date.parse(NOW));
    assert.deepEqual(stockMismatches(s), [], sc.id);
  }
});

test('stok yang diisi langsung dicatat sebagai penyesuaian, tidak masuk laba rugi', () => {
  const s = stocked();
  assert.deepEqual(stockMismatches(s), []);
  const adj = s.stockMutations.filter((m) => m.mutationType === 'penyesuaian_stok');
  assert.equal(adj.length, 3);
  assert.ok(adj.every((m) => m.note === 'Saldo awal' && m.totalCostImpact === 0));
  const r = computeSakReportFor(s, {}, 'all');
  assert.equal(r.wasteMaterialCost, 0);
});

test('penjualan memotong toko dulu, sisanya gudang, satu catatan per tempat', () => {
  const s = stocked();
  // 4 gelas x 20 gram = 80 gram: 50 dari toko, 30 dari gudang. 2 botol air.
  const out = deductStockForSale(
    s,
    [
      { catalogItemId: 'c1', quantity: 4 },
      { catalogItemId: 'g1', quantity: 2 },
    ],
    'booth',
    { saleId: 'sale1', invoiceNumber: 'INV-1', by: 'Kasir' },
    NOW,
    makeId
  );
  const next = { ...s, ...out };
  assert.deepEqual(stockMismatches(next), []);
  const mat = next.materials[0];
  assert.equal(mat.stockBooth, 0);
  assert.equal(mat.stockBasecamp, 970);
  assert.equal(next.catalog.find((c) => c.id === 'g1')?.finishedStock, 8);
  const fresh = next.stockMutations.filter((m) => m.referenceId === 'sale1');
  assert.deepEqual(
    fresh.map((m) => [m.mutationType, m.location, m.quantityRecipeUnit]).sort(),
    [
      ['jual_barang_jadi', 'booth', -2],
      ['pakai_kasir_resep', 'basecamp', -30],
      ['pakai_kasir_resep', 'booth', -50],
    ].sort()
  );
  // Tindakan biasa tidak boleh memicu penyesuaian otomatis.
  assert.deepEqual(reconcileStockChange(s, next, ctx()).unexpected, []);
});

test('belanja barang jadi mencatat mutasi stok', () => {
  const s = stocked();
  const next = applyRestockGood(
    s,
    { itemId: 'g1', quantity: 24, pricePerUnit: 2500, paymentMode: 'lunas_kas', walletId: s.wallets[0].id, supplierName: 'Agen', recordedBy: 'Pemilik' },
    NOW,
    makeId
  );
  assert.equal(next.catalog.find((c) => c.id === 'g1')?.finishedStock, 34);
  assert.deepEqual(stockMismatches(next), []);
  assert.deepEqual(reconcileStockChange(s, next, ctx()).unexpected, []);
});

test('saldo awal lewat applyOpeningBalances tetap cocok dengan mutasi', () => {
  const s0 = baseState();
  const raw = applyOpeningBalances(
    s0,
    { date: NOW, wallets: {}, materials: [{ id: 'm1', qty: 5000, packPrice: 12_000 }], goods: [{ id: 'g1', qty: 48, unitCost: 2500 }], assets: [], receivables: [], payables: [], loan: 0 },
    NOW,
    makeId
  );
  const { state } = reconcileStockChange(s0, raw, ctx('Saldo awal'));
  assert.deepEqual(stockMismatches(state), []);
});

test('data lama tanpa mutasi disamakan sekali, lalu tidak berubah lagi', () => {
  const s0 = baseState();
  const old: KmhAppState = { ...s0, materials: s0.materials.map((m) => ({ ...m, stockBasecamp: 700, stockBooth: 0 })) };
  const once = reconcileStockFull(old, ctx('Penyesuaian awal'));
  assert.equal(once.stockMutations.length, 1);
  assert.deepEqual(stockMismatches(once), []);
  assert.equal(reconcileStockFull(once, ctx()), once);
});

test('stok tersimpan bisa diisi ulang dari mutasi, misalnya setelah sinkron', () => {
  const s = stocked();
  const broken: KmhAppState = { ...s, materials: s.materials.map((m) => ({ ...m, stockBasecamp: 1, stockBooth: 2 })) };
  const fixed = applyDerivedStock(broken);
  assert.equal(fixed.materials[0].stockBasecamp, 1000);
  assert.equal(fixed.materials[0].stockBooth, 50);
  assert.deepEqual(stockMismatches(fixed), []);
  // Tidak ada yang berubah: objek yang sama dipakai ulang.
  assert.equal(applyDerivedStock(fixed), fixed);
});

test('nomor nota per HP: kode HP berbeda tidak pernah bertabrakan', () => {
  const day = new Date(2026, 11, 4, 10);
  const existing = ['INV-20261204-001', 'INV-20261204-002', 'INV-20261204-A001', 'INV-20261203-009'];
  assert.equal(nextInvoiceSeq(existing, '20261204', ''), 3);
  assert.equal(nextInvoiceSeq(existing, '20261204', 'A'), 2);
  assert.equal(nextInvoiceSeq(existing, '20261204', 'B'), 1);
  assert.equal(nextInvoiceSeq(existing, '20261204', 'A', 5), 6);
  assert.equal(makeInvoiceNo(2, day, 'A'), 'INV-20261204-A002');
  assert.equal(makeInvoiceNo(3, day), 'INV-20261204-003');
  assert.equal(cleanDeviceCode(' b '), 'B');
  assert.equal(cleanDeviceCode('A1'), '');
});
