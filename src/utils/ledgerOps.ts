import { CashLedgerEntry, KmhAppState, PayableRecord, SaleLineRecord, SaleTransaction, StockMutation } from '../types/models';
import { explodeMaterialUsage } from './bom';
import { resolveMenuItemHppAndRecommendation } from './formatters';

/**
 * Operasi pembukuan murni (tanpa React), supaya bisa diuji. Setiap fungsi menerima state lama
 * dan mengembalikan state baru.
 */

export interface RestockGoodPayload {
  itemId: string;
  quantity: number;
  pricePerUnit: number;
  paymentMode: 'lunas_kas' | 'tempo_utang';
  walletId: string;
  supplierName: string;
  recordedBy: string;
}

/**
 * Belanja barang jadi (mis. beras, ban, minyak goreng kemasan):
 * stok bertambah, modal per barang menjadi rata-rata tertimbang, lalu uang keluar
 * (lunas) atau utang ke pemasok (tempo). Belanja bukan beban: nilainya pindah ke persediaan,
 * dan menjadi modal barang terjual (HPP) saat barangnya laku.
 */
export function applyRestockGood(
  prev: KmhAppState,
  p: RestockGoodPayload,
  nowIso: string,
  makeId: (prefix: string) => string
): KmhAppState {
  const item = prev.catalog.find((c) => c.id === p.itemId);
  const qty = Math.max(0, Math.round(p.quantity));
  const price = Math.max(0, Math.round(p.pricePerUnit));
  if (!item || item.kind !== 'barang_jadi' || qty <= 0 || price <= 0) return prev;
  const total = qty * price;
  const oldStock = Math.max(0, item.finishedStock);
  const oldCost = item.hppMode === 'manual' ? item.manualHpp : 0;
  // Stok lama tanpa modal tercatat dianggap bermodal sama dengan harga beli sekarang.
  const basis = oldCost > 0 ? oldCost : price;
  const avg = Math.round((oldStock * basis + total) / (oldStock + qty));

  const catalog = prev.catalog.map((c) =>
    c.id !== item.id ? c : { ...c, finishedStock: oldStock + qty, hppMode: 'manual' as const, manualHpp: avg }
  );
  const desc = `Belanja ${qty} ${item.unitLabel} ${item.name}${p.supplierName ? ` (${p.supplierName})` : ''}`;
  const cashLedger: CashLedgerEntry[] =
    p.paymentMode === 'lunas_kas'
      ? [
          {
            id: makeId('led'),
            createdAt: nowIso,
            direction: 'out',
            activity: 'operasi',
            category: 'belanja_bahan_baku',
            unitId: item.unitId,
            walletId: p.walletId,
            amount: total,
            description: desc,
            referenceId: item.id,
            recordedBy: p.recordedBy,
            syncedToSheets: false,
          },
          ...prev.cashLedger,
        ]
      : prev.cashLedger;
  const payables: PayableRecord[] =
    p.paymentMode === 'tempo_utang'
      ? [
          {
            id: makeId('pay'),
            createdAt: nowIso,
            creditorName: p.supplierName || 'Pemasok',
            unitId: item.unitId,
            description: `Utang ${desc.charAt(0).toLowerCase()}${desc.slice(1)}`,
            totalAmount: total,
            paidAmount: 0,
            status: 'belum_lunas',
          },
          ...prev.payables,
        ]
      : prev.payables;
  return { ...prev, catalog, cashLedger, payables };
}

/**
 * Membagi uang ke unit usaha sesuai porsi subtotal tiap unit di nota. Sisa pembulatan
 * masuk ke unit terakhir, jadi jumlahnya selalu tepat sama dengan `amount`.
 */
export function splitByUnit(lines: Pick<SaleLineRecord, 'unitId' | 'subtotal'>[], amount: number): [string, number][] {
  const totals = new Map<string, number>();
  lines.forEach((l) => totals.set(l.unitId, (totals.get(l.unitId) || 0) + l.subtotal));
  const entries = Array.from(totals.entries());
  const gross = entries.reduce((a, [, v]) => a + v, 0);
  let allocated = 0;
  return entries
    .map(([unitId, sub], i): [string, number] => {
      const share = i === entries.length - 1 ? amount - allocated : Math.round((amount * sub) / Math.max(1, gross));
      allocated += share;
      return [unitId, share];
    })
    .filter(([, v]) => v > 0);
}

// ==================== Pesanan dan pengakuan pendapatan ====================

/** Pendapatan diakui saat barang atau jasa diserahkan, bukan saat uang muka diterima. */
export function isDelivered(sale: Pick<SaleTransaction, 'fulfillment'>): boolean {
  return sale.fulfillment !== 'pesanan';
}

