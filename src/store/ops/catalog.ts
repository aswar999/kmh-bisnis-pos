import { CatalogItemKind, CatalogMenuItem, HppMode, KmhAppState, OptionGroup, RecipeSop, SellPack, StockMutation, TierPrice } from '../../types/models';
import { actorName } from '../../utils/defaults';
import { resolveMenuItemHppAndRecommendation } from '../../utils/formatters';
import { OpCtx } from './types';

export interface MenuItemDraft {
  id?: string; // kosong = menu baru
  name: string;
  shortSpokenName?: string;
  unitId: string;
  kind: CatalogItemKind;
  sellingPrice: number;
  unitLabel: string;
  finishedStock: number;
  operatorSharePercent: number;
  manualHpp: number; // dipakai bila tidak ada komposisi bahan
  ingredients: { rawMaterialId: string; amount: number }[];
  active?: boolean; // tampil di kasir
  durationMinutes?: number; // lama pengerjaan jasa, untuk membagi biaya lain
  minQty?: number; // jumlah paling sedikit yang ditagih, mis. laundry minimal 3 kg
  sellPacks?: SellPack[]; // harga jual per kemasan, khusus barang jadi
  optionGroups?: OptionGroup[]; // pilihan produk, mis. permintaan kurang gula
  feeItem?: boolean; // biaya lain, mis. ongkos jalan
  tierPrices?: TierPrice[]; // harga grosir per jumlah
  staffPrice?: number; // harga tetap untuk karyawan
  staffFreePerShift?: number; // jatah gratis karyawan per shift
}

export function applyRecipe(prev: KmhAppState, recipe: RecipeSop): KmhAppState {
  const exists = prev.recipes.some((r) => r.id === recipe.id);
  return {
    ...prev,
    recipes: exists ? prev.recipes.map((r) => (r.id === recipe.id ? recipe : r)) : [recipe, ...prev.recipes],
  };
}

export function applyCatalogPricing(
  prev: KmhAppState,
  itemId: string,
  sellingPrice: number,
  hppMode: HppMode,
  manualHpp: number,
  finishedStock?: number
): KmhAppState {
  return {
    ...prev,
    catalog: prev.catalog.map((c) =>
      c.id !== itemId
        ? c
        : {
            ...c,
            sellingPrice: Math.max(0, Math.round(sellingPrice)),
            hppMode,
            manualHpp: Math.max(0, Math.round(manualHpp)),
            finishedStock: typeof finishedStock === 'number' ? Math.max(0, Math.round(finishedStock)) : c.finishedStock,
          }
    ),
  };
}

export function applyAddCatalogItem(prev: KmhAppState, item: Omit<CatalogMenuItem, 'id'>, id: string): KmhAppState {
  return { ...prev, catalog: [...prev.catalog, { ...item, id }] };
}

/**
 * Menyimpan menu jual beserta komposisi bahannya sekaligus.
 * Komposisi disimpan sebagai RecipeSop sederhana (tanpa langkah) yang ditautkan ke menu,
 * sehingga HPP otomatis dan potong stok bahan saat terjual tetap berjalan seperti sebelumnya.
 * itemId: id menu yang sudah ditentukan (draft.id, atau id baru).
 */
