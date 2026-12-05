import { CatalogMenuItem, DiscountKind, DiscountShareBasis, ItemDiscount, Promo, SaleTransaction } from '../types/models';
import { formatAngka, formatRp } from './formatters';

/**
 * Diskon dan promo.
 *
 * Diskon adalah pengurang penjualan, bukan biaya. Setiap nota menyimpan bagian diskon per baris,
 * supaya laporan per unit dan bagi hasil terapis atau barista memakai uang yang benar-benar diterima.
 */

export interface DiscountSpec {
  kind: DiscountKind;
  value: number;
  /** Produk yang ikut. Kosong = semua produk. */
  itemIds?: string[];
  /** Untuk persen: potongan paling banyak per nota. */
  maxDiscount?: number;
  label?: string;
  promoId?: string;
}

type DiscountLine = { catalogItemId: string; unitPrice: number; quantity: number; staffFree?: boolean };

export interface DiscountResult {
  /** Total potongan nota. */
  total: number;
  /** Bagian potongan tiap baris, urutannya sama dengan baris keranjang. */
  perLine: number[];
  /** Ada barang di keranjang yang ikut promo. */
  applies: boolean;
}

export const DISCOUNT_KIND_LABEL: Record<DiscountKind, string> = {
  persen: 'Persen dari harga',
  rupiah: 'Potongan rupiah sekali per nota',
  rupiah_per_barang: 'Potongan rupiah untuk setiap barang',
};

function isEligible(line: DiscountLine, itemIds?: string[]): boolean {
  if (line.staffFree || line.unitPrice <= 0 || line.quantity <= 0) return false;
  return !itemIds || itemIds.length === 0 || itemIds.includes(line.catalogItemId);
}

/** Bagi total ke baris menurut bobotnya; sisa pembulatan diberikan ke pecahan terbesar. */
function allocate(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, w) => a + w, 0);
  if (total <= 0 || sum <= 0) return weights.map(() => 0);
  const exact = weights.map((w) => (total * w) / sum);
  const out = exact.map((x) => Math.floor(x));
  let rest = total - out.reduce((a, x) => a + x, 0);
  const order = exact
    .map((x, i) => ({ i, frac: x - Math.floor(x) }))
    .filter((o) => weights[o.i] > 0)
    .sort((a, b) => b.frac - a.frac);
  for (let k = 0; rest > 0 && order.length; k = (k + 1) % order.length) {
    out[order[k].i] += 1;
    rest -= 1;
  }
  return out;
}

/** Hitung potongan untuk isi keranjang. Potongan tidak pernah melebihi harga barang yang ikut. */
export function computeDiscount(lines: DiscountLine[], spec: DiscountSpec | null | undefined): DiscountResult {
  const zero = { total: 0, perLine: lines.map(() => 0), applies: false };
  if (!spec) return zero;
  const subs = lines.map((l) => (isEligible(l, spec.itemIds) ? Math.round(l.unitPrice * l.quantity) : 0));
  const eligibleSub = subs.reduce((a, x) => a + x, 0);
  if (eligibleSub <= 0) return zero;
  const value = Math.max(0, Number.isFinite(spec.value) ? spec.value : 0);

  if (spec.kind === 'rupiah_per_barang') {
    const perLine = lines.map((l, i) => (subs[i] > 0 ? Math.min(subs[i], Math.round(value * l.quantity)) : 0));
    return { total: perLine.reduce((a, x) => a + x, 0), perLine, applies: true };
  }

  let total =
    spec.kind === 'persen' ? Math.round((eligibleSub * Math.min(100, value)) / 100) : Math.round(value);
  if (spec.kind === 'persen' && spec.maxDiscount && spec.maxDiscount > 0) total = Math.min(total, Math.round(spec.maxDiscount));
  total = Math.min(total, eligibleSub);
  return { total, perLine: allocate(total, subs), applies: true };
}

/** Potongan diskon khusus satu baris keranjang. Rupiah dihitung per satu barang. Tidak pernah melebihi harga baris. */
export function itemDiscountAmount(line: DiscountLine & { itemDiscount?: ItemDiscount }): number {
  const d = line.itemDiscount;
  if (!d || line.staffFree || line.unitPrice <= 0 || line.quantity <= 0) return 0;
  const value = Math.max(0, Number.isFinite(d.value) ? d.value : 0);
  const sub = Math.round(line.unitPrice * line.quantity);
  const amount = d.kind === 'persen' ? Math.round((sub * Math.min(100, value)) / 100) : Math.round(value * line.quantity);
  return Math.min(sub, amount);
}

export interface CombinedDiscount extends DiscountResult {
  /** Jumlah diskon per produk. */
  itemTotal: number;
  /** Jumlah diskon nota atau promo, dihitung dari harga setelah diskon per produk. */
  notaTotal: number;
}

/**
 * Diskon per produk lebih dulu, lalu diskon nota atau promo dihitung dari sisa harganya,
 * supaya persen tidak memotong bagian yang sudah didiskon.
 */
