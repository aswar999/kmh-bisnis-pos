import { CatalogMenuItem, KmhAppState, RawMaterial, StockMutation } from '../types/models';

/**
 * Jumlah stok dihitung dari catatan mutasi stok.
 *
 * Angka stok di bahan (stockBasecamp, stockBooth) dan di barang jadi (finishedStock) hanya
 * simpanan hasil hitungan. Sumber kebenarannya adalah daftar mutasi stok, supaya nanti
 * beberapa HP bisa mencatat bersamaan tanpa saling menimpa angka stok.
 *
 * Aturan satu mutasi:
 * - catalogItemId terisi: barang jadi, jumlahnya quantityRecipeUnit (lokasi diabaikan);
 * - location 'transfer': pindah tempat bahan, kirim_ke_bazar dari gudang ke toko,
 *   kembali_dari_bazar sebaliknya;
 * - selain itu: quantityRecipeUnit menambah atau mengurangi stok bahan di lokasinya.
 */

/** Nama jenis mutasi dalam bahasa sehari-hari, untuk riwayat stok. */
export const MUTATION_LABELS: Record<StockMutation['mutationType'], string> = {
  restock_beli: 'belanja bahan',
  pakai_kasir_resep: 'terpakai resep',
  kirim_ke_bazar: 'pindah ke toko',
  kembali_dari_bazar: 'kembali ke gudang',
  stok_opname_waste: 'hitung ulang atau rusak',
  batal_penjualan: 'kembali dari nota batal',
  jual_barang_jadi: 'terjual',
  beli_barang_jadi: 'belanja barang',
  penyesuaian_stok: 'penyesuaian',
  produksi_bahan: 'terpakai produksi',
  produksi_hasil: 'hasil produksi',
};

/** Selisih di bawah ini dianggap sama (pembulatan desimal resep). */
export const STOCK_EPSILON = 0.005;

export interface MaterialLevels {
  basecamp: number;
  booth: number;
}

export interface DerivedStock {
  materials: Map<string, MaterialLevels>;
  goods: Map<string, number>;
}

const round4 = (n: number) => Math.round(n * 10000) / 10000;

function addEffect(m: StockMutation, out: DerivedStock): void {
  const q = m.quantityRecipeUnit || 0;
  if (m.catalogItemId) {
    out.goods.set(m.catalogItemId, (out.goods.get(m.catalogItemId) || 0) + q);
    return;
  }
  const lv = out.materials.get(m.rawMaterialId) || { basecamp: 0, booth: 0 };
  if (m.location === 'transfer') {
    const moved = Math.abs(q);
    if (m.mutationType === 'kirim_ke_bazar') {
      lv.basecamp -= moved;
      lv.booth += moved;
    } else {
      lv.basecamp += moved;
      lv.booth -= moved;
    }
  } else if (m.location === 'booth') {
    lv.booth += q;
  } else {
    lv.basecamp += q;
  }
  out.materials.set(m.rawMaterialId, lv);
}

/** Hitung stok dari sekumpulan mutasi. */
export function deriveStock(mutations: readonly StockMutation[]): DerivedStock {
  const out: DerivedStock = { materials: new Map(), goods: new Map() };
  mutations.forEach((m) => addEffect(m, out));
  return out;
}

/** Stok tersimpan yang tidak cocok dengan hitungan dari mutasi. Kosong berarti cocok. */
export function stockMismatches(state: Pick<KmhAppState, 'materials' | 'catalog' | 'stockMutations'>): string[] {
  const d = deriveStock(state.stockMutations);
  const out: string[] = [];
  state.materials.forEach((m) => {
    const lv = d.materials.get(m.id) || { basecamp: 0, booth: 0 };
    if (Math.abs(lv.basecamp - m.stockBasecamp) > STOCK_EPSILON || Math.abs(lv.booth - m.stockBooth) > STOCK_EPSILON) {
      out.push(`${m.name}: tersimpan ${m.stockBasecamp}/${m.stockBooth}, dari mutasi ${round4(lv.basecamp)}/${round4(lv.booth)}`);
    }
  });
  state.catalog.forEach((c) => {
    if (c.kind !== 'barang_jadi') return;
    const q = d.goods.get(c.id) || 0;
    if (Math.abs(q - c.finishedStock) > STOCK_EPSILON) out.push(`${c.name}: tersimpan ${c.finishedStock}, dari mutasi ${round4(q)}`);
  });
  return out;
}

function adjustment(
  base: { id: string; name: string; unit: string; catalogItemId?: string },
  qty: number,
  location: 'basecamp' | 'booth',
  ctx: { nowIso: string; by: string; note: string; makeId: (prefix: string) => string }
): StockMutation {
  return {
    id: ctx.makeId('mut'),
    createdAt: ctx.nowIso,
    rawMaterialId: base.id,
    rawMaterialName: base.name,
    catalogItemId: base.catalogItemId,
    mutationType: 'penyesuaian_stok',
    quantityRecipeUnit: round4(qty),
    recipeUnit: base.unit,
    totalCostImpact: 0,
    location,
    note: ctx.note,
    recordedBy: ctx.by,
  };
}

