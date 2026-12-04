import { KmhAppState } from '../types/models';
import { isIntermediateMaterial } from './bom';
import { computeSakReportFor } from './report';

/**
 * Saldo awal untuk usaha yang sudah berjalan sebelum memakai PeKa: uang di tiap dompet,
 * stok bahan dan barang, alat, piutang pelanggan, utang pemasok, dan sisa pinjaman.
 *
 * Saldo awal bukan pendapatan dan bukan biaya. Selisih harta awal dan utang awal adalah
 * modal awal pemilik. Menyimpan ulang mengganti saldo awal sebelumnya (pembayaran yang
 * sudah tercatat atas piutang atau utang awal tetap disimpan).
 */

export interface OpeningPayload {
  date: string;
  wallets: Record<string, number>;
  /** Stok bahan: jumlah dalam satuan resep, harga beli per kemasan. */
  materials: { id: string; qty: number; packPrice: number }[];
  /** Stok barang jadi: jumlah dan modal per barang. */
  goods: { id: string; qty: number; unitCost: number }[];
  /** Alat: nilai sekarang dan sisa umur pakai (bulan). */
  assets: { id?: string; name: string; value: number; lifeMonths: number }[];
  receivables: { id?: string; name: string; amount: number; paid?: number }[];
  payables: { id?: string; name: string; amount: number; paid?: number }[];
  loan: number;
}

const clean = (v: number) => Math.max(0, Math.round(v || 0));

export interface OpeningTotals {
  cash: number;
  inventory: number;
  assets: number;
  receivables: number;
  payables: number;
  loan: number;
  equity: number;
}

/** Ringkasan harta, utang, dan modal awal dari isian. */
export function openingTotals(state: Pick<KmhAppState, 'materials' | 'catalog'>, p: OpeningPayload): OpeningTotals {
  const cash = Object.values(p.wallets).reduce((a, v) => a + clean(v), 0);
  const matValue = p.materials.reduce((a, m) => {
    const mat = state.materials.find((x) => x.id === m.id);
    if (!mat || isIntermediateMaterial(mat) || mat.conversionFactor <= 0) return a;
    return a + Math.round((Math.max(0, m.qty) * clean(m.packPrice)) / mat.conversionFactor);
  }, 0);
  const goodsValue = p.goods.reduce((a, g) => a + Math.round(Math.max(0, g.qty) * clean(g.unitCost)), 0);
  const assets = p.assets.reduce((a, x) => a + clean(x.value), 0);
  const receivables = p.receivables.reduce((a, r) => a + clean(r.amount) - clean(r.paid || 0), 0);
  const payables = p.payables.reduce((a, r) => a + clean(r.amount) - clean(r.paid || 0), 0);
  const loan = clean(p.loan);
  const inventory = matValue + goodsValue;
  return { cash, inventory, assets, receivables, payables, loan, equity: cash + inventory + assets + receivables - payables - loan };
}

