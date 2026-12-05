import { CashLedgerEntry, FixedAsset, KmhAppState, SaleTransaction } from '../types/models';

/**
 * Biaya yang belum dibayar, dalam bentuk catatan uang keluar semu. Tidak memengaruhi saldo dompet
 * maupun arus kas; hanya dipakai saat menghitung biaya (laba rugi, laba acara, biaya bulanan).
 */
export function accruedExpenseEntries(state: Pick<KmhAppState, 'payables'>): CashLedgerEntry[] {
  return state.payables
    .filter((p) => p.expense)
    .map((p) => ({
      id: `utang-${p.id}`,
      createdAt: p.createdAt,
      direction: 'out' as const,
      activity: p.expense!.activity,
      category: p.expense!.category,
      unitId: p.unitId,
      walletId: '',
      amount: p.totalAmount,
      description: `${p.description} (utang ke ${p.creditorName})`,
      referenceId: p.id,
      recordedBy: p.recordedBy || '',
      oneOff: p.expense!.oneOff,
      eventName: p.expense!.eventName,
      attachments: p.expense!.attachments,
      coversMonths: p.expense!.coversMonths,
    }));
}

/** Catatan uang ditambah biaya yang belum dibayar: dipakai untuk menghitung biaya, bukan saldo. */
export function expenseLedger(state: Pick<KmhAppState, 'payables' | 'cashLedger'>): CashLedgerEntry[] {
  const accrued = accruedExpenseEntries(state);
  return accrued.length ? [...state.cashLedger, ...accrued] : state.cashLedger;
}

/** Nota yang dibatalkan tidak dihitung di omzet, HPP, bagi hasil, maupun piutang. */
export function isActiveSale(sale: SaleTransaction): boolean {
  return !sale.voidedAt;
}

const DAY_MS = 86_400_000;
const AVG_DAYS_PER_MONTH = 30.4375;

/**
 * Akumulasi penyusutan garis lurus (SAK EMKM) sampai tanggal tertentu.
 * Dihitung per hari supaya laporan harian/bulanan tetap konsisten:
 * penyusutan periode = akumulasi akhir periode - akumulasi awal periode.
 */
export function accumulatedDepreciation(asset: FixedAsset, atIso: string): number {
  const start = new Date(asset.purchasedAt).getTime();
  const at = new Date(atIso).getTime();
  if (!(at > start) || asset.cost <= 0) return 0;
  if (!asset.usefulLifeMonths || asset.usefulLifeMonths <= 0) return 0; // tanah, dll. tidak disusutkan
  const depreciable = Math.max(0, asset.cost - (asset.residualValue || 0));
  const lifeDays = asset.usefulLifeMonths * AVG_DAYS_PER_MONTH;
  const elapsedDays = (at - start) / DAY_MS;
  return Math.round(depreciable * Math.min(1, elapsedDays / lifeDays));
}

/** Beban penyusutan dalam satu periode laporan. */
export function depreciationInPeriod(asset: FixedAsset, fromIso: string | undefined, toIso: string): number {
  const end = accumulatedDepreciation(asset, toIso);
  const begin = fromIso ? accumulatedDepreciation(asset, fromIso) : 0;
  return Math.max(0, end - begin);
}

/** Nilai buku aset (harga beli - akumulasi penyusutan). */
export function bookValue(asset: FixedAsset, atIso: string): number {
  return Math.max(0, asset.cost - accumulatedDepreciation(asset, atIso));
}

/**
 * Bagian biaya yang menjadi beban dalam satu periode. Biaya biasa dibebankan pada tanggalnya.
 * Biaya dibayar di muka (coversMonths > 1, mis. sewa setahun) dibebankan rata per hari
 * selama masanya, dan hanya sampai `toIso` (bulan yang belum berjalan belum menjadi beban).
 */
export function expenseInPeriod(entry: CashLedgerEntry, fromIso: string | undefined, toIso: string): number {
  const at = new Date(entry.createdAt).getTime();
  const to = new Date(toIso).getTime();
  const from = fromIso ? new Date(fromIso).getTime() : -Infinity;
  const months = entry.coversMonths || 0;
  if (months <= 1) return at >= from && at <= to ? entry.amount : 0;
  const end = at + months * AVG_DAYS_PER_MONTH * DAY_MS;
  const overlap = Math.max(0, Math.min(end, to) - Math.max(at, from));
  return Math.round((entry.amount * overlap) / (end - at));
}

/** Sisa biaya dibayar di muka yang belum menjadi beban (aset "beban dibayar di muka"). */
export function prepaidRemaining(entry: CashLedgerEntry, atIso: string): number {
  if (!entry.coversMonths || entry.coversMonths <= 1) return 0;
  if (new Date(entry.createdAt).getTime() > new Date(atIso).getTime()) return entry.amount;
  return Math.max(0, entry.amount - expenseInPeriod(entry, undefined, atIso));
}
