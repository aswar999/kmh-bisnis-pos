import { CartLine, CatalogMenuItem, SaleTransaction } from '../types/models';
import { formatRp } from './formatters';

/**
 * Harga untuk karyawan.
 *
 * Aturannya:
 * - Jatah gratis dipakai lebih dulu, sampai batas per shift (per hari bila tidak ada shift).
 * - Sisanya memakai harga karyawan bila ada, atau harga biasa bila tidak ada.
 *
 * Pencatatannya:
 * - Harga karyawan: penjualan sebesar harga normal, selisihnya dicatat sebagai potongan.
 * - Jatah gratis: bukan penjualan. Stok tetap berkurang, modalnya dicatat sebagai biaya karyawan.
 */

export function hasStaffTerms(item: CatalogMenuItem | undefined): boolean {
  return Boolean(item && ((item.staffPrice || 0) > 0 || (item.staffFreePerShift || 0) > 0));
}

/** Jumlah jatah gratis yang sudah dipakai karyawan ini per produk, dalam shift ini atau hari ini. */
export function usedFreeAllowance(
  sales: SaleTransaction[],
  staffOperatorId: string,
  shiftId: string | undefined,
  now: Date = new Date()
): Map<string, number> {
  const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
  const used = new Map<string, number>();
  sales.forEach((s) => {
    if (s.voidedAt || s.staffOperatorId !== staffOperatorId) return;
    const sameWindow = shiftId ? s.shiftId === shiftId : s.createdAt >= dayStart;
    if (!sameWindow) return;
    s.lines.forEach((l) => {
      if (l.staffFree) used.set(l.catalogItemId, (used.get(l.catalogItemId) || 0) + l.quantity);
    });
  });
  return used;
}

export interface StaffPricingResult {
  lines: CartLine[];
  /** Penjelasan per produk, untuk ditampilkan dan dibacakan. */
  explanations: string[];
  /** Total potongan dibanding harga biasa (termasuk nilai jatah gratis). */
  savings: number;
}

/** Mengubah isi keranjang menjadi baris harga karyawan dan jatah gratis. */
export function applyStaffPricing(
  cart: CartLine[],
  catalog: CatalogMenuItem[],
  used: Map<string, number>
): StaffPricingResult {
  const lines: CartLine[] = [];
  const explanations: string[] = [];
  let savings = 0;
  // Jatah yang terpakai ikut dihitung antarbaris: satu produk boleh ada di beberapa baris keranjang.
  const usedNow = new Map(used);

  cart.forEach((line) => {
    const item = catalog.find((c) => c.id === line.catalogItemId);
    if (!item || !hasStaffTerms(item)) {
      lines.push(line);
      return;
    }
    const allowance = Math.max(0, (item.staffFreePerShift || 0) - (usedNow.get(item.id) || 0));
    const freeQty = Math.min(line.quantity, allowance);
    usedNow.set(item.id, (usedNow.get(item.id) || 0) + freeQty);
    const paidQty = line.quantity - freeQty;
    const staffPrice = (item.staffPrice || 0) > 0 ? Math.min(item.staffPrice as number, line.unitPrice) : line.unitPrice;
    const parts: string[] = [];

    if (freeQty > 0) {
      lines.push({ ...line, quantity: freeQty, unitPrice: 0, listPrice: line.unitPrice, staffFree: true });
      savings += freeQty * line.unitPrice;
      parts.push(`${freeQty} gratis dari jatah`);
    }
    if (paidQty > 0) {
      if (staffPrice < line.unitPrice) {
        lines.push({ ...line, quantity: paidQty, unitPrice: staffPrice, listPrice: line.unitPrice });
        savings += paidQty * (line.unitPrice - staffPrice);
        parts.push(`${paidQty} harga karyawan ${formatRp(staffPrice)}`);
      } else {
        lines.push({ ...line, quantity: paidQty });
        parts.push(
          (item.staffFreePerShift || 0) > 0
            ? `${paidQty} harga biasa karena jatah sudah habis`
            : `${paidQty} harga biasa`
        );
      }
    }
    explanations.push(`${line.shortSpokenName}: ${parts.join(', ')}.`);
  });

  return { lines, explanations, savings };
}
