import { KmhAppState, RawMaterial, StockMutation, Supplier } from '../../types/models';
import { actorName } from '../../utils/defaults';
import { formatRp, resolveMenuItemHppAndRecommendation } from '../../utils/formatters';
import { OpCtx, OpResult } from './types';

export interface RestockPayload {
  rawMaterialId: string;
  packCount: number;
  pricePerPack: number;
  destination: 'basecamp' | 'booth';
  paymentMode: 'lunas_kas' | 'tempo_utang';
  walletId: string;
  supplierName: string;
  fifoNote?: string;
  recordedBy: string;
  /**
   * Satuan belanja bila bukan satuan beli lama, mis. "dus" berisi 24 botol. packCount dan
   * pricePerPack lalu dihitung dalam satuan ini; factor = banyaknya satuan dasar per satuan.
   */
  unit?: { name: string; factor: number };
}

/** Belanja bahan: stok naik, modal rata-rata bergerak, lalu uang keluar atau utang ke pemasok. */
export function applyRestockMaterial(prev: KmhAppState, payload: RestockPayload, ctx: OpCtx): KmhAppState {
  const { nowIso, makeId } = ctx;
  const mat = prev.materials.find((m) => m.id === payload.rawMaterialId);
  if (!mat) return prev;

  const unitFactor = payload.unit && payload.unit.factor > 0 ? payload.unit.factor : mat.conversionFactor;
  const unitName = payload.unit?.name || mat.purchaseUnit;
  const addedRecipeQty = payload.packCount * unitFactor;
  const totalPurchaseCost = Math.round(payload.packCount * payload.pricePerPack);
  // Stok minus ikut dihitung: barang yang sudah terjual lebih dulu dengan modal lama
  // ditebus oleh belanja ini, jadi nilai persediaan dan rumus modal tetap cocok.
  const existingTotalQty = mat.stockBasecamp + mat.stockBooth;
  const purchaseUnitCost = unitFactor > 0 ? payload.pricePerPack / unitFactor : payload.pricePerPack;
  // Stok lama tanpa modal tercatat dianggap bermodal sama dengan harga beli sekarang.
  const basis = mat.costPerRecipeUnit > 0 ? mat.costPerRecipeUnit : purchaseUnitCost;
  // Moving average disimpan dengan 4 desimal: Rp 15.000/kg = Rp 15/gram, garam
  // Rp 0,4/gram tidak boleh dibulatkan jadi Rp 0.
  const rawAvg =
    existingTotalQty + addedRecipeQty > 0
      ? Math.max(0, (existingTotalQty * basis + totalPurchaseCost) / (existingTotalQty + addedRecipeQty))
      : purchaseUnitCost;
  const newAvgUnitCost = Math.round(rawAvg * 10000) / 10000;

  const updatedMaterials = prev.materials.map((m) =>
    m.id !== mat.id
      ? m
      : {
          ...m,
          // Harga beli terakhir tetap disimpan per satuan beli lama, supaya isian lama tetap benar.
          lastPurchasePackPrice:
            payload.unit && mat.conversionFactor > 0 ? Math.round(purchaseUnitCost * mat.conversionFactor) : payload.pricePerPack,
          costPerRecipeUnit: newAvgUnitCost,
          stockBasecamp: payload.destination === 'basecamp' ? m.stockBasecamp + addedRecipeQty : m.stockBasecamp,
          stockBooth: payload.destination === 'booth' ? m.stockBooth + addedRecipeQty : m.stockBooth,
          fifoBatchInfo: payload.fifoNote?.trim() || m.fifoBatchInfo,
        }
  );

  const nextLedger = [...prev.cashLedger];
  const nextPayables = [...prev.payables];

  if (payload.paymentMode === 'lunas_kas') {
    nextLedger.unshift({
      id: makeId('led'),
      createdAt: nowIso,
      direction: 'out',
      activity: 'operasi',
      category: 'belanja_bahan_baku',
      unitId: mat.unitId,
      walletId: payload.walletId,
      amount: totalPurchaseCost,
      description: `Belanja ${payload.packCount} ${unitName} ${mat.name} (${payload.supplierName})`,
      recordedBy: payload.recordedBy,
    });
  } else {
    nextPayables.unshift({
      id: makeId('pay'),
      createdAt: nowIso,
      creditorName: payload.supplierName || 'Supplier Bahan Baku',
      unitId: mat.unitId,
      description: `Utang belanja ${payload.packCount} ${unitName} ${mat.name}`,
      totalAmount: totalPurchaseCost,
      paidAmount: 0,
      status: 'belum_lunas',
    });
  }

  return {
    ...prev,
    materials: updatedMaterials,
    stockMutations: [
      {
        id: makeId('mut'),
        createdAt: nowIso,
        rawMaterialId: mat.id,
        rawMaterialName: mat.name,
        mutationType: 'restock_beli',
        quantityRecipeUnit: addedRecipeQty,
        recipeUnit: mat.recipeUnit,
        totalCostImpact: totalPurchaseCost,
        location: payload.destination,
        note: `Belanja ${payload.packCount} ${unitName} @ Rp ${payload.pricePerPack}`,
        recordedBy: payload.recordedBy,
      },
      ...prev.stockMutations,
    ],
    cashLedger: nextLedger,
    payables: nextPayables,
  };
}

