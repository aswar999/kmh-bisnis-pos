import { RawMaterial } from '../types/models';

/**
 * BAHAN OLAHAN (setengah jadi), mis.:
 * - Espresso 40 ml   = dibuat dari 13 g Biji Kopi
 * - Susu Creamer 1100 ml = dibuat dari 1000 ml Susu UHT + 100 g Creamer
 *
 * Bahan olahan tidak punya stok sendiri. Saat produk terjual, pemakaiannya "dipecah"
 * ke bahan dasarnya secara proporsional, jadi stok yang terpotong adalah biji kopi,
 * susu UHT, dan creamer, dan modalnya ikut harga terbaru bahan dasar.
 */

const MAX_DEPTH = 4; // mencegah putaran tak berujung bila bahan saling merujuk

export function isIntermediateMaterial(mat: RawMaterial | undefined): boolean {
  return Boolean(mat && mat.madeFrom && mat.madeFrom.length > 0);
}

/** Modal per satuan pakai. Bahan olahan dihitung dari bahan dasarnya. */
export function unitCostOfMaterial(
  materialId: string,
  materials: RawMaterial[],
  depth = 0
): number {
  const mat = materials.find((m) => m.id === materialId);
  if (!mat) return 0;
  if (!isIntermediateMaterial(mat) || depth >= MAX_DEPTH) return mat.costPerRecipeUnit || 0;
  const batchYield = Math.max(0.0001, mat.batchYield || 1);
  const batchCost = (mat.madeFrom || []).reduce(
    (acc, c) => acc + c.amount * unitCostOfMaterial(c.rawMaterialId, materials, depth + 1),
    0
  );
  return batchCost / batchYield;
}

/**
 * Menambahkan pemakaian `amount` (dalam satuan pakai) suatu bahan ke `out`,
 * dipecah sampai ke bahan dasar yang benar-benar punya stok.
 */
export function explodeMaterialUsage(
  materialId: string,
  amount: number,
  materials: RawMaterial[],
  out: Map<string, number>,
  depth = 0
): void {
  if (amount <= 0) return;
  const mat = materials.find((m) => m.id === materialId);
  if (!mat) return;
  if (!isIntermediateMaterial(mat) || depth >= MAX_DEPTH) {
    out.set(mat.id, (out.get(mat.id) || 0) + amount);
    return;
  }
  const batchYield = Math.max(0.0001, mat.batchYield || 1);
  (mat.madeFrom || []).forEach((c) => {
    explodeMaterialUsage(c.rawMaterialId, (c.amount * amount) / batchYield, materials, out, depth + 1);
  });
}

/** Teks ringkas: "13 g Biji Kopi → 40 ml" */
export function describeIntermediate(mat: RawMaterial, materials: RawMaterial[]): string {
  if (!isIntermediateMaterial(mat)) return '';
  const parts = (mat.madeFrom || []).map((c) => {
    const comp = materials.find((m) => m.id === c.rawMaterialId);
    const amt = Math.round(c.amount * 100) / 100;
    return `${amt} ${comp?.recipeUnit || ''} ${comp?.name || '?'}`.trim();
  });
  return `${parts.join(' + ')} → ${Math.round((mat.batchYield || 1) * 100) / 100} ${mat.recipeUnit}`;
}

/**
 * Bahan yang perlu dibeli lagi: stok di bawah batas aman yang diisi sendiri, atau stok minus.
 * Bahan tanpa batas aman tidak diperingatkan, supaya bahan baru tidak langsung ditandai menipis.
 */
export function isLowStock(m: Pick<RawMaterial, 'stockBasecamp' | 'stockBooth' | 'minStockAlert'>): boolean {
  const qty = m.stockBasecamp + m.stockBooth;
  return qty < 0 || (m.minStockAlert > 0 && qty <= m.minStockAlert);
}
