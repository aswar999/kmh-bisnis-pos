import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildEventSummaryText,
  computeEventProfit,
  DEFAULT_EVENT_SETTINGS,
  EventProfit,
  dailySales,
  eventRunningToday,
  listEvents,
  listPlaces,
  parseDayInput,
  profitByPlace,
  listPayouts,
  recommendShares,
} from '../src/utils/eventShare';
import { computeSakReportFor } from '../src/utils/report';
import { createDemoState } from '../src/data/demoScenarios';
import { CashLedgerEntry } from '../src/types/models';

const profit = (p: number, paidOut = 0): EventProfit => ({
  salesCount: 10,
  netRevenue: 1_000_000,
  goodsCost: 0,
  operatorShare: 0,
  staffAllowance: 0,
  costs: [],
  costTotal: 0,
  wasteCost: 0,
  profit: p,
  paidOut,
});

test('rugi: tidak ada yang dibagi dan dijelaskan', () => {
  const r = recommendShares(profit(-50_000), [{ name: 'Arif', hours: 8, roleId: 'jaga', itemsMade: 0 }], 'jam', DEFAULT_EVENT_SETTINGS);
  assert.equal(r.rows.length, 0);
  assert.ok(r.message?.includes('rugi'));
});

test('jam kali bobot peran: yang masak lebih besar, sisa pembulatan masuk kas', () => {
  const r = recommendShares(
    profit(500_000),
    [
      { name: 'Arif', hours: 8, roleId: 'masak', itemsMade: 0 },
      { name: 'Wati', hours: 8, roleId: 'jaga', itemsMade: 0 },
    ],
    'jam',
    DEFAULT_EVENT_SETTINGS
  );
  // Kas 30% = 150.000, tim 350.000; poin 12 dan 8 -> 210.000 dan 140.000
  assert.equal(r.pool, 350_000);
  assert.deepEqual(
    r.rows.map((x) => x.amount),
    [210_000, 140_000]
  );
  assert.equal(r.kasAmount, 150_000);
  assert.ok(r.rows[0].reason.includes('bagian terbesar'));
});

test('gabungan: separuh jam dan peran, separuh barang', () => {
  const r = recommendShares(
    profit(100_000),
    [
      { name: 'A', hours: 4, roleId: 'jaga', itemsMade: 100 },
      { name: 'B', hours: 4, roleId: 'jaga', itemsMade: 0 },
    ],
    'gabungan',
    { ...DEFAULT_EVENT_SETTINGS, kasPercent: 0 }
  );
  assert.deepEqual(
    r.rows.map((x) => x.amount),
    [75_000, 25_000]
  );
});

test('yang sudah dicairkan dikurangi dari laba yang bisa dibagi', () => {
  const r = recommendShares(profit(100_000, 100_000), [{ name: 'A', hours: 1, roleId: 'jaga', itemsMade: 0 }], 'jam', DEFAULT_EVENT_SETTINGS);
  assert.equal(r.rows.length, 0);
  assert.ok(r.message?.includes('sudah dicairkan'));
});

test('pembatalan pencairan mengembalikan laba yang bisa dibagi dan beban laporan', () => {
  const s = createDemoState('produk', Date.parse('2026-12-02T12:00:00+07:00'));
  const ev = s.shifts[0]?.eventName || 'Toko';
  const pay: CashLedgerEntry = {
    id: 'p1', createdAt: '2026-12-02T05:00:00.000Z', direction: 'out', activity: 'operasi', category: 'bagi_hasil_acara',
    unitId: 'all', walletId: 'wal-tunai', amount: 50_000, description: `Bagi hasil acara ${ev} untuk Arif`, recordedBy: 'x', eventName: ev,
  };
  const refund: CashLedgerEntry = { ...pay, id: 'p2', direction: 'in', referenceId: 'p1', description: 'Batal' };
  const base = computeSakReportFor(s, {}, 'all');
  const paid = { ...s, cashLedger: [pay, ...s.cashLedger] };
  const undone = { ...s, cashLedger: [refund, pay, ...s.cashLedger] };
  assert.equal(computeEventProfit(paid, ev).paidOut, 50_000);
  assert.equal(computeEventProfit(undone, ev).paidOut, 0);
  assert.equal(computeSakReportFor(paid, {}, 'all').operatingExpenses - base.operatingExpenses, 50_000);
  assert.equal(computeSakReportFor(undone, {}, 'all').operatingExpenses, base.operatingExpenses);
  assert.equal(computeSakReportFor(undone, {}, 'all').otherIncome, base.otherIncome);
  const hist = listPayouts(undone, ev);
  assert.equal(hist.length, 1);
  assert.equal(hist[0].name, 'Arif');
  assert.equal(hist[0].cancelled, true);
});

