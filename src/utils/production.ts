import { CatalogMenuItem, KmhAppState, RawMaterial, SaleLineRecord, StockMutation, StockMutationType } from '../types/models';
import { isIntermediateMaterial } from './bom';

/**
 * PRODUKSI: membuat racikan atau barang jadi lebih dulu, sebelum ada pembeli.
 *
 * - Racikan (bahan olahan), mis. Susu Cream dari susu UHT + creamer, atau Espresso dari biji kopi.
 *   Setelah diproduksi, racikan punya stok sendiri dan bisa disimpan untuk hari berikutnya.
 * - Barang jadi buatan sendiri, mis. Kopsuren botol, dengan resep per satu botol.
 *
 * Produksi hanya memindahkan nilai persediaan: bahan berkurang, hasil produksi bertambah dengan
 * modal yang sama. Tidak ada laba atau rugi sampai barangnya terjual atau terbuang.
 *
 * Saat produk per gelas terjual, stok racikan dipakai dulu. Kekurangannya dianggap diracik di
 * tempat, jadi dipotong dari bahan dasarnya.
 */

type Loc = 'booth' | 'basecamp';

/**
 * Isian awal batas simpan di Catat Produksi: yang terakhir dipakai untuk barang itu, atau kosong.
 * Tidak ada angka bawaan, karena lama simpan tiap usaha dan tiap barang berbeda.
 */
export function defaultShelfLife(saved?: number): string {
  return saved && saved > 0 ? String(saved) : '';
}

const MAX_DEPTH = 4;
const round2 = (n: number) => Math.round(n * 100) / 100;
const round4 = (n: number) => Math.round(n * 10000) / 10000;

export interface ConsumeContext {
  nowIso: string;
  by: string;
  makeId: (prefix: string) => string;
  mutationType: StockMutationType;
  note: string;
  referenceId?: string;
  eventName?: string;
  /**
   * Hanya dari tempat sumber, mis. stan bazar saat acara: gudang tidak terjangkau, jadi kekurangan
   * dicatat minus di sumber, bukan diam-diam diambil dari gudang.
   */
  strictSource?: boolean;
}

/**
 * Memakai bahan. `usage` boleh berisi bahan dasar maupun racikan. Racikan yang punya stok
 * dipakai dulu; sisanya dipecah ke bahan dasarnya. Tempat `source` dipotong dulu, kekurangannya
 * dari tempat lain. Bahan dasar yang tetap kurang dicatat minus di `source`.
 * Hasil: daftar bahan baru, mutasinya (satu per bahan per tempat), dan nilai bahan yang terpakai.
 */
