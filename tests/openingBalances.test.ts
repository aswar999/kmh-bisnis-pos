import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCleanProductionState } from '../src/data/seedData';
import { applyOpeningBalances, checkEquity, openingTotals, OpeningPayload } from '../src/utils/openingBalances';
import { computeSakReportFor } from '../src/utils/report';
import { CashLedgerEntry, KmhAppState } from '../src/types/models';

let n = 0;
const makeId = (p: string) => `${p}-t${++n}`;
const START = '2026-11-01T05:00:00.000Z';
const balances = (s: KmhAppState) => {
  const b: Record<string, number> = {};
  s.wallets.forEach((w) => (b[w.id] = w.openingBalance));
  s.cashLedger.forEach((l) => (b[l.walletId] += l.direction === 'in' ? l.amount : -l.amount));
  return b;
};

function baseState(): KmhAppState {
  const s = createCleanProductionState('Warung Uji');
  s.materials = [
    {
      id: 'm1', code: 'B1', name: 'Tepung', unitId: s.units[0].id, category: 'bahan_utama', purchaseUnit: 'kg (1.000 gram)', recipeUnit: 'gram',
      conversionFactor: 1000, lastPurchasePackPrice: 0, costPerRecipeUnit: 0, stockBasecamp: 0, stockBooth: 0, minStockAlert: 0,
    },
  ];
  s.catalog = [
    {
      id: 'g1', sku: 'G1', name: 'Air Mineral', shortSpokenName: 'Air', unitId: s.units[0].id, kind: 'barang_jadi', sellingPrice: 4000, hppMode: 'unset',
      manualHpp: 0, autoDeductBom: false, finishedStock: 0, minFinishedStock: 0, unitLabel: 'botol', operatorSharePercent: 0, active: true,
    },
  ];
  return s;
}

const payload = (s: KmhAppState): OpeningPayload => ({
  date: START,
  wallets: { [s.wallets[0].id]: 500_000, [s.wallets[2].id]: 3_000_000 },
  materials: [{ id: 'm1', qty: 5000, packPrice: 12_000 }],
  goods: [{ id: 'g1', qty: 48, unitCost: 2_500 }],
  assets: [{ name: 'Gerobak', value: 2_400_000, lifeMonths: 24 }],
  receivables: [{ name: 'Warung Bu Sri', amount: 150_000 }],
  payables: [{ name: 'Agen Air', amount: 200_000 }],
  loan: 1_000_000,
});

test('saldo awal: harta, utang, dan modal awal dihitung dari isian', () => {
  const s = baseState();
  const t = openingTotals(s, payload(s));
  assert.equal(t.cash, 3_500_000);
  assert.equal(t.inventory, 60_000 + 120_000);
  assert.equal(t.assets, 2_400_000);
  assert.equal(t.receivables, 150_000);
  assert.equal(t.payables, 200_000);
  assert.equal(t.loan, 1_000_000);
  assert.equal(t.equity, 3_500_000 + 180_000 + 2_400_000 + 150_000 - 200_000 - 1_000_000);
});

test('saldo awal masuk ke neraca, bukan ke laba', () => {
  const s0 = baseState();
  const s = applyOpeningBalances(s0, payload(s0), START, makeId);
  const r = computeSakReportFor(s, balances(s), 'all', { to: START });
  assert.equal(r.netProfit, 0, 'saldo awal tidak mengubah laba');
  assert.equal(r.totalCashAndBank, 3_500_000);
  assert.equal(r.totalReceivablesPo, 150_000);
  assert.equal(r.totalPayablesSupplier, 200_000);
  assert.equal(r.loanPayable, 1_000_000);
  assert.equal(r.totalInventoryValue, 180_000);
  // Neraca dihitung per hari ini: penyusutan alat sejak tanggal mulai mengurangi modal sama besar dengan bebannya.
  const now = computeSakReportFor(s, balances(s), 'all');
  assert.ok(Math.abs(now.netEquity - (s.openingBalances!.equity + now.netProfit)) <= 1);
});

test('rumus modal cocok setelah transaksi: pelunasan piutang, bayar utang, biaya, setoran, dan prive', () => {
  const s0 = baseState();
  let s = applyOpeningBalances(s0, payload(s0), START, makeId);
  const bank = s.wallets[2].id;
  const e = (p: Partial<CashLedgerEntry>): CashLedgerEntry => ({
    id: makeId('led'), createdAt: '2026-11-10T05:00:00.000Z', direction: 'out', activity: 'operasi', category: 'listrik_internet_air',
    unitId: 'all', walletId: bank, amount: 0, description: 'uji', recordedBy: 'uji', ...p,
  });
  const rcv = s.openingReceivables![0];
  s = {
    ...s,
    openingReceivables: [{ ...rcv, paidAmount: 150_000, status: 'lunas' }],
    payables: s.payables.map((p) => ({ ...p, paidAmount: p.totalAmount, status: 'lunas' as const })),
    cashLedger: [
      e({ direction: 'in', category: 'pelunasan_piutang', amount: 150_000 }),
      e({ category: 'pembayaran_utang_supplier', amount: 200_000 }),
      e({ category: 'listrik_internet_air', amount: 120_000 }),
      e({ direction: 'in', category: 'modal_dan_hibah', activity: 'pendanaan', amount: 1_000_000 }),
      e({ category: 'prive_pemilik', activity: 'pendanaan', amount: 300_000 }),
      ...s.cashLedger,
    ],
  };
  const c = checkEquity(s, balances(s))!;
  assert.ok(c, 'bisa dicek');
  assert.ok(Math.abs(c.difference) <= 1, `selisih ${c.difference}`);
  assert.equal(c.ownerIn, 1_000_000);
  assert.equal(c.ownerOut, 300_000);
});

test('menyimpan ulang mengganti saldo awal lama, tidak menggandakan', () => {
  const s0 = baseState();
  const once = applyOpeningBalances(s0, payload(s0), START, makeId);
  const p2 = { ...payload(s0), assets: [{ id: once.fixedAssets![0].id, name: 'Gerobak', value: 2_000_000, lifeMonths: 24 }] };
  const twice = applyOpeningBalances(once, p2, START, makeId);
  assert.equal(twice.fixedAssets!.filter((a) => a.opening).length, 1);
  assert.equal(twice.fixedAssets![0].cost, 2_000_000);
  assert.equal(twice.payables.filter((p) => p.opening).length, 1);
});
