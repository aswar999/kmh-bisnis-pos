import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_EVENT_SETTINGS, EventProfit, recommendShares } from '../src/utils/eventShare';

const profit = (p: number, paidOut = 0): EventProfit => ({
  salesCount: 10,
  netRevenue: 1_000_000,
  goodsCost: 0,
  operatorShare: 0,
  staffAllowance: 0,
  costs: [],
  costTotal: 0,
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
