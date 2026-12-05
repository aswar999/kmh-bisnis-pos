import { isDelivered } from '../src/utils/ledgerOps';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDemoState, DEMO_SCENARIOS } from '../src/data/demoScenarios';
import { isIntermediateMaterial } from '../src/utils/bom';
import { computeOverhead } from '../src/utils/overhead';
import { computeSakReportFor } from '../src/utils/report';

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
    .filter((m) => m.rawMaterialId === 'mat-kopi' && m.mutationType === 'pakai_kasir_resep')
    .reduce((a, m) => a - m.quantityRecipeUnit, 0);
  // Setiap Kopsuren dan Americano memakai 40 ml espresso = 13 g kopi
  // Pesanan yang belum diserahkan belum memotong stok.
  const cups = s.sales
    .filter((x) => isDelivered(x))
    .flatMap((x) => x.lines)
    .filter((l) => l.catalogItemId === 'cat-kopsuren' || l.catalogItemId === 'cat-americano')
    .reduce((a, l) => a + l.quantity, 0);
  // Pilihan Extra shot menambah 40 ml espresso lagi per gelas.
  const shots = s.sales
    .filter((x) => isDelivered(x))
    .flatMap((x) => x.lines)
    .filter((l) => l.options?.some((o) => o.name === 'Extra shot'))
    .reduce((a, l) => a + l.quantity, 0);
  assert.ok(cups > 100, 'kopi terjual setiap hari');
  assert.ok(shots > 0, 'ada extra shot di data contoh');
  assert.ok(Math.abs(kopiUsed - (cups + shots) * 13) < 1, `kopi terpakai ${kopiUsed}, seharusnya ${(cups + shots) * 13}`);
});

/** Hari-hari lampau, supaya laporan tidak terpotong tanggal hari ini. */
const DATES = ['2026-10-01T09:00:00+07:00', '2026-11-15T14:00:00+07:00', '2026-11-30T20:00:00+07:00'].map(Date.parse);
const PROFITABLE: Record<string, boolean> = {
  produk: true,
  produk_besar: true,
  jasa: false,
  jasa_besar: true,
  campuran: true,
  campuran_besar: false,
};

for (const sc of DEMO_SCENARIOS) {
  test(`simulasi ${sc.label}: 30 hari penuh, hasil ${PROFITABLE[sc.id] ? 'untung' : 'rugi'} di tanggal mana pun`, () => {
    for (const t of DATES) {
      const s = createDemoState(sc.id, t);
      const bal: Record<string, number> = {};
      s.wallets.forEach((w) => (bal[w.id] = w.openingBalance));
      s.cashLedger.forEach((l) => (bal[l.walletId] += l.direction === 'in' ? l.amount : -l.amount));
      const r = computeSakReportFor(s, bal, 'all', { from: new Date(t - 30 * 86_400_000).toISOString(), to: new Date(t).toISOString() });
      assert.equal(r.operatingProfit > 0, PROFITABLE[sc.id], `${new Date(t).toISOString()} laba usaha ${r.operatingProfit}`);
      const o = computeOverhead(s, t);
      assert.ok(o.daysOfData >= 28, `data ${o.daysOfData} hari`);
      assert.equal(o.provisional, false);
      // Sewa tempat utama tercatat sekali dalam 30 hari (sewa stand acara dan gerai lain ditandai tempatnya)
      assert.equal(s.cashLedger.filter((l) => l.category === 'sewa_dan_bazar' && !l.eventName).length, 1);
    }
  });
}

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
    const omzet = (st: typeof kecil) => st.sales.reduce((a, x) => a + x.totalAmount, 0);
    assert.ok(omzet(besar) > omzet(kecil) * 2.5, `${group}: omzet skala besar jauh lebih tinggi`);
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

import { computeEventProfit, listEvents, listPlaces, profitByPlace } from '../src/utils/eventShare';

for (const sc of DEMO_SCENARIOS) {
  test(`simulasi ${sc.label}: fitur tempat, acara, karyawan, dan perbaikan alat bisa dicoba`, () => {
    const s = createDemoState(sc.id, NOW);
    assert.ok(listPlaces(s).some((p) => p.kind === 'lokasi'), 'ada lokasi tetap');
    const events = listEvents(s);
    assert.ok(events.length >= 1, 'ada acara');
    const past = events.map((e) => computeEventProfit(s, e)).filter((p) => p.salesCount > 0);
    assert.ok(past.length >= 1, 'ada acara yang sudah berjalan dengan penjualan');
    assert.ok(past.some((p) => p.costTotal > 0), 'biaya acara ditandai');
    assert.ok(s.cashLedger.some((l) => l.category === 'perbaikan_alat' && l.oneOff), 'perbaikan alat sekali bayar');
    assert.ok(s.sales.some((x) => x.staffOperatorId), 'ada pembelian karyawan');
    assert.ok(s.businessLocation, 'provinsi tersimpan');
    assert.ok(profitByPlace(s).rows.length >= 2, 'laba per tempat punya lebih dari satu tempat');
    // Acara yang untung punya pencairan bagi hasil; yang rugi tidak
    past.forEach((p) => assert.equal(p.paidOut > 0, p.profit > 0, `acara laba ${p.profit}, dicairkan ${p.paidOut}`));
  });
}