/** Tanggal pendapatan diakui di laporan. */
export function recognitionDate(sale: Pick<SaleTransaction, 'createdAt' | 'deliveredAt'>): string {
  return sale.deliveredAt || sale.createdAt;
}

/**
 * Potong stok untuk barang yang diserahkan: barang jadi berkurang, bahan resep dipotong
 * (bahan olahan dipecah ke bahan dasarnya). Stok tidak pernah di bawah nol.
 */
export function deductStockForSale(
  prev: KmhAppState,
  lines: Pick<SaleLineRecord, 'catalogItemId' | 'quantity'>[],
  stockSource: 'booth' | 'basecamp',
  ref: { saleId: string; invoiceNumber: string; by: string },
  nowIso: string,
  makeId: (prefix: string) => string
): Pick<KmhAppState, 'catalog' | 'materials' | 'stockMutations'> {
  const catalog = prev.catalog.map((cat) => {
    if (cat.kind !== 'barang_jadi') return cat;
    const qty = lines.filter((l) => l.catalogItemId === cat.id).reduce((a, l) => a + l.quantity, 0);
    return qty > 0 ? { ...cat, finishedStock: Math.max(0, cat.finishedStock - qty) } : cat;
  });

  const usage = new Map<string, number>();
  lines.forEach((sl) => {
    const cat = prev.catalog.find((c) => c.id === sl.catalogItemId);
    if (!cat || !cat.autoDeductBom || !cat.recipeId) return;
    const recipe = prev.recipes.find((r) => r.id === cat.recipeId);
    if (!recipe) return;
    const portions = Math.max(1, recipe.yieldPortions || 1);
    recipe.ingredients.forEach((ing) =>
      explodeMaterialUsage(ing.rawMaterialId, (ing.amount * sl.quantity) / portions, prev.materials, usage)
    );
  });

  const newMutations: StockMutation[] = [];
  const materials = prev.materials.map((mat) => {
    const usedQty = usage.get(mat.id);
    if (!usedQty) return mat;
    let booth = mat.stockBooth;
    let base = mat.stockBasecamp;
    const first = stockSource === 'booth' ? booth : base;
    const fromFirst = Math.min(first, usedQty);
    const rest = usedQty - fromFirst;
    if (stockSource === 'booth') {
      booth -= fromFirst;
      base = Math.max(0, base - rest);
    } else {
      base -= fromFirst;
      booth = Math.max(0, booth - rest);
    }
    newMutations.push({
      id: makeId('mut'),
      createdAt: nowIso,
      rawMaterialId: mat.id,
      rawMaterialName: mat.name,
      mutationType: 'pakai_kasir_resep',
      quantityRecipeUnit: -Math.round(usedQty * 100) / 100,
      recipeUnit: mat.recipeUnit,
      totalCostImpact: Math.round(usedQty * mat.costPerRecipeUnit),
      location: stockSource,
      note: `Pemakaian resep otomatis Nota ${ref.invoiceNumber}`,
      recordedBy: ref.by,
      referenceId: ref.saleId,
    });
    return { ...mat, stockBooth: booth, stockBasecamp: base };
  });

  return { catalog, materials, stockMutations: [...newMutations, ...prev.stockMutations] };
}

/**
 * Pesanan diserahkan: pendapatan diakui hari ini, stok dipotong sekarang, dan modal (HPP)
 * dihitung ulang dengan harga bahan terkini supaya sama dengan nilai stok yang berkurang.
 */
export function applyMarkDelivered(
  prev: KmhAppState,
  saleId: string,
  by: string,
  nowIso: string,
  makeId: (prefix: string) => string
): KmhAppState {
  const sale = prev.sales.find((s) => s.id === saleId);
  if (!sale || sale.voidedAt || isDelivered(sale)) return prev;
  const stock = deductStockForSale(prev, sale.lines, sale.stockSource, { saleId: sale.id, invoiceNumber: sale.invoiceNumber, by }, nowIso, makeId);
  const lines = sale.lines.map((l) => {
    const cat = prev.catalog.find((c) => c.id === l.catalogItemId);
    if (!cat) return l;
    const hpp = resolveMenuItemHppAndRecommendation(cat, prev.recipes, prev.materials);
    return { ...l, effectiveUnitHpp: hpp.effectiveHpp, hppKnown: hpp.hppKnown, totalHpp: hpp.hppKnown ? hpp.effectiveHpp * l.quantity : 0 };
  });
  return {
    ...prev,
    ...stock,
    sales: prev.sales.map((s) =>
      s.id !== saleId
        ? s
        : {
            ...s,
            lines,
            totalHpp: lines.reduce((a, l) => a + l.totalHpp, 0),
            hasUnsetHppItems: lines.some((l) => !l.hppKnown),
            fulfillment: 'diserahkan',
            deliveredAt: nowIso,
          }
    ),
  };
}
