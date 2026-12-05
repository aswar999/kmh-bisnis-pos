import { CartLine, CatalogMenuItem } from '../types/models';
import { formatAngka, formatRp } from './formatters';

/**
 * Harga keranjang dihitung di satu tempat: harga biasa atau harga grosir sesuai jumlah, ditambah
 * perubahan harga dari pilihan (mis. ukuran besar, extra shot). Baris per kemasan memakai harga
 * kemasannya. Baris harga karyawan dan jatah gratis diatur sesudahnya (staffPricing).
 */
export function priceCart(cart: CartLine[], catalog: CatalogMenuItem[]): { lines: CartLine[]; notes: string[] } {
  const notes: string[] = [];
  const totalByItem = new Map<string, number>();
  cart.forEach((l) => {
    if (!l.packName) totalByItem.set(l.catalogItemId, (totalByItem.get(l.catalogItemId) || 0) + l.quantity);
  });
  const noted = new Set<string>();
  const lines = cart.map((l) => {
    const item = catalog.find((c) => c.id === l.catalogItemId);
    if (!item || l.packName || l.staffFree || l.listPrice) return l;
    const total = totalByItem.get(item.id) || 0;
    const tier = [...(item.tierPrices || [])].filter((t) => total >= t.minQty).sort((a, b) => b.minQty - a.minQty)[0];
    const base = tier && tier.price < item.sellingPrice ? tier.price : item.sellingPrice;
    if (tier && base < item.sellingPrice && !noted.has(item.id)) {
      noted.add(item.id);
      notes.push(`Harga grosir ${item.name}: ${formatAngka(total)} ${item.unitLabel}, ${formatRp(base)} per ${item.unitLabel}.`);
    }
    const delta = (l.options || []).reduce((a, o) => a + (o.priceDelta || 0), 0);
    const unitPrice = Math.max(0, base + delta);
    return unitPrice === l.unitPrice ? l : { ...l, unitPrice };
  });
  return { lines, notes };
}