export function consumeMaterials(
  materials: RawMaterial[],
  usage: ReadonlyMap<string, number>,
  source: Loc,
  ctx: ConsumeContext
): { materials: RawMaterial[]; mutations: StockMutation[]; cost: number } {
  const byId = new Map(materials.map((m) => [m.id, m]));
  const availLeft = new Map<string, number>();
  const amounts = new Map<string, number>();
  const order: string[] = [];
  const add = (id: string, q: number) => {
    if (!amounts.has(id)) order.push(id);
    amounts.set(id, (amounts.get(id) || 0) + q);
  };

  const take = (id: string, amount: number, depth: number) => {
    if (amount <= 0) return;
    const m = byId.get(id);
    if (!m) return;
    if (isIntermediateMaterial(m) && depth < MAX_DEPTH) {
      const here = ctx.strictSource
        ? Math.max(0, source === 'booth' ? m.stockBooth : m.stockBasecamp)
        : Math.max(0, m.stockBooth) + Math.max(0, m.stockBasecamp);
      const left = availLeft.has(id) ? (availLeft.get(id) as number) : here;
      const fromStock = Math.min(left, amount);
      availLeft.set(id, left - fromStock);
      if (fromStock > 0) add(id, fromStock);
      const rest = amount - fromStock;
      if (rest <= 1e-9) return;
      const batchYield = Math.max(0.0001, m.batchYield || 1);
      (m.madeFrom || []).forEach((c) => take(c.rawMaterialId, (c.amount * rest) / batchYield, depth + 1));
      return;
    }
    add(id, amount);
  };
  usage.forEach((amount, id) => take(id, amount, 0));

  const mutations: StockMutation[] = [];
  let cost = 0;
  const changed = new Map<string, RawMaterial>();
  order.forEach((id) => {
    const m = byId.get(id) as RawMaterial;
    const qty = round2(amounts.get(id) || 0);
    if (qty <= 0) return;
    const other: Loc = source === 'booth' ? 'basecamp' : 'booth';
    const level = (loc: Loc) => Math.max(0, loc === 'booth' ? m.stockBooth : m.stockBasecamp);
    const fromFirst = Math.min(level(source), qty);
    const fromOther = ctx.strictSource ? 0 : Math.min(level(other), round2(qty - fromFirst));
    const short = round2(qty - fromFirst - fromOther);
    const takeAt: Record<Loc, number> = { booth: 0, basecamp: 0 };
    takeAt[source] = fromFirst + short;
    takeAt[other] = fromOther;
    (['booth', 'basecamp'] as const).forEach((loc) => {
      const q = round2(takeAt[loc]);
      if (q <= 0) return;
      const value = Math.round(q * m.costPerRecipeUnit);
      cost += value;
      mutations.push({
        id: ctx.makeId('mut'),
        createdAt: ctx.nowIso,
        rawMaterialId: m.id,
        rawMaterialName: m.name,
        mutationType: ctx.mutationType,
        quantityRecipeUnit: -q,
        recipeUnit: m.recipeUnit,
        totalCostImpact: value,
        location: loc,
        note: ctx.note,
        recordedBy: ctx.by,
        referenceId: ctx.referenceId,
        eventName: ctx.eventName,
      });
    });
    changed.set(id, { ...m, stockBooth: m.stockBooth - takeAt.booth, stockBasecamp: m.stockBasecamp - takeAt.basecamp });
  });
  return { materials: materials.map((m) => changed.get(m.id) || m), mutations, cost };
}

/** Barang jadi yang dibuat sendiri: punya resep per satu satuan jual. */
export function isProducedGood(item: CatalogMenuItem | undefined): boolean {
  return Boolean(item && item.kind === 'barang_jadi' && item.recipeId);
}

/** Yang bisa diproduksi: racikan (bahan olahan) dan barang jadi yang punya resep. */
export function productionTargets(state: Pick<KmhAppState, 'materials' | 'catalog'>): { kind: 'material' | 'item'; id: string; name: string; unit: string }[] {
  return [
    ...state.materials.filter(isIntermediateMaterial).map((m) => ({ kind: 'material' as const, id: m.id, name: m.name, unit: m.recipeUnit })),
    ...state.catalog.filter((c) => c.active && isProducedGood(c)).map((c) => ({ kind: 'item' as const, id: c.id, name: c.name, unit: c.unitLabel })),
  ];
}

export interface ProductionPayload {
  kind: 'material' | 'item';
  id: string;
  quantity: number;
  location: Loc;
  shelfLifeDays?: number;
  by: string;
  eventName?: string;
}

/** Bahan yang dibutuhkan untuk memproduksi sejumlah hasil (sebelum dipecah ke bahan dasar). */
export function productionUsage(state: Pick<KmhAppState, 'materials' | 'catalog' | 'recipes'>, p: Pick<ProductionPayload, 'kind' | 'id' | 'quantity'>): Map<string, number> {
  const usage = new Map<string, number>();
  const qty = Math.max(0, p.quantity);
  if (p.kind === 'material') {
    const m = state.materials.find((x) => x.id === p.id);
    if (!m || !isIntermediateMaterial(m)) return usage;
    const batchYield = Math.max(0.0001, m.batchYield || 1);
    (m.madeFrom || []).forEach((c) => usage.set(c.rawMaterialId, (usage.get(c.rawMaterialId) || 0) + (c.amount * qty) / batchYield));
    return usage;
  }
  const item = state.catalog.find((c) => c.id === p.id);
  const recipe = item?.recipeId ? state.recipes.find((r) => r.id === item.recipeId) : undefined;
  if (!recipe) return usage;
  const portions = Math.max(1, recipe.yieldPortions || 1);
  recipe.ingredients.forEach((ing) => usage.set(ing.rawMaterialId, (usage.get(ing.rawMaterialId) || 0) + (ing.amount * qty) / portions));
  return usage;
}

/**
 * Catat produksi: bahan dipotong (racikan yang ada dipakai dulu), hasil bertambah dengan modal
 * rata-rata dari nilai bahan yang terpakai. Semua tercatat sebagai mutasi stok.
 */