test('ringkasan untuk tim berisi laba, porsi kas, dan bagian tiap orang', () => {
  const p = profit(500_000);
  const r = recommendShares(p, [{ name: 'Arif', hours: 8, roleId: 'masak', itemsMade: 0 }], 'jam', DEFAULT_EVENT_SETTINGS);
  const text = buildEventSummaryText('Bazar', p, r, 30, r.rows.map((x) => ({ name: x.name, amount: x.amount })));
  assert.ok(text.includes('Laba acara: Rp'));
  assert.ok(text.includes('1. Arif: Rp'));
  assert.ok(text.includes('kas usaha 30 persen'));
  assert.ok(text.split('\n').length > 5);
});

test('acara yang dibuat sebelum hari H muncul di daftar, dan sisa barang rusak mengurangi laba acara', () => {
  const s = createDemoState('produk', Date.parse('2026-12-02T12:00:00+07:00'));
  const withEvent = {
    ...s,
    events: [{ id: 'e1', name: 'Bazar Ramadan', createdAt: '2026-12-03T00:00:00.000Z' }],
    stockMutations: [
      {
        id: 'w1', createdAt: '2026-12-03T10:00:00.000Z', rawMaterialId: 'x', rawMaterialName: 'Kue', catalogItemId: 'x',
        mutationType: 'stok_opname_waste' as const, quantityRecipeUnit: -5, recipeUnit: 'pcs', totalCostImpact: 25_000,
        location: 'booth' as const, note: 'Basi', recordedBy: 'k', eventName: 'Bazar Ramadan',
      },
      ...s.stockMutations,
    ],
  };
  assert.equal(listEvents(withEvent)[0], 'Bazar Ramadan');
  const p = computeEventProfit(withEvent, 'Bazar Ramadan');
  assert.equal(p.wasteCost, 25_000);
  assert.equal(p.profit, -25_000);
  const base = computeSakReportFor(s, {}, 'all');
  assert.equal(computeSakReportFor(withEvent, {}, 'all').wasteMaterialCost - base.wasteMaterialCost, 25_000);
});

test('lokasi tetap tidak masuk daftar acara; Toko dianggap lokasi', () => {
  const s = createDemoState('produk', Date.parse('2026-12-02T12:00:00+07:00'));
  const st = {
    ...s,
    events: [
      ...(s.events || []),
      { id: 'a', name: 'Outlet Rungkut', kind: 'lokasi' as const, createdAt: '2026-12-01T00:00:00.000Z' },
      { id: 'b', name: 'Bazar Desember', kind: 'acara' as const, createdAt: '2026-12-02T00:00:00.000Z' },
    ],
  };
  const events = listEvents(st);
  assert.ok(events.includes('Bazar Desember'));
  assert.ok(!events.includes('Outlet Rungkut'));
  assert.ok(!events.includes('Toko'));
  assert.equal(listPlaces(st).find((p) => p.name === 'Kedai Jalan Melati')?.kind, 'lokasi');
  assert.equal(listPlaces({ ...st, events: [], shifts: [{ ...st.shifts[0], eventName: 'Toko' }] })[0].kind, 'lokasi');
});

test('acara beruntun: disarankan selama rentang tanggal', () => {
  const start = parseDayInput('20-12-2026');
  assert.ok(start);
  assert.equal(parseDayInput('31-02-2026'), undefined);
  const st = {
    ...createDemoState('produk', Date.parse('2026-12-02T12:00:00+07:00')),
    events: [{ id: 'b', name: 'Bazar Seminggu', kind: 'acara' as const, date: start, endDate: new Date(new Date(start as string).getTime() + 6 * 86400000).toISOString(), createdAt: start as string }],
  };
  assert.equal(eventRunningToday(st, new Date(2026, 11, 23, 9)), 'Bazar Seminggu');
  assert.equal(eventRunningToday(st, new Date(2026, 11, 26, 20)), 'Bazar Seminggu');
  assert.equal(eventRunningToday(st, new Date(2026, 11, 27, 9)), undefined);
  assert.equal(eventRunningToday(st, new Date(2026, 11, 19, 9)), undefined);
});

test('penjualan per hari dan laba per tempat dalam periode', () => {
  const s = createDemoState('produk', Date.parse('2026-12-02T12:00:00+07:00'));
  const name = s.sales[0].eventName;
  const days = dailySales(s, name);
  assert.ok(days.length > 1);
  assert.equal(days.reduce((a, d) => a + d.count, 0), s.sales.filter((x) => x.eventName === name && !x.voidedAt && x.fulfillment !== 'pesanan').length);
  const all = profitByPlace(s);
  const recent = profitByPlace(s, { from: new Date(Date.parse('2026-12-02T12:00:00+07:00') - 7 * 86400000).toISOString() });
  const a = all.rows.find((r) => r.name === name);
  const b = recent.rows.find((r) => r.name === name);
  assert.ok(a && b && b.salesCount < a.salesCount);
});