export function applySaveMenuItem(prev: KmhAppState, draft: MenuItemDraft, itemId: string, ctx: OpCtx): KmhAppState {
  const existing = prev.catalog.find((c) => c.id === itemId);
  const validIngredients = draft.ingredients.filter((ing) => ing.amount > 0 && prev.materials.some((m) => m.id === ing.rawMaterialId));
  const usesComposition = validIngredients.length > 0;
  // Barang jadi dengan resep = dibuat sendiri (mis. kopi botol): resepnya dipakai saat
  // Catat Produksi, bukan saat terjual. Modalnya dari produksi terakhir (rata-rata).
  const producedGood = draft.kind === 'barang_jadi' && usesComposition;
  const keepProducedCost = producedGood && existing?.hppMode === 'manual' && (existing?.manualHpp || 0) > 0;

  let recipes = prev.recipes;
  let recipeId: string | undefined;
  if (usesComposition) {
    recipeId = existing?.recipeId || ctx.makeId('rcp');
    const prevRecipe = prev.recipes.find((r) => r.id === recipeId);
    const recipe: RecipeSop = {
      id: recipeId,
      unitId: draft.unitId,
      title: draft.name.trim(),
      category: prevRecipe?.category || 'umum',
      yieldPortions: 1,
      prepMinutes: prevRecipe?.prepMinutes || 0,
      equipment: prevRecipe?.equipment || [],
      ingredients: validIngredients.map((ing) => {
        const mat = prev.materials.find((m) => m.id === ing.rawMaterialId)!;
        return { rawMaterialId: mat.id, rawMaterialName: mat.name, amount: ing.amount, recipeUnit: mat.recipeUnit };
      }),
      overheadPerPortion: 0,
      steps: prevRecipe?.steps || [],
      inclusiveTips: prevRecipe?.inclusiveTips || '',
      updatedAt: ctx.nowIso,
    };
    recipes = prevRecipe ? prev.recipes.map((r) => (r.id === recipeId ? recipe : r)) : [recipe, ...prev.recipes];
  } else if (existing?.recipeId) {
    // Komposisi dikosongkan: lepas tautan & hapus resep yang tidak dipakai menu lain
    const stillUsed = prev.catalog.some((c) => c.id !== itemId && c.recipeId === existing.recipeId);
    if (!stillUsed) recipes = prev.recipes.filter((r) => r.id !== existing.recipeId);
  }

  const manualHpp = keepProducedCost ? (existing?.manualHpp as number) : Math.max(0, Math.round(draft.manualHpp || 0));
  const item: CatalogMenuItem = {
    id: itemId,
    sku: existing?.sku || `MN-${String(prev.catalog.length + 1).padStart(3, '0')}`,
    name: draft.name.trim(),
    shortSpokenName: (draft.shortSpokenName?.trim() || draft.name.trim()).slice(0, 24),
    unitId: draft.unitId,
    kind: draft.kind,
    sellingPrice: Math.max(0, Math.round(draft.sellingPrice || 0)),
    hppMode: keepProducedCost ? 'manual' : usesComposition ? 'recipe_auto' : manualHpp > 0 ? 'manual' : 'unset',
    manualHpp,
    recipeId,
    autoDeductBom: usesComposition && !producedGood,
    // Stok barang jadi boleh pecahan untuk barang yang dijual per ukuran, mis. 12,5 kg beras.
    finishedStock: draft.kind === 'barang_jadi' ? Math.max(0, Math.round((draft.finishedStock || 0) * 100) / 100) : 0,
    minFinishedStock: existing?.minFinishedStock ?? 0,
    unitLabel: draft.unitLabel.trim() || 'pcs',
    operatorSharePercent: Math.min(100, Math.max(0, draft.operatorSharePercent || 0)),
    active: draft.active ?? existing?.active ?? true,
    durationMinutes: draft.kind === 'jasa_layanan' && (draft.durationMinutes || 0) > 0 ? Math.round(draft.durationMinutes as number) : undefined,
    minQty: (draft.minQty || 0) > 0 ? Math.round((draft.minQty as number) * 100) / 100 : undefined,
    // Pilihan tanpa nama dibuang; kelompok tanpa pilihan juga. Permintaan cepat selalu tanpa harga dan
    // tanpa bahan. Pilihan lain boleh mengubah harga (dibulatkan rupiah) dan bahan (bahan yang ada saja).
    optionGroups: (draft.optionGroups ?? existing?.optionGroups ?? [])
      .map((g) => ({
        ...g,
        name: g.name.trim(),
        options: g.options
          .filter((o) => o.name.trim())
          .map((o) => {
            const isRequest = g.id === 'permintaan';
            const mats = isRequest
              ? []
              : (o.materials || []).filter((m) => m.amount !== 0 && prev.materials.some((x) => x.id === m.rawMaterialId));
            const minutes = !isRequest && (o.durationMinutes || 0) > 0 ? Math.round(o.durationMinutes as number) : 0;
            return {
              id: o.id,
              name: o.name.trim(),
              priceDelta: isRequest ? 0 : Math.round(o.priceDelta || 0),
              ...(mats.length ? { materials: mats } : {}),
              ...(minutes ? { durationMinutes: minutes } : {}),
            };
          }),
      }))
      .filter((g) => g.name && g.options.length > 0),
    feeItem: draft.feeItem ?? existing?.feeItem ?? undefined,
    // Harga grosir yang masuk akal saja: mulai lebih dari 1 dan lebih murah dari harga biasa. Urut dari jumlah terkecil.
    tierPrices: (draft.tierPrices ?? existing?.tierPrices ?? [])
      .filter((t) => t.minQty > 1 && t.price > 0 && t.price < Math.max(0, Math.round(draft.sellingPrice || 0)))
      .map((t) => ({ minQty: Math.round(t.minQty * 100) / 100, price: Math.round(t.price) }))
      .sort((a, b) => a.minQty - b.minQty),
    sellPacks:
      draft.kind === 'barang_jadi'
        ? (draft.sellPacks || []).filter((p) => p.name.trim() && p.contains > 0 && p.price > 0).map((p) => ({ ...p, name: p.name.trim() }))
        : undefined,
    staffPrice: (draft.staffPrice || 0) > 0 ? Math.round(draft.staffPrice as number) : undefined,
    staffFreePerShift: (draft.staffFreePerShift || 0) > 0 ? Math.round(draft.staffFreePerShift as number) : undefined,
  };

  // Stok barang yang sudah ada diubah lewat Ubah Produk: dicatat seperti hitung ulang stok, dengan nilai modal.
  // Kekurangan menjadi kerugian (rusak, tumpah, hilang), kelebihan mengurangi modal terjual.
  // Dulu tercatat bernilai Rp0, sehingga laba terlalu besar dan rumus modal tidak cocok.
  const stockDelta = existing && existing.kind === 'barang_jadi' && item.kind === 'barang_jadi' ? item.finishedStock - existing.finishedStock : 0;
  const stockMutations: StockMutation[] = [];
  if (stockDelta !== 0) {
    const hpp = resolveMenuItemHppAndRecommendation(existing as CatalogMenuItem, prev.recipes, prev.materials).effectiveHpp;
    stockMutations.push({
      id: ctx.makeId('mut'),
      createdAt: ctx.nowIso,
      rawMaterialId: itemId,
      rawMaterialName: item.name,
      catalogItemId: itemId,
      mutationType: 'stok_opname_waste',
      quantityRecipeUnit: stockDelta,
      recipeUnit: item.unitLabel,
      totalCostImpact: Math.round(Math.abs(stockDelta) * hpp),
      location: 'booth',
      note: 'Stok diubah lewat Ubah Produk',
      recordedBy: actorName(prev),
    });
  }

  return {
    ...prev,
    recipes,
    catalog: existing ? prev.catalog.map((c) => (c.id === itemId ? item : c)) : [...prev.catalog, item],
    ...(stockMutations.length ? { stockMutations: [...stockMutations, ...prev.stockMutations] } : {}),
  };
}

