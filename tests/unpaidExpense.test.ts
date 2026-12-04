import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDemoState } from '../src/data/demoScenarios';
import { KmhAppState, PayableRecord } from '../src/types/models';
import { accruedExpenseEntries } from '../src/utils/accounting';
import { computeEventProfit } from '../src/utils/eventShare';
import { computeSakReportFor } from '../src/utils/report';

const NOW = Date.now();

function withCable(s: KmhAppState, eventName: string): KmhAppState {
  const cable: PayableRecord = {
    id: 'pay-kabel',
    createdAt: new Date(NOW - 86_400_000).toISOString(),
    creditorName: 'Toko Listrik',
    unitId: 'all',
    description: 'Kabel sealer',
    totalAmount: 45_000,
    paidAmount: 0,
    status: 'belum_lunas',
    expense: { activity: 'operasi', category: 'perbaikan_alat', eventName },
  };
  return { ...s, payables: [cable, ...s.payables] };
}

test('biaya belum dibayar masuk biaya dan utang, tanpa mengubah saldo dompet', () => {
  const s = createDemoState('produk', NOW);
  const ev = s.events?.find((e) => e.kind !== 'lokasi')?.name || 'Bazar Uji';
  const after = withCable(s, ev);
  const balances = {};
  const before = computeSakReportFor(s, balances, 'all');
  const r = computeSakReportFor(after, balances, 'all');
  assert.equal(r.operatingExpenses - before.operatingExpenses, 45_000);
  assert.equal(r.totalPayablesSupplier - before.totalPayablesSupplier, 45_000);
  assert.equal(r.netProfit - before.netProfit, -45_000);
  assert.equal(accruedExpenseEntries(after).length, 1);
  assert.equal(accruedExpenseEntries(after)[0].walletId, '', 'bukan uang keluar dari dompet');
});

test('biaya belum dibayar untuk acara mengurangi laba acara itu', () => {
  const s = createDemoState('produk', NOW);
  const ev = s.events?.find((e) => e.kind !== 'lokasi')?.name || 'Bazar Uji';
  const before = computeEventProfit(s, ev);
  const after = computeEventProfit(withCable(s, ev), ev);
  assert.equal(after.costTotal - before.costTotal, 45_000);
});

test('pelunasan utang biaya tidak dihitung sebagai biaya kedua kali', () => {
  const s = withCable(createDemoState('produk', NOW), 'Toko');
  const paid: KmhAppState = {
    ...s,
    payables: s.payables.map((p) => (p.id === 'pay-kabel' ? { ...p, paidAmount: 45_000, status: 'lunas' } : p)),
    cashLedger: [
      {
        id: 'led-bayar-kabel',
        createdAt: new Date(NOW).toISOString(),
        direction: 'out',
        activity: 'operasi',
        category: 'pembayaran_utang_supplier',
        unitId: 'all',
        walletId: 'wal-tunai',
        amount: 45_000,
        description: 'Pembayaran utang: Toko Listrik',
        referenceId: 'pay-kabel',
        recordedBy: 'Uji',
      },
      ...s.cashLedger,
    ],
  };
  const a = computeSakReportFor(s, {}, 'all');
  const b = computeSakReportFor(paid, {}, 'all');
  assert.equal(b.operatingExpenses, a.operatingExpenses);
  assert.equal(a.totalPayablesSupplier - b.totalPayablesSupplier, 45_000);
});