/** Tambah atau ganti kemasan bahan, mis. dus berisi 24 botol. Kemasan bernama sama diganti. */
export function applyAddPackUnit(prev: KmhAppState, materialId: string, pack: { name: string; factor: number; contains?: number; containsUnit?: string }): KmhAppState {
  const name = pack.name.trim();
  if (!name || !(pack.factor > 0)) return prev;
  return {
    ...prev,
    materials: prev.materials.map((m) =>
      m.id !== materialId
        ? m
        : {
            ...m,
            packUnits: [...(m.packUnits || []).filter((p) => p.name.toLowerCase() !== name.toLowerCase()), { ...pack, name }],
          }
    ),
  };
}

/** Hapus kemasan bahan. Stok tersimpan dalam satuan dasar, jadi tidak ada angka yang berubah. */
export function applyRemovePackUnit(prev: KmhAppState, materialId: string, name: string): KmhAppState {
  return {
    ...prev,
    materials: prev.materials.map((m) =>
      m.id !== materialId ? m : { ...m, packUnits: (m.packUnits || []).filter((p) => p.name.toLowerCase() !== name.toLowerCase()) }
    ),
  };
}

/** Pindah stok bahan antara gudang dan toko atau stan. Tidak bisa memindahkan lebih dari yang ada. */
export function applyTransferStock(
  prev: KmhAppState,
  rawMaterialId: string,
  amountRecipeUnit: number,
  direction: 'to_booth' | 'to_basecamp',
  ctx: OpCtx
): KmhAppState {
  const qty = Math.max(0, amountRecipeUnit);
  if (qty <= 0) return prev;
  const mat = prev.materials.find((m) => m.id === rawMaterialId);
  if (!mat) return prev;
  const movable = direction === 'to_booth' ? Math.min(qty, mat.stockBasecamp) : Math.min(qty, mat.stockBooth);
  if (movable <= 0) return prev;

  return {
    ...prev,
    materials: prev.materials.map((m) =>
      m.id !== mat.id
        ? m
        : {
            ...m,
            stockBasecamp: direction === 'to_booth' ? m.stockBasecamp - movable : m.stockBasecamp + movable,
            stockBooth: direction === 'to_booth' ? m.stockBooth + movable : m.stockBooth - movable,
          }
    ),
    stockMutations: [
      {
        id: ctx.makeId('mut'),
        createdAt: ctx.nowIso,
        rawMaterialId: mat.id,
        rawMaterialName: mat.name,
        mutationType: direction === 'to_booth' ? 'kirim_ke_bazar' : 'kembali_dari_bazar',
        quantityRecipeUnit: movable,
        recipeUnit: mat.recipeUnit,
        totalCostImpact: 0,
        location: 'transfer',
        note: direction === 'to_booth' ? 'Pindah stok dari gudang ke toko' : 'Kembalikan sisa stok dari toko ke gudang',
        recordedBy: actorName(prev),
      },
      ...prev.stockMutations,
    ],
  };
}

/** Hitung ulang stok: stok disamakan dengan hitungan fisik, selisihnya dicatat per tempat. */
export function applyStockOpname(
  prev: KmhAppState,
  rawMaterialId: string,
  actualBasecampQty: number,
  actualBoothQty: number,
  reason: string,
  ctx: OpCtx
): KmhAppState {
  const mat = prev.materials.find((m) => m.id === rawMaterialId);
  if (!mat) return prev;
  const cleanBase = Math.max(0, actualBasecampQty);
  const cleanBooth = Math.max(0, actualBoothQty);
  const oldTotal = mat.stockBasecamp + mat.stockBooth;
  const newTotal = cleanBase + cleanBooth;
  const delta = newTotal - oldTotal;
  if (delta === 0 && cleanBase === mat.stockBasecamp) return prev;

  // Satu catatan per tempat yang berubah, supaya stok tiap tempat bisa dihitung ulang.
  const perPlace: ['basecamp' | 'booth', number][] = [
    ['basecamp', cleanBase - mat.stockBasecamp],
    ['booth', cleanBooth - mat.stockBooth],
  ];
  const opnameMutations: StockMutation[] = perPlace
    .filter(([, d]) => Math.abs(d) > 0.0001)
    .map(([loc, d]) => ({
      id: ctx.makeId('mut'),
      createdAt: ctx.nowIso,
      rawMaterialId: mat.id,
      rawMaterialName: mat.name,
      mutationType: 'stok_opname_waste' as const,
      quantityRecipeUnit: d,
      recipeUnit: mat.recipeUnit,
      totalCostImpact: Math.round(Math.abs(d) * mat.costPerRecipeUnit),
      location: loc,
      note: reason.trim() || 'Penyesuaian fisik Hitung Ulang Stok',
      recordedBy: actorName(prev),
    }));
  return {
    ...prev,
    materials: prev.materials.map((m) => (m.id !== mat.id ? m : { ...m, stockBasecamp: cleanBase, stockBooth: cleanBooth })),
    stockMutations: [...opnameMutations, ...prev.stockMutations],
  };
}