export function applyOpeningBalances(prev: KmhAppState, p: OpeningPayload, nowIso: string, makeId: (prefix: string) => string): KmhAppState {
  const date = p.date || nowIso;
  const totals = openingTotals(prev, p);

  const wallets = prev.wallets.map((w) => (p.wallets[w.id] === undefined ? w : { ...w, openingBalance: clean(p.wallets[w.id]) }));

  const materials = prev.materials.map((m) => {
    const row = p.materials.find((x) => x.id === m.id);
    if (!row || isIntermediateMaterial(m)) return m;
    const qty = Math.max(0, row.qty);
    const packPrice = clean(row.packPrice);
    const booth = Math.min(m.stockBooth, qty);
    return {
      ...m,
      stockBooth: booth,
      stockBasecamp: qty - booth,
      lastPurchasePackPrice: packPrice || m.lastPurchasePackPrice,
      costPerRecipeUnit: packPrice && m.conversionFactor > 0 ? Math.round((packPrice / m.conversionFactor) * 10000) / 10000 : m.costPerRecipeUnit,
    };
  });

  const catalog = prev.catalog.map((c) => {
    const row = p.goods.find((x) => x.id === c.id);
    if (!row || c.kind !== 'barang_jadi') return c;
    const unitCost = clean(row.unitCost);
    return { ...c, finishedStock: clean(row.qty), ...(unitCost ? { hppMode: 'manual' as const, manualHpp: unitCost } : {}) };
  });

  const fixedAssets = [
    ...(prev.fixedAssets || []).filter((a) => !a.opening),
    ...p.assets
      .filter((a) => a.name.trim() && clean(a.value) > 0)
      .map((a) => ({
        id: a.id || makeId('ast'),
        name: a.name.trim(),
        unitId: 'all',
        purchasedAt: date,
        cost: clean(a.value),
        usefulLifeMonths: clean(a.lifeMonths),
        opening: true,
      })),
  ];

  const payables = [
    ...prev.payables.filter((x) => !x.opening),
    ...p.payables
      .filter((x) => x.name.trim() && clean(x.amount) > 0)
      .map((x) => {
        const paid = Math.min(clean(x.paid || 0), clean(x.amount));
        return {
          id: x.id || makeId('pay'),
          createdAt: date,
          creditorName: x.name.trim(),
          unitId: 'all',
          description: 'Utang yang sudah ada saat mulai memakai PeKa',
          totalAmount: clean(x.amount),
          paidAmount: paid,
          status: paid >= clean(x.amount) ? ('lunas' as const) : ('belum_lunas' as const),
          opening: true,
        };
      }),
  ];

  const openingReceivables = p.receivables
    .filter((x) => x.name.trim() && clean(x.amount) > 0)
    .map((x) => {
      const paid = Math.min(clean(x.paid || 0), clean(x.amount));
      return {
        id: x.id || makeId('rcv'),
        createdAt: date,
        customerName: x.name.trim(),
        description: 'Piutang yang sudah ada saat mulai memakai PeKa',
        totalAmount: clean(x.amount),
        paidAmount: paid,
        status: paid >= clean(x.amount) ? ('lunas' as const) : ('belum_lunas' as const),
      };
    });

  return {
    ...prev,
    wallets,
    materials,
    catalog,
    fixedAssets,
    payables,
    openingReceivables,
    openingBalances: { date, loan: totals.loan, equity: totals.equity, savedAt: nowIso },
  };
}

export interface EquityCheck {
  openingEquity: number;
  profit: number;
  ownerIn: number;
  ownerOut: number;
  expected: number;
  actual: number;
  difference: number;
}

/**
 * Rumus modal: modal akhir = modal awal + laba sejak mulai + setoran pemilik - pengambilan pemilik.
 * Hanya bisa diperiksa bila saldo awal sudah diisi.
 */
export function checkEquity(state: KmhAppState, walletBalances: Record<string, number>, nowIso?: string): EquityCheck | null {
  const ob = state.openingBalances;
  if (!ob) return null;
  const r = computeSakReportFor(state, walletBalances, 'all', { from: ob.date }, nowIso);
  const inRange = (iso: string) => iso >= ob.date;
  const ownerIn = state.cashLedger
    .filter((c) => c.direction === 'in' && c.category === 'modal_dan_hibah' && inRange(c.createdAt))
    .reduce((a, c) => a + c.amount, 0);
  const ownerOut = state.cashLedger
    .filter((c) => c.direction === 'out' && c.category === 'prive_pemilik' && inRange(c.createdAt))
    .reduce((a, c) => a + c.amount, 0);
  const expected = ob.equity + r.netProfit + ownerIn - ownerOut;
  return {
    openingEquity: ob.equity,
    profit: r.netProfit,
    ownerIn,
    ownerOut,
    expected,
    actual: r.netEquity,
    difference: r.netEquity - expected,
  };
}
