import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDemoState, DEMO_SCENARIOS } from '../src/data/demoScenarios';
import { computeSakReportFor } from '../src/utils/report';
import { applyRestockGood, splitByUnit } from '../src/utils/ledgerOps';
import { CashLedgerEntry, KmhAppState } from '../src/types/models';

/**
 * Audit pembukuan: aturan dasar yang harus selalu benar di keenam simulasi,
 * berapa pun angkanya. Bila salah satu gagal, ada pencatatan yang bocor atau ganda.
 */
const NOW = Date.now();
let seq = 0;
const makeId = (p: string) => `${p}-audit-${++seq}`;

function balances(s: KmhAppState): Record<string, number> {
  const m: Record<string, number> = {};
  s.wallets.forEach((w) => (m[w.id] = w.openingBalance));
  s.cashLedger.forEach((e) => (m[e.walletId] = (m[e.walletId] ?? 0) + (e.direction === 'in' ? e.amount : -e.amount)));
  return m;
}
const rep = (s: KmhAppState, unit = 'all') => computeSakReportFor(s, balances(s), unit);
const entry = (p: Partial<CashLedgerEntry>): CashLedgerEntry => ({
  id: makeId('led'),
  createdAt: new Date(NOW - 60_000).toISOString(),
  direction: 'out',
  activity: 'operasi',
  category: 'lainnya',
  unitId: 'all',
  walletId: 'wal-bank',
  amount: 0,
  description: 'audit',
  recordedBy: 'audit',
  ...p,
});

