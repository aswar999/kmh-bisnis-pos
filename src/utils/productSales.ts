import { KmhAppState, lineBaseQty } from '../types/models';
import { isActiveSale } from './accounting';
import { isDelivered, recognitionDate } from './ledgerOps';
import { saleLineDiscounts } from './promo';
import { inPeriod, ReportPeriod } from './report';

/**
 * Produk terlaris dan pilihan yang terjual, dari nota sah yang sudah diserahkan dalam periode,
 * dengan aturan yang sama seperti laporan Untung Rugi. Penjualan bersih sudah dikurangi diskon;
 * laba kotor = penjualan bersih dikurangi modal dan bagi hasil, sebelum biaya umum.
 * Jatah gratis karyawan tidak dihitung sebagai penjualan, tetapi jumlahnya dicatat terpisah.
 */
export interface ProductSalesRow {
  itemId: string;
  name: string;
  unitLabel: string;
  quantity: number;
  freeQuantity: number;
  netSales: number;
  cost: number;
  operatorShare: number;
  grossProfit: number;
}

export interface OptionSalesRow {
  itemName: string;
  group: string;
  name: string;
  quantity: number;
  /** Tambahan penjualan dari harga pilihan, sebelum diskon. */
  extraSales: number;
}

export type ProductSort = 'jumlah' | 'penjualan' | 'laba';

export function productSales(
  state: Pick<KmhAppState, 'sales' | 'catalog'>,
  period?: ReportPeriod,
  unitFilter = 'all',
  sort: ProductSort = 'penjualan'
): { products: ProductSalesRow[]; options: OptionSalesRow[] } {
  const isAll = !unitFilter || unitFilter === 'all';
  const products = new Map<string, ProductSalesRow>();
  const options = new Map<string, OptionSalesRow>();
  state.sales
    .filter((s) => isActiveSale(s) && isDelivered(s) && inPeriod(recognitionDate(s), period))
    .forEach((sale) => {
      const shares = sale.discountAmount > 0 ? saleLineDiscounts(sale) : [];
      sale.lines.forEach((l, i) => {
        if (!isAll && l.unitId !== unitFilter) return;
        const item = state.catalog.find((c) => c.id === l.catalogItemId);
        const row = products.get(l.catalogItemId) || {
          itemId: l.catalogItemId,
          name: item?.name || l.name,
          unitLabel: item?.unitLabel || l.unitLabel,
          quantity: 0,
          freeQuantity: 0,
          netSales: 0,
          cost: 0,
          operatorShare: 0,
          grossProfit: 0,
        };
        const qty = lineBaseQty(l);
        if (l.staffFree) {
          row.freeQuantity += qty;
        } else {
          row.quantity += qty;
          const net = l.unitPrice * l.quantity - (shares[i] || 0);
          row.netSales += net;
          row.cost += l.totalHpp || 0;
          row.operatorShare += l.operatorShareAmount || 0;
          row.grossProfit = row.netSales - row.cost - row.operatorShare;
          (l.options || []).forEach((o) => {
            const key = `${l.catalogItemId}|${o.group}|${o.name}`;
            const opt = options.get(key) || { itemName: row.name, group: o.group, name: o.name, quantity: 0, extraSales: 0 };
            opt.quantity += l.quantity;
            opt.extraSales += (o.priceDelta || 0) * l.quantity;
            options.set(key, opt);
          });
        }
        products.set(l.catalogItemId, row);
      });
    });
  const by: Record<ProductSort, (r: ProductSalesRow) => number> = {
    jumlah: (r) => r.quantity,
    penjualan: (r) => r.netSales,
    laba: (r) => r.grossProfit,
  };
  return {
    products: [...products.values()].sort((a, b) => by[sort](b) - by[sort](a) || a.name.localeCompare(b.name)),
    options: [...options.values()].sort((a, b) => b.quantity - a.quantity || a.name.localeCompare(b.name)),
  };
}
