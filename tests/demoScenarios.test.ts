import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDemoState, DEMO_SCENARIOS } from '../src/data/demoScenarios';
import { isIntermediateMaterial } from '../src/utils/bom';

const NOW = Date.parse('2026-12-02T12:00:00+07:00');

for (const sc of DEMO_SCENARIOS) {
  test(`simulasi ${sc.label}: data lengkap dan saling cocok`, () => {
    const s = createDemoState(sc.id, NOW);

    assert.ok(s.businessName.includes('(Contoh)'));
    assert.ok(s.catalog.length >= 5, 'ada menu');
    assert.ok(s.sales.length >= 5, 'ada transaksi');
    assert.equal(s.shifts.filter((x) => x.status === 'open').length, 1, 'satu shift terbuka');

    // Setiap menu racikan/jasa yang memakai resep menunjuk resep yang ada
    s.catalog.forEach((c) => {
      if (c.recipeId) assert.ok(s.recipes.some((r) => r.id === c.recipeId), `resep ${c.recipeId}`);
    });

    // Nomor nota unik
    assert.equal(new Set(s.sales.map((x) => x.invoiceNumber)).size, s.sales.length);

    s.sales.forEach((sale) => {
      const cashIn = s.cashLedger
        .filter((l) => l.referenceId === sale.id && l.direction === 'in')
        .reduce((a, l) => a + l.amount, 0);
      if (sale.paymentMethod === 'piutang_po') {
        assert.equal(cashIn + sale.remainingDebt, sale.totalAmount, `piutang ${sale.invoiceNumber}`);
      } else {
        assert.equal(cashIn, sale.totalAmount, `kas masuk ${sale.invoiceNumber}`);
      }
      // Kas tercatat per unit, tidak ada entri "semua unit" untuk penjualan
      assert.ok(s.cashLedger.filter((l) => l.referenceId === sale.id).every((l) => l.unitId !== 'all'));
      const share = sale.lines.reduce((a, l) => a + l.operatorShareAmount, 0);
      assert.equal(share, sale.totalOperatorShare);
    });

    // Stok tidak negatif, bahan olahan tidak punya stok
    s.materials.forEach((m) => {
      assert.ok(m.stockBasecamp >= 0 && m.stockBooth >= 0, `stok ${m.name}`);
      if (isIntermediateMaterial(m)) assert.equal(m.stockBasecamp + m.stockBooth, 0);
    });
    s.catalog.forEach((c) => assert.ok(c.finishedStock >= 0));

    // Saldo dompet tidak minus
    const bal: Record<string, number> = {};
    s.wallets.forEach((w) => (bal[w.id] = w.openingBalance));
    s.cashLedger.forEach((l) => (bal[l.walletId] += l.direction === 'in' ? l.amount : -l.amount));
    Object.entries(bal).forEach(([w, v]) => assert.ok(v >= 0, `saldo ${w} = ${v}`));

    // Pemakaian bahan tercatat dengan nomor nota, tanpa bahan olahan
    const used = s.stockMutations.filter((m) => m.mutationType === 'pakai_kasir_resep');
    assert.ok(used.every((m) => s.sales.some((x) => x.id === m.referenceId)));
    assert.ok(used.every((m) => !isIntermediateMaterial(s.materials.find((x) => x.id === m.rawMaterialId))));
  });
}

test('simulasi produk memotong bahan dasar Kopsuren lewat espresso', () => {
  const s = createDemoState('produk', NOW);
  const kopiUsed = s.stockMutations
    .filter((m) => m.rawMaterialId === 'mat-kopi')
    .reduce((a, m) => a - m.quantityRecipeUnit, 0);
  // 10 Kopsuren + 4 Americano terjual, masing-masing 40 ml espresso = 13 g kopi
  assert.equal(Math.round(kopiUsed), 14 * 13);
});

test('simulasi jasa punya pelanggan yang bayar saat ambil', () => {
  const s = createDemoState('jasa', NOW);
  assert.ok(s.sales.some((x) => x.remainingDebt > 0));
});

test('simulasi campuran punya dua unit dan bagi hasil terapis', () => {
  const s = createDemoState('campuran', NOW);
  assert.equal(s.units.length, 2);
  assert.ok(s.sales.some((x) => x.totalOperatorShare > 0));
  assert.ok(s.sales.some((x) => new Set(x.lines.map((l) => l.unitId)).size === 2), 'nota gabungan dua unit');
});

test('setiap jenis usaha punya skala kecil dan skala besar', () => {
  for (const group of ['Usaha Produk', 'Usaha Jasa', 'Produk dan Jasa']) {
    const inGroup = DEMO_SCENARIOS.filter((s) => s.group === group);
    assert.equal(inGroup.length, 2, group);
    const [kecil, besar] = inGroup.map((s) => createDemoState(s.id, NOW));
    assert.ok(besar.sales.length >= 100, `${group}: skala besar punya ratusan nota (${besar.sales.length})`);
    assert.ok(besar.sales.length > kecil.sales.length * 5, `${group}: besar jauh lebih ramai`);
    assert.ok(besar.catalog.length > kecil.catalog.length, `${group}: menu skala besar lebih banyak`);
  }
});

test('simulasi besar menyertakan piutang dan utang pemasok', () => {
  for (const id of ['produk_besar', 'jasa_besar', 'campuran_besar'] as const) {
    const s = createDemoState(id, NOW);
    assert.ok(s.sales.some((x) => x.remainingDebt > 0), `${id} punya piutang`);
    assert.ok(s.payables.length > 0, `${id} punya utang`);
  }
});