for (const sc of DEMO_SCENARIOS) {
  test(`audit ${sc.label}: HPP sama dengan nilai stok bahan yang terpotong`, () => {
    const s = createDemoState(sc.id, NOW);
    s.sales.filter((x) => x.fulfillment !== 'pesanan').forEach((sale) => {
      const recipeLines = sale.lines.filter((l) => {
        const c = s.catalog.find((x) => x.id === l.catalogItemId);
        return c?.autoDeductBom && c.kind !== 'barang_jadi';
      });
      if (!recipeLines.length) return;
      const hpp = recipeLines.reduce((a, l) => a + l.totalHpp, 0);
      const stockCost = s.stockMutations.filter((m) => m.referenceId === sale.id).reduce((a, m) => a + m.totalCostImpact, 0);
      // Selisih hanya karena pembulatan rupiah per bahan dan per porsi
      assert.ok(Math.abs(hpp - stockCost) <= 2 + recipeLines.length * 2, `${sale.invoiceNumber}: HPP ${hpp}, stok ${stockCost}`);
    });
  });

  test(`audit ${sc.label}: arus kas sama dengan perubahan saldo dompet`, () => {
    const s = createDemoState(sc.id, NOW);
    const r = rep(s);
    const net = r.netCashOperating - r.cashOutInvesting + r.cashInFinancing - r.cashOutFinancing;
    const opening = s.wallets.reduce((a, w) => a + w.openingBalance, 0);
    assert.equal(net, r.totalCashAndBank - opening);
  });

  test(`audit ${sc.label}: laporan per unit dijumlah sama dengan laporan gabungan`, () => {
    const s = createDemoState(sc.id, NOW);
    const all = rep(s);
    const units = s.units.map((u) => rep(s, u.id));
    assert.equal(units.reduce((a, r) => a + r.grossRevenue, 0), all.grossRevenue, 'omzet');
    assert.equal(units.reduce((a, r) => a + r.totalCogsHpp, 0), all.totalCogsHpp, 'HPP');
    assert.equal(units.reduce((a, r) => a + r.operatorShareExpense, 0), all.operatorShareExpense, 'bagi hasil');
    const shared = units[0]?.sharedOperatingExpenses ?? 0;
    assert.equal(units.reduce((a, r) => a + r.operatingExpenses, 0) + shared, all.operatingExpenses, 'beban');
  });

  test(`audit ${sc.label}: laba dan neraca bergerak bersama`, () => {
    // Beban dan pendapatan mengubah laba dan modal sama besar; prive dan setoran modal
    // mengubah modal tanpa menyentuh laba.
    const s = createDemoState(sc.id, NOW);
    const base = rep(s);
    const cases: [Partial<CashLedgerEntry>, number, number][] = [
      [{ category: 'listrik_internet_air', amount: 150_000 }, -150_000, -150_000],
      [{ direction: 'in', amount: 80_000 }, 80_000, 80_000],
      [{ category: 'prive_pemilik', activity: 'pendanaan', amount: 500_000 }, 0, -500_000],
      [{ direction: 'in', category: 'modal_dan_hibah', activity: 'pendanaan', amount: 1_000_000 }, 0, 1_000_000],
      [{ category: 'belanja_bahan_baku', amount: 200_000 }, 0, -200_000],
      // Hibah: laba dan modal naik sama besar
      [{ direction: 'in', category: 'hibah_bantuan', activity: 'pendanaan', amount: 2_000_000 }, 2_000_000, 2_000_000],
      // Pinjaman: uang dan utang naik sama besar, laba dan modal tetap
      [{ direction: 'in', category: 'pinjaman_masuk', activity: 'pendanaan', amount: 10_000_000 }, 0, 0],
      // Bunga pinjaman: beban
      [{ category: 'bunga_pinjaman', amount: 75_000 }, -75_000, -75_000],
      // Perbaikan alat: beban, walau sekali bayar
      [{ category: 'perbaikan_alat', amount: 85_000, oneOff: true }, -85_000, -85_000],
      // Bagi hasil acara: beban; pembatalannya mengembalikan laba dan modal
      [{ category: 'bagi_hasil_acara', amount: 120_000, eventName: 'Uji' }, -120_000, -120_000],
      [{ direction: 'in', category: 'bagi_hasil_acara', amount: 120_000, eventName: 'Uji' }, 120_000, 120_000],
      // Selisih kas laci: kurang jadi beban, lebih jadi pendapatan lain
      [{ category: 'selisih_kas', amount: 10_000 }, -10_000, -10_000],
      [{ direction: 'in', category: 'selisih_kas', amount: 5_000 }, 5_000, 5_000],
    ];
    for (const [p, dProfit, dEquity] of cases) {
      const t = { ...s, cashLedger: [entry(p), ...s.cashLedger] };
      const r = rep(t);
      // Penyusutan berjalan per milidetik terhadap jam HP, jadi selisih Rp1 antar hitungan wajar.
      assert.ok(Math.abs(r.netProfit - base.netProfit - dProfit) <= 1, `${p.category} laba ${r.netProfit - base.netProfit}`);
      assert.ok(Math.abs(r.netEquity - base.netEquity - dEquity) <= 1, `${p.category} modal ${r.netEquity - base.netEquity}`);
    }
  });

  test(`audit ${sc.label}: utang bagi hasil tidak minus dan piutang sesuai nota`, () => {
    const s = createDemoState(sc.id, NOW);
    const r = rep(s);
    assert.ok(r.totalOperatorSharePayable >= 0);
    // Pesanan yang belum diserahkan belum menjadi piutang
    assert.equal(r.totalReceivablesPo, s.sales.filter((x) => !x.voidedAt && x.fulfillment !== 'pesanan').reduce((a, x) => a + x.remainingDebt, 0));
    assert.equal(r.customerDeposits, s.sales.filter((x) => !x.voidedAt && x.fulfillment === 'pesanan').reduce((a, x) => a + x.amountPaid, 0));
  });
}

test('belanja barang jadi: stok, modal rata-rata, dan neraca tetap seimbang', () => {
  const s = createDemoState('produk_besar', NOW);
  const item = s.catalog.find((c) => c.id === 'cat-beras5')!;
  const before = rep(s);
  const paid = applyRestockGood(s, { itemId: item.id, quantity: 50, pricePerUnit: 70_000, paymentMode: 'lunas_kas', walletId: 'wal-bank', supplierName: 'Uji', recordedBy: 'uji' }, new Date(NOW).toISOString(), makeId);
  const after = rep(paid);
  const newItem = paid.catalog.find((c) => c.id === item.id)!;
  assert.equal(newItem.finishedStock, item.finishedStock + 50);
  const expectedAvg = Math.round((item.finishedStock * item.manualHpp + 50 * 70_000) / (item.finishedStock + 50));
  assert.equal(newItem.manualHpp, expectedAvg);
  assert.equal(after.netProfit, before.netProfit, 'belanja bukan beban');
  assert.equal(before.totalCashAndBank - after.totalCashAndBank, 3_500_000, 'uang keluar');
  // Persediaan naik dinilai modal rata-rata baru (stok lama ikut dinilai ulang), jadi modal bisa
  // bergeser sedikit karena pembulatan modal per barang saja.
  assert.ok(Math.abs(after.netEquity - before.netEquity) <= newItem.finishedStock, 'modal tidak berubah selain pembulatan');

  const tempo = applyRestockGood(s, { itemId: item.id, quantity: 10, pricePerUnit: 69_000, paymentMode: 'tempo_utang', walletId: 'wal-bank', supplierName: 'Distributor', recordedBy: 'uji' }, new Date(NOW).toISOString(), makeId);
  const rt = rep(tempo);
  assert.equal(rt.totalPayablesSupplier - before.totalPayablesSupplier, 690_000, 'utang bertambah');
  assert.equal(rt.totalCashAndBank, before.totalCashAndBank, 'uang tidak keluar');
});

