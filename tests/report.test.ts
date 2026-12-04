import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDemoState } from '../src/data/demoScenarios';
import { computeSakReportFor, ReportPeriod } from '../src/utils/report';
import { CashLedgerEntry, KmhAppState } from '../src/types/models';

const NOW = Date.now();

function balances(s: KmhAppState): Record<string, number> {
  const map: Record<string, number> = {};
  s.wallets.forEach((w) => (map[w.id] = w.openingBalance));
  s.cashLedger.forEach((e) => (map[e.walletId] = (map[e.walletId] ?? 0) + (e.direction === 'in' ? e.amount : -e.amount)));
  return map;
}
const report = (s: KmhAppState, period?: ReportPeriod) => computeSakReportFor(s, balances(s), 'all', period);

function entry(p: Partial<CashLedgerEntry>): CashLedgerEntry {
  return {
    id: `t-${Math.random()}`,
    createdAt: new Date(NOW - 60_000).toISOString(),
    direction: 'out',
    activity: 'operasi',
    category: 'lainnya',
    unitId: 'all',
    walletId: 'wal-tunai',
    amount: 0,
    description: 'uji',
    recordedBy: 'uji',
    ...p,
  };
}

test('nota batal tidak mengurangi laba dua kali', () => {
  const s = createDemoState('produk', NOW);
  const before = report(s);
  const sale = s.sales.find((x) => x.paymentMethod === 'tunai')!;
  // Tiru voidSale: tandai batal dan balik uang masuknya
  sale.voidedAt = new Date(NOW).toISOString();
  s.cashLedger
    .filter((c) => c.referenceId === sale.id && c.direction === 'in')
    .forEach((c) => s.cashLedger.unshift({ ...c, id: `${c.id}-rev`, direction: 'out' }));
  const after = report(s);
  assert.equal(after.operatingExpenses, before.operatingExpenses, 'pengembalian uang bukan beban');
  const expectedDrop = sale.totalAmount - sale.totalHpp - sale.totalOperatorShare;
  assert.equal(before.netProfit - after.netProfit, expectedDrop);
});

test('pemasukan di luar kasir masuk laba sebagai pendapatan lain', () => {
  const s = createDemoState('produk', NOW);
  const before = report(s);
  s.cashLedger.unshift(entry({ direction: 'in', amount: 100_000, description: 'Bunga bank' }));
  const after = report(s);
  assert.equal(after.otherIncome - before.otherIncome, 100_000);
  assert.equal(after.netProfit - before.netProfit, 100_000);
});

test('prive mengurangi modal, bukan laba', () => {
  const s = createDemoState('produk', NOW);
  const before = report(s);
  s.cashLedger.unshift(entry({ category: 'prive_pemilik', activity: 'pendanaan', amount: 500_000 }));
  const after = report(s);
  assert.equal(after.netProfit, before.netProfit, 'laba tidak berubah');
  assert.equal(after.cashOutFinancing - before.cashOutFinancing, 500_000);
  assert.equal(before.netEquity - after.netEquity, 500_000, 'modal berkurang');
});

test('kekurangan kas laci menjadi beban, kelebihan menjadi pendapatan lain', () => {
  const s = createDemoState('produk', NOW);
  const before = report(s);
  s.cashLedger.unshift(entry({ category: 'selisih_kas', amount: 20_000 }));
  s.cashLedger.unshift(entry({ category: 'selisih_kas', direction: 'in', amount: 5_000 }));
  const after = report(s);
  assert.equal(after.operatingExpenses - before.operatingExpenses, 20_000);
  assert.equal(after.otherIncome - before.otherIncome, 5_000);
});

test('sewa setahun: beban bulan ini sebagian, sisanya aset di neraca', () => {
  const s = createDemoState('produk', NOW);
  const before = report(s);
  s.cashLedger.unshift(
    entry({ category: 'sewa_dan_bazar', walletId: 'wal-bank', amount: 12_000_000, coversMonths: 12, createdAt: new Date(NOW - 15 * 86_400_000).toISOString() })
  );
  const after = report(s);
  const added = after.operatingExpenses - before.operatingExpenses;
  assert.ok(added > 400_000 && added < 600_000, `sekitar setengah bulan sewa, dapat ${added}`);
  assert.equal(after.prepaidExpenses + added, 12_000_000, 'beban + sisa = uang yang dibayar');
  assert.equal(before.netEquity - after.netEquity, added, 'modal hanya turun sebesar bebannya');
});


import { applyMarkDelivered } from '../src/utils/ledgerOps';

test('pesanan: uang muka jadi utang, penjualan dihitung saat diserahkan', () => {
  const s = createDemoState('jasa_besar', NOW);
  const order = s.sales.find((x) => x.fulfillment === 'pesanan')!;
  assert.ok(order, 'simulasi punya pesanan');
  const before = report(s);
  assert.ok(before.customerDeposits >= order.amountPaid, 'uang muka tercatat sebagai utang');
  // Pesanan belum menjadi piutang dan belum ada pemakaian bahan
  assert.ok(!s.stockMutations.some((m) => m.referenceId === order.id));

  let n = 0;
  const after = applyMarkDelivered(s, order.id, 'Kasir', new Date(NOW).toISOString(), (p) => `${p}-t${++n}`);
  const r = report(after);
  const delivered = after.sales.find((x) => x.id === order.id)!;
  assert.equal(delivered.fulfillment, 'diserahkan');
  assert.equal(r.grossRevenue - before.grossRevenue, order.subtotal, 'penjualan diakui saat diserahkan');
  assert.equal(before.customerDeposits - r.customerDeposits, order.amountPaid, 'utang uang muka hilang');
  assert.equal(r.totalReceivablesPo - before.totalReceivablesPo, order.remainingDebt, 'sisa tagihan jadi piutang');
  assert.ok(after.stockMutations.some((m) => m.referenceId === order.id), 'stok bahan dipotong saat diserahkan');
  // Laba dan modal bergerak bersama
  assert.equal(r.netEquity - before.netEquity, r.netProfit - before.netProfit);
  // Kedua kali tidak berpengaruh
  assert.equal(applyMarkDelivered(after, order.id, 'Kasir', new Date(NOW).toISOString(), (p) => p), after);
});

import { reportLineDetails, ReportLineKey } from '../src/utils/report';
import { createDemoState as demo, DEMO_SCENARIOS as ALL_DEMOS } from '../src/data/demoScenarios';

test('rincian tiap baris Laba Rugi dijumlah sama persis dengan angka laporan', () => {
  const keys: ReportLineKey[] = [
    'grossRevenue', 'totalDiscounts', 'soldItemsHpp', 'wasteMaterialCost', 'operatorShareExpense',
    'staffAllowanceCost', 'otherIncome', 'operatingExpenses', 'depreciationExpense', 'interestExpense', 'grantIncome',
  ];
  const now = Date.parse('2026-12-02T12:00:00+07:00');
  const periods = [undefined, { from: new Date(now - 7 * 86_400_000).toISOString(), to: new Date(now).toISOString() }];
  for (const sc of ALL_DEMOS) {
    const s = demo(sc.id, now);
    for (const unit of ['all', ...s.units.map((u) => u.id)]) {
      for (const period of periods) {
        const r = computeSakReportFor(s, {}, unit, period);
        for (const k of keys) {
          const sum = reportLineDetails(s, k, unit, period).reduce((a, x) => a + x.amount, 0);
          assert.ok(Math.abs(sum - (r[k] as number)) <= 1, `${sc.id} ${unit} ${k}: rincian ${sum}, laporan ${r[k]}`);
        }
      }
    }
  }
});