/** Mutasi penyesuaian supaya hitungan dari mutasi sama dengan stok tersimpan. */
function adjustmentsFor(
  materials: readonly RawMaterial[],
  goods: readonly CatalogMenuItem[],
  expectedMat: (m: RawMaterial) => MaterialLevels,
  expectedGood: (c: CatalogMenuItem) => number,
  ctx: { nowIso: string; by: string; note: string; makeId: (prefix: string) => string }
): StockMutation[] {
  const adds: StockMutation[] = [];
  materials.forEach((m) => {
    const lv = expectedMat(m);
    const db = m.stockBasecamp - lv.basecamp;
    const dbooth = m.stockBooth - lv.booth;
    const base = { id: m.id, name: m.name, unit: m.recipeUnit };
    if (Math.abs(db) > STOCK_EPSILON) adds.push(adjustment(base, db, 'basecamp', ctx));
    if (Math.abs(dbooth) > STOCK_EPSILON) adds.push(adjustment(base, dbooth, 'booth', ctx));
  });
  goods.forEach((c) => {
    if (c.kind !== 'barang_jadi') return;
    const diff = c.finishedStock - expectedGood(c);
    if (Math.abs(diff) > STOCK_EPSILON) {
      adds.push(adjustment({ id: c.id, name: c.name, unit: c.unitLabel, catalogItemId: c.id }, diff, 'basecamp', ctx));
    }
  });
  return adds;
}

/**
 * Samakan seluruh catatan mutasi dengan stok tersimpan: bila ada selisih, tambahkan mutasi
 * penyesuaian. Dipakai saat data dimuat (data lama) dan saat contoh usaha dibuat.
 */
export function reconcileStockFull(
  state: KmhAppState,
  ctx: { nowIso: string; by: string; note: string; makeId: (prefix: string) => string }
): KmhAppState {
  const d = deriveStock(state.stockMutations);
  const adds = adjustmentsFor(
    state.materials,
    state.catalog,
    (m) => d.materials.get(m.id) || { basecamp: 0, booth: 0 },
    (c) => d.goods.get(c.id) || 0,
    ctx
  );
  return adds.length ? { ...state, stockMutations: [...adds, ...state.stockMutations] } : state;
}

/**
 * Setelah satu perubahan state: stok yang berubah tanpa mutasi yang cocok dicatat sebagai
 * penyesuaian. Hanya memeriksa catatan yang berubah, jadi tetap cepat walau mutasi banyak.
 * Bila state diganti seluruhnya (contoh usaha, hapus data), seluruhnya dihitung ulang.
 *
 * Hasil `unexpected` berisi nama stok yang berubah tanpa mutasi, untuk peringatan saat
 * pengembangan: setiap tindakan biasa seharusnya sudah mencatat mutasinya sendiri.
 */
export function reconcileStockChange(
  prev: KmhAppState,
  next: KmhAppState,
  ctx: { nowIso: string; by: string; note: string; makeId: (prefix: string) => string }
): { state: KmhAppState; unexpected: string[] } {
  if (prev === next) return { state: next, unexpected: [] };
  const sameStock =
    prev.materials === next.materials && prev.catalog === next.catalog && prev.stockMutations === next.stockMutations;
  if (sameStock) return { state: next, unexpected: [] };

  const added = next.stockMutations.length - prev.stockMutations.length;
  const incremental =
    prev.stockMutations.length > 0 &&
    added >= 0 &&
    next.stockMutations[added] === prev.stockMutations[0];
  if (!incremental) {
    const state = reconcileStockFull(next, ctx);
    const unexpected = state === next ? [] : state.stockMutations.slice(0, state.stockMutations.length - next.stockMutations.length).map((m) => m.rawMaterialName);
    return { state, unexpected };
  }

  const fresh = deriveStock(next.stockMutations.slice(0, added));
  const prevMat = new Map(prev.materials.map((m) => [m.id, m]));
  const prevGood = new Map(prev.catalog.map((c) => [c.id, c]));
  const changedMat = next.materials.filter((m) => m !== prevMat.get(m.id) || fresh.materials.has(m.id));
  const changedGood = next.catalog.filter((c) => c !== prevGood.get(c.id) || fresh.goods.has(c.id));

  const adds = adjustmentsFor(
    changedMat,
    changedGood,
    (m) => {
      const before = prevMat.get(m.id);
      const f = fresh.materials.get(m.id) || { basecamp: 0, booth: 0 };
      return { basecamp: (before?.stockBasecamp || 0) + f.basecamp, booth: (before?.stockBooth || 0) + f.booth };
    },
    (c) => {
      const before = prevGood.get(c.id);
      return (before && before.kind === 'barang_jadi' ? before.finishedStock : 0) + (fresh.goods.get(c.id) || 0);
    },
    ctx
  );
  if (!adds.length) return { state: next, unexpected: [] };
  return {
    state: { ...next, stockMutations: [...adds, ...next.stockMutations] },
    unexpected: adds.map((m) => m.rawMaterialName),
  };
}

/**
 * Isi ulang angka stok tersimpan dari mutasi. Dipakai setelah menerima mutasi dari HP lain.
 * Catatan yang angkanya sudah sama dipakai ulang (tidak dibuat objek baru).
 */
export function applyDerivedStock(state: KmhAppState): KmhAppState {
  const d = deriveStock(state.stockMutations);
  let changed = false;
  const materials = state.materials.map((m) => {
    const lv = d.materials.get(m.id) || { basecamp: 0, booth: 0 };
    if (Math.abs(lv.basecamp - m.stockBasecamp) <= STOCK_EPSILON && Math.abs(lv.booth - m.stockBooth) <= STOCK_EPSILON) return m;
    changed = true;
    return { ...m, stockBasecamp: round4(lv.basecamp), stockBooth: round4(lv.booth) };
  });
  const catalog = state.catalog.map((c) => {
    if (c.kind !== 'barang_jadi') return c;
    const q = d.goods.get(c.id) || 0;
    if (Math.abs(q - c.finishedStock) <= STOCK_EPSILON) return c;
    changed = true;
    return { ...c, finishedStock: round4(q) };
  });
  return changed ? { ...state, materials, catalog } : state;
}
