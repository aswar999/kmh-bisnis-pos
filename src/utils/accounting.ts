import { FixedAsset, SaleTransaction } from '../types/models';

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
