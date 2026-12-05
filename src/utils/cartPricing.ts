import { CartLine, CatalogMenuItem, ChosenOption, RawMaterial } from '../types/models';
import { formatAngka, formatRp } from './formatters';

/**
 * Harga keranjang dihitung di satu tempat: harga biasa atau harga grosir sesuai jumlah, ditambah
 * perubahan harga dari pilihan (mis. ukuran besar, extra shot). Baris per kemasan memakai harga
 * kemasannya. Baris harga karyawan dan jatah gratis diatur sesudahnya (staffPricing).
 */
/** Pilihan yang dipilih dengan harga dan bahan terbaru dari katalog (bila pilihannya masih ada). */
export function resolveOptions(item: CatalogMenuItem | undefined, chosen: ChosenOption[] | undefined): ChosenOption[] | undefined {
  if (!chosen || !chosen.length) return chosen;
  return chosen.map((o) => {
    const opt = item?.optionGroups?.find((g) => g.name === o.group)?.options.find((x) => x.name === o.name);
    return opt ? { ...o, priceDelta: opt.priceDelta || 0, materials: opt.materials?.length ? opt.materials : undefined } : o;
  });
}

export function priceCart(
  cart: CartLine[],
  catalog: CatalogMenuItem[],
  /** Belum dipakai: modal bahan pilihan dihitung saat nota disimpan (addOptionCosts). */
  _materials: RawMaterial[] = []
): { lines: CartLine[]; notes: string[] } {
  const notes: string[] = [];
  const totalByItem = new Map<string, number>();
  cart.forEach((l) => {
    if (!l.packName) totalByItem.set(l.catalogItemId, (totalByItem.get(l.catalogItemId) || 0) + l.quantity);
  });
  const noted = new Set<string>();
  const lines = cart.map((l) => {
    const item = catalog.find((c) => c.id === l.catalogItemId);
    const options = resolveOptions(item, l.options);
    // Modal bahan pilihan tidak ditambahkan di sini: dihitung dari bahan yang benar-benar terpotong
    // saat nota disimpan (addOptionCosts), supaya tidak terhitung dua kali.
    const withOpts = options === l.options ? l : { ...l, options };
    if (!item || l.packName || l.staffFree || l.listPrice) return withOpts;
    const total = totalByItem.get(item.id) || 0;
    const tier = [...(item.tierPrices || [])].filter((t) => total >= t.minQty).sort((a, b) => b.minQty - a.minQty)[0];
    const base = tier && tier.price < item.sellingPrice ? tier.price : item.sellingPrice;
    if (tier && base < item.sellingPrice && !noted.has(item.id)) {
      noted.add(item.id);
      notes.push(`Harga grosir ${item.name}: ${formatAngka(total)} ${item.unitLabel}, ${formatRp(base)} per ${item.unitLabel}.`);
    }
    const delta = (options || []).reduce((a, o) => a + (o.priceDelta || 0), 0);
    const unitPrice = Math.max(0, base + delta);
    return unitPrice === withOpts.unitPrice ? withOpts : { ...withOpts, unitPrice };
  });
  return { lines, notes };
}