export function applyProduction(
  prev: KmhAppState,
  p: ProductionPayload,
  nowIso: string,
  makeId: (prefix: string) => string
): { state: KmhAppState; ok: boolean; message: string; cost: number } {
  const qty = round2(Math.max(0, p.quantity));
  const target =
    p.kind === 'material' ? prev.materials.find((m) => m.id === p.id) : prev.catalog.find((c) => c.id === p.id);
  if (!target || qty <= 0) return { state: prev, ok: false, message: 'Isi jumlah yang dibuat', cost: 0 };
  const usage = productionUsage(prev, p);
  if (usage.size === 0) return { state: prev, ok: false, message: `${target.name} belum punya resep atau takaran bahan`, cost: 0 };

  const batchId = makeId('prd');
  const unit = p.kind === 'material' ? (target as RawMaterial).recipeUnit : (target as CatalogMenuItem).unitLabel;
  const note = `Produksi ${qty} ${unit} ${target.name}`;
  // Hasil produksi tidak boleh memakai stoknya sendiri sebagai bahan.
  const used = consumeMaterials(prev.materials, usage, p.location, {
    nowIso,
    by: p.by,
    makeId,
    mutationType: 'produksi_bahan',
    note,
    referenceId: batchId,
    eventName: p.eventName,
  });
  const cost = used.cost;
  const shelf = p.shelfLifeDays && p.shelfLifeDays > 0 ? Math.round(p.shelfLifeDays) : undefined;

  const output: StockMutation = {
    id: makeId('mut'),
    createdAt: nowIso,
    rawMaterialId: target.id,
    rawMaterialName: target.name,
    catalogItemId: p.kind === 'item' ? target.id : undefined,
    mutationType: 'produksi_hasil',
    quantityRecipeUnit: qty,
    recipeUnit: unit,
    totalCostImpact: cost,
    location: p.location,
    note,
    recordedBy: p.by,
    referenceId: batchId,
    eventName: p.eventName,
  };

  let materials = used.materials;
  let catalog = prev.catalog;
  if (p.kind === 'material') {
    materials = materials.map((m) => {
      if (m.id !== target.id) return m;
      const have = Math.max(0, m.stockBasecamp + m.stockBooth);
      const avg = have + qty > 0 ? (have * m.costPerRecipeUnit + cost) / (have + qty) : 0;
      return {
        ...m,
        costPerRecipeUnit: round4(avg),
        stockBasecamp: p.location === 'basecamp' ? m.stockBasecamp + qty : m.stockBasecamp,
        stockBooth: p.location === 'booth' ? m.stockBooth + qty : m.stockBooth,
        shelfLifeDays: shelf ?? m.shelfLifeDays,
      };
    });
  } else {
    catalog = catalog.map((c) => {
      if (c.id !== target.id) return c;
      const have = Math.max(0, c.finishedStock);
      const oldCost = c.hppMode === 'manual' ? c.manualHpp : 0;
      const basis = oldCost > 0 ? oldCost : cost / qty;
      const avg = Math.round((have * basis + cost) / (have + qty));
      return { ...c, finishedStock: c.finishedStock + qty, hppMode: 'manual' as const, manualHpp: avg, shelfLifeDays: shelf ?? c.shelfLifeDays };
    });
  }

  return {
    state: { ...prev, materials, catalog, stockMutations: [output, ...used.mutations, ...prev.stockMutations] },
    ok: true,
    message: `${note} dicatat. Modal ${Math.round(cost / qty).toLocaleString('id-ID')} rupiah per ${unit}`,
    cost,
  };
}

/**
 * Modal resep di nota disamakan dengan nilai bahan yang benar-benar terpotong, supaya laba dan
 * nilai persediaan selalu cocok (misalnya bila racikan diambil dari stok produksi kemarin).
 * Dibagi ke baris produk racikan sebanding taksiran modalnya; sisa pembulatan ke baris terakhir.
 */
