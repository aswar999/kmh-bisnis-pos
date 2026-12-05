import { CashLedgerEntry, KmhAppState, PayableRecord, SaleLineRecord, SaleTransaction, StockMutation, lineBaseQty } from '../types/models';
import { allocateRecipeHpp, consumeMaterials } from './production';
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
  // Stok minus ikut dihitung: barang yang sudah terjual lebih dulu dengan modal lama ditebus
  // oleh belanja ini, jadi nilai persediaan dan rumus modal tetap cocok.
  const oldStock = item.finishedStock;
  const oldCost = resolveMenuItemHppAndRecommendation(item, prev.recipes, prev.materials).effectiveHpp;
  // Stok lama tanpa modal tercatat dianggap bermodal sama dengan harga beli sekarang.
  const basis = oldCost > 0 ? oldCost : price;
  const avg = oldStock + qty > 0 ? Math.max(0, Math.round((oldStock * basis + total) / (oldStock + qty))) : price;

  const catalog = prev.catalog.map((c) =>
    c.id !== item.id ? c : { ...c, finishedStock: c.finishedStock + qty, hppMode: 'manual' as const, manualHpp: avg }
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
  const mutation: StockMutation = {
    id: makeId('mut'),
    createdAt: nowIso,
    rawMaterialId: item.id,
    rawMaterialName: item.name,
    catalogItemId: item.id,
    mutationType: 'beli_barang_jadi',
    quantityRecipeUnit: qty,
    recipeUnit: item.unitLabel,
    totalCostImpact: total,
    location: 'basecamp',
    note: desc,
    recordedBy: p.recordedBy,
  };
  return { ...prev, catalog, cashLedger, payables, stockMutations: [mutation, ...prev.stockMutations] };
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
 * (bahan olahan dipecah ke bahan dasarnya). Bila stok tercatat kurang, stok menjadi minus.
 */
export function deductStockForSale(
  prev: KmhAppState,
  lines: Pick<SaleLineRecord, 'catalogItemId' | 'quantity' | 'packContains' | 'options'>[],
  stockSource: 'booth' | 'basecamp',
  ref: { saleId: string; invoiceNumber: string; by: string },
  nowIso: string,
  makeId: (prefix: string) => string,
  opts: { strictSource?: boolean } = {}
): Pick<KmhAppState, 'catalog' | 'materials' | 'stockMutations'> & { recipeCost: number; optionCosts: number[] } {
  const newMutations: StockMutation[] = [];
  const catalog = prev.catalog.map((cat) => {
    if (cat.kind !== 'barang_jadi') return cat;
    const qty = lines.filter((l) => l.catalogItemId === cat.id).reduce((a, l) => a + lineBaseQty(l), 0);
    if (qty <= 0) return cat;
    // Dicatat penuh walau stok tercatat kurang; stok minus menandakan perlu hitung ulang stok.
    newMutations.push({
      id: makeId('mut'),
      createdAt: nowIso,
      rawMaterialId: cat.id,
      rawMaterialName: cat.name,
      catalogItemId: cat.id,
      mutationType: 'jual_barang_jadi',
      quantityRecipeUnit: -qty,
      recipeUnit: cat.unitLabel,
      totalCostImpact: 0,
      location: stockSource,
      note: `Terjual Nota ${ref.invoiceNumber}`,
      recordedBy: ref.by,
      referenceId: ref.saleId,
    });
    return { ...cat, finishedStock: cat.finishedStock - qty };
  });

  // Bahan resep per bahan langsung (racikan belum dipecah): racikan yang sudah diproduksi
  // dipakai dulu dari stoknya, kekurangannya dipecah ke bahan dasar.
  const usage = new Map<string, number>();
  // Bahan tambahan dari pilihan (mis. extra shot) dipotong terpisah per baris, supaya modalnya masuk
  // ke baris itu sendiri. Pilihan yang mengurangi bahan resep (mis. susu UHT diganti oat) mengurangi
  // pemakaian resep di bawah.
  const extraByLine: Map<string, number>[] = lines.map(() => new Map());
  lines.forEach((sl, i) => {
    (sl.options || []).forEach((o) =>
      (o.materials || []).forEach((m) => {
        const q = m.amount * lineBaseQty(sl);
        const target = q > 0 ? extraByLine[i] : usage;
        target.set(m.rawMaterialId, (target.get(m.rawMaterialId) || 0) + q);
      })
    );
    const cat = prev.catalog.find((c) => c.id === sl.catalogItemId);
    if (!cat || !cat.autoDeductBom || !cat.recipeId) return;
    const recipe = prev.recipes.find((r) => r.id === cat.recipeId);
    if (!recipe) return;
    const portions = Math.max(1, recipe.yieldPortions || 1);
    recipe.ingredients.forEach((ing) =>
      usage.set(ing.rawMaterialId, (usage.get(ing.rawMaterialId) || 0) + (ing.amount * lineBaseQty(sl)) / portions)
    );
  });

  // Pilihan yang mengurangi bahan (mis. susu UHT diganti oat) tidak boleh membuat pemakaian minus.
  usage.forEach((v, k) => {
    if (v <= 1e-9) usage.delete(k);
  });
  const used = consumeMaterials(prev.materials, usage, stockSource, {
    nowIso,
    by: ref.by,
    makeId,
    mutationType: 'pakai_kasir_resep',
    note: `Pemakaian resep otomatis Nota ${ref.invoiceNumber}`,
    referenceId: ref.saleId,
    strictSource: opts.strictSource,
  });
  newMutations.push(...used.mutations);
  let materials = used.materials;
  const optionCosts = extraByLine.map((extra) => {
    if (extra.size === 0) return 0;
    const res = consumeMaterials(materials, extra, stockSource, {
      nowIso,
      by: ref.by,
      makeId,
      mutationType: 'pakai_kasir_resep',
      note: `Bahan pilihan Nota ${ref.invoiceNumber}`,
      referenceId: ref.saleId,
      strictSource: opts.strictSource,
    });
    newMutations.push(...res.mutations);
    materials = res.materials;
    return res.cost;
  });

  return { catalog, materials, stockMutations: [...newMutations, ...prev.stockMutations], recipeCost: used.cost, optionCosts };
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
  const { recipeCost, optionCosts, ...stock } = deductStockForSale(prev, sale.lines, sale.stockSource, { saleId: sale.id, invoiceNumber: sale.invoiceNumber, by }, nowIso, makeId);
  const estimated = sale.lines.map((l) => {
    const cat = prev.catalog.find((c) => c.id === l.catalogItemId);
    if (!cat) return l;
    const hpp = resolveMenuItemHppAndRecommendation(cat, prev.recipes, prev.materials);
    return { ...l, hppKnown: hpp.hppKnown, effectiveUnitHpp: hpp.effectiveHpp * (l.packContains || 1), totalHpp: hpp.hppKnown ? hpp.effectiveHpp * lineBaseQty(l) : 0 };
  });
  // Modal resep = nilai bahan yang benar-benar terpotong saat diserahkan, ditambah bahan pilihan per baris.
  const lines = addOptionCosts(allocateRecipeHpp(estimated, prev.catalog, recipeCost), optionCosts);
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

/**
 * Bahan dan barang jadi yang stoknya baru menjadi minus karena nota ini (sebelumnya belum minus).
 * Dipakai Kasir untuk memberi tahu sekali per bahan, atau menolak penjualan bila pemilik memilihnya.
 */
export function newShortages(
  prev: KmhAppState,
  lines: Pick<SaleLineRecord, 'catalogItemId' | 'quantity' | 'packContains'>[],
  stockSource: 'booth' | 'basecamp',
  opts: { strictSource?: boolean } = {}
): string[] {
  const after = deductStockForSale(prev, lines, stockSource, { saleId: 'cek', invoiceNumber: 'cek', by: '' }, new Date(0).toISOString(), () => 'cek', opts);
  // Saat acara hanya stok di stan yang dihitung; selain itu gudang dan toko dijumlah.
  const level = (m: { stockBasecamp: number; stockBooth: number }) =>
    opts.strictSource ? (stockSource === 'booth' ? m.stockBooth : m.stockBasecamp) : m.stockBasecamp + m.stockBooth;
  const out: string[] = [];
  after.materials.forEach((m) => {
    const old = prev.materials.find((x) => x.id === m.id);
    if (old && level(old) >= 0 && level(m) < -1e-6) out.push(m.name);
  });
  after.catalog.forEach((c) => {
    const old = prev.catalog.find((x) => x.id === c.id);
    if (c.kind === 'barang_jadi' && old && old.finishedStock >= 0 && c.finishedStock < -1e-6) out.push(c.name);
  });
  return out;
}

export interface PortionEstimate {
  /** Perkiraan jumlah yang masih bisa dibuat dari stok bahan. */
  count: number;
  /** Bahan yang paling cepat habis. */
  limiting: string[];
}

/**
 * Perkiraan berapa porsi atau sesi produk berresep yang masih bisa dibuat, dengan cara pemotongan
 * stok yang sama seperti Kasir (racikan yang kosong dipecah ke bahan dasarnya). Kosong bila produk
 * tidak memotong bahan.
 */
export function estimatePortions(
  prev: KmhAppState,
  itemId: string,
  stockSource: 'booth' | 'basecamp',
  opts: { strictSource?: boolean } = {},
  max = 9999
): PortionEstimate | null {
  const cat = prev.catalog.find((c) => c.id === itemId);
  if (!cat || cat.kind === 'barang_jadi' || !cat.autoDeductBom || !cat.recipeId) return null;
  const recipe = prev.recipes.find((r) => r.id === cat.recipeId);
  if (!recipe || recipe.ingredients.length === 0) return null;
  const short = (n: number) => newShortages(prev, [{ catalogItemId: itemId, quantity: n }], stockSource, opts);
  // Bahan yang sudah minus tidak dihitung sebagai pembatas baru; jumlahnya dicari dengan pembagian dua.
  let lo = 0;
  let hi = max;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (short(mid).length === 0) lo = mid;
    else hi = mid - 1;
  }
  return { count: lo, limiting: lo >= max ? [] : short(lo + 1) };
}

/** Modal bahan pilihan (mis. extra shot) ditambahkan ke baris masing-masing. */
export function addOptionCosts<T extends Pick<SaleLineRecord, 'quantity' | 'totalHpp' | 'effectiveUnitHpp'>>(lines: T[], optionCosts: number[]): T[] {
  if (!optionCosts.some((c) => c > 0)) return lines;
  return lines.map((l, i) => {
    const extra = optionCosts[i] || 0;
    if (extra <= 0) return l;
    const totalHpp = (l.totalHpp || 0) + extra;
    return { ...l, totalHpp, effectiveUnitHpp: l.quantity > 0 ? totalHpp / l.quantity : l.effectiveUnitHpp };
  });
}