export function combineDiscounts(
  lines: (DiscountLine & { itemDiscount?: ItemDiscount })[],
  spec: DiscountSpec | null | undefined
): CombinedDiscount {
  const itemPer = lines.map(itemDiscountAmount);
  const netLines = lines.map((l, i) => ({
    ...l,
    unitPrice: l.quantity > 0 ? Math.max(0, (Math.round(l.unitPrice * l.quantity) - itemPer[i]) / l.quantity) : 0,
  }));
  const nota = computeDiscount(netLines, spec);
  const perLine = itemPer.map((x, i) => x + (nota.perLine[i] || 0));
  const itemTotal = itemPer.reduce((a, x) => a + x, 0);
  return { total: itemTotal + nota.total, perLine, applies: nota.applies, itemTotal, notaTotal: nota.total };
}

/** Tulisan baris diskon di struk: "Diskon Promo Pelajar", tetapi tidak "Diskon Diskon per produk". */
export function discountRowLabel(label?: string): string {
  const t = label?.trim();
  if (!t) return 'Diskon';
  return t.toLowerCase().startsWith('diskon ') ? t : `Diskon ${t}`;
}

export const DEFAULT_SHARE_BASIS: DiscountShareBasis = 'harga_normal';

export const SHARE_BASIS_LABEL: Record<DiscountShareBasis, { label: string; description: string }> = {
  harga_normal: {
    label: 'Dari harga normal',
    description: 'Diskon ditanggung usaha. Terapis atau barista tetap dapat bagian penuh, juga untuk layanan yang digratiskan.',
  },
  diterima: {
    label: 'Dari uang yang diterima',
    description: 'Diskon ditanggung bersama. Bagian terapis atau barista ikut berkurang, dan layanan gratis tidak menghasilkan bagi hasil.',
  },
};

/** Jumlah yang dipakai untuk menghitung bagi hasil satu baris. */
export function shareBaseAmount(subtotal: number, lineDiscount: number, basis: DiscountShareBasis | undefined): number {
  return (basis || DEFAULT_SHARE_BASIS) === 'diterima' ? Math.max(0, subtotal - lineDiscount) : subtotal;
}

/** Potongan per baris pada nota yang sudah tercatat (nota lama dibagi menurut subtotal). */
export function saleLineDiscounts(sale: Pick<SaleTransaction, 'lines' | 'discountAmount'>): number[] {
  if (sale.lines.some((l) => typeof l.discount === 'number')) return sale.lines.map((l) => l.discount || 0);
  if (!sale.discountAmount) return sale.lines.map(() => 0);
  return allocate(sale.discountAmount, sale.lines.map((l) => Math.max(0, l.subtotal)));
}

export function specFromPromo(p: Promo): DiscountSpec {
  return { kind: p.kind, value: p.value, itemIds: p.itemIds, maxDiscount: p.maxDiscount, label: p.name, promoId: p.id };
}

/** Besar diskon dalam kata, mis. "10 persen" atau "Rp5.000 per barang". */
export function describeAmount(kind: DiscountKind, value: number): string {
  if (kind === 'persen') return `${formatAngka(value)} persen`;
  if (kind === 'rupiah_per_barang') return `${formatRp(value)} per barang`;
  return `${formatRp(value)} per nota`;
}

/** Keterangan lengkap satu promo untuk daftar dan pilihan di Kasir. */
export function describePromo(p: Promo, catalog: CatalogMenuItem[]): string {
  const parts = [describeAmount(p.kind, p.value)];
  if (p.itemIds && p.itemIds.length) {
    const names = p.itemIds
      .map((id) => catalog.find((c) => c.id === id)?.name)
      .filter((n): n is string => !!n);
    parts.push(names.length ? `untuk ${joinNames(names)}` : 'produknya sudah dihapus');
  } else {
    parts.push('untuk semua produk');
  }
  if (p.kind === 'persen' && p.maxDiscount) parts.push(`paling banyak ${formatRp(p.maxDiscount)}`);
  return parts.join(', ');
}

function joinNames(names: string[]): string {
  if (names.length <= 3) return names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} dan ${names[names.length - 1]}`;
  return `${names.slice(0, 3).join(', ')}, dan ${names.length - 3} produk lain`;
}

/** Berapa kali promo dipakai dan total potongannya, dari nota yang tidak dibatalkan. */
export function promoUsage(sales: SaleTransaction[], promoId: string): { count: number; total: number } {
  let count = 0;
  let total = 0;
  for (const s of sales) {
    if (s.promoId !== promoId || s.voidedAt) continue;
    count += 1;
    total += s.discountAmount;
  }
  return { count, total };
}

/** Periksa isian promo. Hasil: pesan salah, atau null bila sudah benar. */
export function validatePromo(p: Pick<Promo, 'name' | 'kind' | 'value' | 'itemIds'>, selectItems: boolean): string | null {
  if (!p.name.trim()) return 'Isi nama promo dulu';
  if (!(p.value > 0)) return 'Isi besar diskon dulu';
  if (p.kind === 'persen' && p.value > 100) return 'Diskon persen paling banyak 100';
  if (selectItems && !(p.itemIds && p.itemIds.length)) return 'Pilih paling sedikit satu produk';
  return null;
}