export function allocateRecipeHpp<T extends Pick<SaleLineRecord, 'catalogItemId' | 'quantity' | 'totalHpp' | 'effectiveUnitHpp' | 'hppKnown'>>(
  lines: T[],
  catalog: readonly CatalogMenuItem[],
  recipeCost: number
): T[] {
  const isRecipe = (l: T) => {
    const c = catalog.find((x) => x.id === l.catalogItemId);
    return Boolean(c && c.autoDeductBom && c.recipeId);
  };
  const idx = lines.map((l, i) => (isRecipe(l) ? i : -1)).filter((i) => i >= 0);
  if (idx.length === 0) return lines;
  const estimate = idx.reduce((a, i) => a + (lines[i].totalHpp || 0), 0);
  if (estimate === recipeCost) return lines;
  const weightOf = (i: number) => (estimate > 0 ? lines[i].totalHpp || 0 : lines[i].quantity);
  const weightTotal = idx.reduce((a, i) => a + weightOf(i), 0) || 1;
  let allocated = 0;
  const out = [...lines];
  idx.forEach((i, k) => {
    const share = k === idx.length - 1 ? recipeCost - allocated : Math.round((recipeCost * weightOf(i)) / weightTotal);
    allocated += share;
    out[i] = { ...lines[i], totalHpp: share, effectiveUnitHpp: lines[i].quantity > 0 ? share / lines[i].quantity : 0, hppKnown: true };
  });
  return out;
}

export interface StockBatch {
  madeAt: string;
  remaining: number;
}

/**
 * Sisa tiap kali produksi (atau belanja) yang belum terpakai, dihitung dari mutasi dengan aturan
 * yang lama dipakai dulu. Dipakai untuk peringatan batas simpan.
 */
export function remainingBatches(mutations: readonly StockMutation[], target: { kind: 'material' | 'item'; id: string }): StockBatch[] {
  const mine = mutations
    .filter((m) => (target.kind === 'item' ? m.catalogItemId === target.id : !m.catalogItemId && m.rawMaterialId === target.id))
    .filter((m) => m.location !== 'transfer')
    .slice()
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const batches: StockBatch[] = [];
  mine.forEach((m) => {
    const q = m.quantityRecipeUnit;
    if (q > 0) {
      batches.push({ madeAt: m.createdAt, remaining: q });
      return;
    }
    let need = -q;
    for (const b of batches) {
      if (need <= 0) break;
      const used = Math.min(b.remaining, need);
      b.remaining -= used;
      need -= used;
    }
  });
  return batches.filter((b) => b.remaining > 0.005).map((b) => ({ ...b, remaining: round2(b.remaining) }));
}

export interface ShelfStatus {
  oldestDays: number;
  shelfLifeDays: number;
  expiredQty: number;
  status: 'aman' | 'hampir' | 'lewat';
}

/** Umur stok tertua dibanding batas simpan. Null bila tidak ada stok atau tidak ada batas simpan. */
export function shelfStatus(
  mutations: readonly StockMutation[],
  target: { kind: 'material' | 'item'; id: string; shelfLifeDays?: number },
  now = Date.now()
): ShelfStatus | null {
  const life = target.shelfLifeDays;
  if (!life || life <= 0) return null;
  const batches = remainingBatches(mutations, target);
  if (batches.length === 0) return null;
  const dayMs = 86_400_000;
  const ageDays = (iso: string) => Math.floor((now - Date.parse(iso)) / dayMs);
  const oldestDays = ageDays(batches[0].madeAt);
  const expiredQty = round2(batches.filter((b) => ageDays(b.madeAt) >= life).reduce((a, b) => a + b.remaining, 0));
  const status = expiredQty > 0 ? 'lewat' : oldestDays >= life - 1 ? 'hampir' : 'aman';
  return { oldestDays, shelfLifeDays: life, expiredQty, status };
}

/** Kalimat status batas simpan, selalu dengan kata, bukan hanya warna. */
export function describeShelf(s: ShelfStatus, unit: string): string {
  const age = s.oldestDays <= 0 ? 'hari ini' : `${s.oldestDays} hari lalu`;
  if (s.status === 'lewat') return `Lewat batas simpan: ${s.expiredQty} ${unit} sudah lebih dari ${s.shelfLifeDays} hari. Periksa, lalu catat di Sisa Barang bila dibuang.`;
  if (s.status === 'hampir') return `Hampir lewat batas simpan: stok tertua dibuat ${age}, batas ${s.shelfLifeDays} hari.`;
  return `Stok tertua dibuat ${age}, batas simpan ${s.shelfLifeDays} hari.`;
}