/** Hapus menu, beserta resepnya bila tidak dipakai menu lain. */
export function applyDeleteMenuItem(prev: KmhAppState, itemId: string): KmhAppState {
  const target = prev.catalog.find((c) => c.id === itemId);
  if (!target) return prev;
  const recipeStillUsed = target.recipeId && prev.catalog.some((c) => c.id !== itemId && c.recipeId === target.recipeId);
  return {
    ...prev,
    catalog: prev.catalog.filter((c) => c.id !== itemId),
    recipes: target.recipeId && !recipeStillUsed ? prev.recipes.filter((r) => r.id !== target.recipeId) : prev.recipes,
  };
}

/**
 * Racikan yang ternyata dibuat lebih dulu lalu disimpan (mis. kopi botol untuk PO): dijadikan barang
 * jadi buatan sendiri. Resepnya tetap; stok bertambah lewat Catat Produksi, bukan dipotong saat terjual.
 */
export function applyMakeProducedGood(prev: KmhAppState, itemId: string): KmhAppState {
  const item = prev.catalog.find((c) => c.id === itemId);
  if (!item || item.kind !== 'racikan_resep' || !item.recipeId) return prev;
  return {
    ...prev,
    catalog: prev.catalog.map((c) => (c.id !== itemId ? c : { ...c, kind: 'barang_jadi' as const, autoDeductBom: false, finishedStock: 0 })),
  };
}