export interface LeftoverWastePayload {
  kind: 'item' | 'material';
  id: string;
  qty: number;
  reason: string;
  eventName?: string;
  by: string;
}

/** Sisa barang rusak, basi, atau dibuang: stok berkurang, modalnya jadi kerugian (dan beban acara bila ada). */
export function applyLeftoverWaste(prev: KmhAppState, p: LeftoverWastePayload, ctx: OpCtx): OpResult & { state: KmhAppState } {
  const { nowIso, makeId } = ctx;
  const qty = Math.max(0, p.qty);
  if (qty <= 0) return { ok: false, message: 'Isi jumlah yang rusak atau dibuang', state: prev };
  const note = `${p.reason}${p.eventName ? `, acara ${p.eventName}` : ''}`;
  if (p.kind === 'item') {
    const item = prev.catalog.find((c) => c.id === p.id);
    if (!item) return { ok: false, message: 'Barang tidak ditemukan', state: prev };
    if (qty > item.finishedStock) return { ok: false, message: `Stok ${item.name} tinggal ${item.finishedStock}`, state: prev };
    const hpp = resolveMenuItemHppAndRecommendation(item, prev.recipes, prev.materials).effectiveHpp;
    const cost = Math.round(qty * hpp);
    return {
      ok: true,
      message: `${qty} ${item.unitLabel} ${item.name} dicatat rusak atau dibuang, modal ${formatRp(cost)}`,
      state: {
        ...prev,
        catalog: prev.catalog.map((c) => (c.id === item.id ? { ...c, finishedStock: Math.max(0, c.finishedStock - qty) } : c)),
        stockMutations: [
          {
            id: makeId('mut'),
            createdAt: nowIso,
            rawMaterialId: item.id,
            rawMaterialName: item.name,
            catalogItemId: item.id,
            mutationType: 'stok_opname_waste',
            quantityRecipeUnit: -qty,
            recipeUnit: item.unitLabel,
            totalCostImpact: cost,
            location: 'booth',
            note,
            recordedBy: p.by,
            eventName: p.eventName,
          },
          ...prev.stockMutations,
        ],
      },
    };
  }
  const mat = prev.materials.find((m) => m.id === p.id);
  if (!mat) return { ok: false, message: 'Bahan tidak ditemukan', state: prev };
  const total = mat.stockBooth + mat.stockBasecamp;
  if (qty > total) return { ok: false, message: `Stok ${mat.name} tinggal ${total} ${mat.recipeUnit}`, state: prev };
  const fromBooth = Math.min(qty, Math.max(0, mat.stockBooth));
  const cost = Math.round(qty * mat.costPerRecipeUnit);
  const parts: ['booth' | 'basecamp', number][] = [
    ['booth', fromBooth],
    ['basecamp', qty - fromBooth],
  ];
  const wasteMutations: StockMutation[] = parts
    .filter(([, q]) => q > 0)
    .map(([loc, q]) => ({
      id: makeId('mut'),
      createdAt: nowIso,
      rawMaterialId: mat.id,
      rawMaterialName: mat.name,
      mutationType: 'stok_opname_waste' as const,
      quantityRecipeUnit: -q,
      recipeUnit: mat.recipeUnit,
      totalCostImpact: Math.round(q * mat.costPerRecipeUnit),
      location: loc,
      note,
      recordedBy: p.by,
      eventName: p.eventName,
    }));
  return {
    ok: true,
    message: `${qty} ${mat.recipeUnit} ${mat.name} dicatat rusak atau dibuang, modal ${formatRp(cost)}`,
    state: {
      ...prev,
      materials: prev.materials.map((m) =>
        m.id === mat.id ? { ...m, stockBooth: m.stockBooth - fromBooth, stockBasecamp: m.stockBasecamp - (qty - fromBooth) } : m
      ),
      stockMutations: [...wasteMutations, ...prev.stockMutations],
    },
  };
}

/** Batas stok menipis satu bahan (satuan resep). 0 = hanya diingatkan saat habis. */
export function applyMaterialMinStock(prev: KmhAppState, materialId: string, qty: number): KmhAppState {
  return { ...prev, materials: prev.materials.map((m) => (m.id === materialId ? { ...m, minStockAlert: Math.max(0, qty) } : m)) };
}

/** Tambah bahan baru dengan id yang sudah dibuat. */
export function applyAddMaterial(prev: KmhAppState, mat: Omit<RawMaterial, 'id'>, id: string): KmhAppState {
  return { ...prev, materials: [...prev.materials, { ...mat, id }] };
}

export function applyAddSupplier(prev: KmhAppState, sup: Omit<Supplier, 'id'>, id: string): KmhAppState {
  return { ...prev, suppliers: [...prev.suppliers, { ...sup, id }] };
}