test('pembagian uang per unit selalu tepat jumlahnya', () => {
  const lines = [
    { unitId: 'a', subtotal: 33_333 },
    { unitId: 'b', subtotal: 66_667 },
    { unitId: 'a', subtotal: 1 },
  ];
  for (const amount of [1, 999, 50_000, 100_001]) {
    const parts = splitByUnit(lines, amount);
    assert.equal(parts.reduce((a, [, v]) => a + v, 0), amount);
  }
});

test('pinjaman: utang naik saat diterima, turun hanya oleh pokok; bunga jadi beban', () => {
  const s0 = createDemoState('jasa', NOW);
  const base = rep(s0);
  const loan = entry({ direction: 'in', category: 'pinjaman_masuk', activity: 'pendanaan', amount: 12_000_000 });
  const pokok = entry({ category: 'cicilan_pinjaman', activity: 'pendanaan', amount: 1_000_000 });
  const bunga = entry({ category: 'bunga_pinjaman', amount: 120_000 });
  const r = rep({ ...s0, cashLedger: [bunga, pokok, loan, ...s0.cashLedger] });
  assert.equal(r.loanPayable - base.loanPayable, 11_000_000);
  assert.equal(r.interestExpense - base.interestExpense, 120_000);
  assert.equal(r.operatingExpenses, base.operatingExpenses, 'bunga tidak masuk beban operasional');
  assert.equal(base.netProfit - r.netProfit, 120_000);
  assert.equal(r.operatingProfit, base.operatingProfit, 'laba usaha tidak terpengaruh pinjaman');
  assert.equal(r.netEquity - base.netEquity, -120_000);
});

test('hibah: dipisah dari laba usaha dan pendapatan lain', () => {
  const s0 = createDemoState('produk', NOW);
  const r = rep(s0);
  assert.equal(r.grantIncome, 2_000_000, 'hibah di simulasi kedai kopi');
  assert.equal(r.netProfit, r.operatingProfit - r.interestExpense + r.grantIncome);
  const noGrant = rep({ ...s0, cashLedger: s0.cashLedger.filter((e) => e.category !== 'hibah_bantuan') });
  assert.equal(noGrant.otherIncome, r.otherIncome, 'hibah bukan pendapatan lain');
  assert.equal(noGrant.operatingProfit, r.operatingProfit, 'hibah bukan laba usaha');
});

test('simulasi toko grosir: sisa KUR tercatat sebagai utang', () => {
  const r = rep(createDemoState('produk_besar', NOW));
  assert.equal(r.loanPayable, 50_000_000 - 1_389_000);
  assert.equal(r.interestExpense, 250_000);
});

test('bagi hasil yang terlanjur dicairkan lalu notanya dibatalkan menjadi piutang ke petugas, neraca tetap seimbang', () => {
  const s = createDemoState('campuran', NOW);
  const shareSale = s.sales.find((x) => x.totalOperatorShare > 0 && !x.voidedAt)!;
  const before = rep(s);
  // Bayar semua hak bagi hasil dulu, lalu batalkan satu nota yang bagi hasilnya sudah dibayar
  const paidAll = { ...s, cashLedger: [entry({ category: 'bagi_hasil_anggota', amount: before.totalOperatorSharePayable }), ...s.cashLedger] };
  const voided = { ...paidAll, sales: paidAll.sales.map((x) => (x.id === shareSale.id ? { ...x, voidedAt: new Date(NOW).toISOString() } : x)) };
  const r = rep(voided);
  assert.equal(r.totalOperatorSharePayable, 0);
  assert.equal(r.operatorShareReceivable, shareSale.totalOperatorShare);
});
