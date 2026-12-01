import {
  CashCategory,
  CatalogMenuItem,
  PaymentMethod,
  RawMaterial,
  RecipeSop,
} from '../types/models';

const idrFormat = new Intl.NumberFormat('id-ID', {
  style: 'currency',
  currency: 'IDR',
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});

const plainNumFormat = new Intl.NumberFormat('id-ID');

export function formatRp(value: number): string {
  return idrFormat.format(Math.round(value || 0));
}

export function formatAngka(value: number): string {
  return plainNumFormat.format(Math.round((value || 0) * 100) / 100);
}

/**
 * Mengubah nominal menjadi kalimat lisan singkat untuk TalkBack
 * contoh: 48000 -> "48 ribu rupiah", 15500 -> "15 ribu 500 rupiah"
 */
export function formatRpLisan(value: number): string {
  const clean = Math.round(Math.abs(value || 0));
  const sign = value < 0 ? 'minus ' : '';
  if (clean === 0) return 'nol rupiah';

  const juta = Math.floor(clean / 1_000_000);
  const sisaJuta = clean % 1_000_000;
  const ribu = Math.floor(sisaJuta / 1_000);
  const ratus = sisaJuta % 1_000;

  const parts: string[] = [];
  if (juta > 0) parts.push(`${juta} juta`);
  if (ribu > 0) parts.push(`${ribu} ribu`);
  if (ratus > 0) parts.push(`${ratus}`);

  return `${sign}${parts.join(' ')} rupiah`;
}

export function formatWaktuSingkat(iso: string): string {
  try {
    const d = new Date(iso);
    const tgl = d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
    const jam = d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
    return `${tgl} ${jam}`;
  } catch {
    return iso;
  }
}

export function makeUid(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now()}-${rand}`;
}

export function makeInvoiceNo(seq: number, d = new Date()): string {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `KMH-${yyyy}${mm}${dd}-${String(seq).padStart(3, '0')}`;
}

export function labelMetodeBayar(m: PaymentMethod): string {
  switch (m) {
    case 'tunai':
      return 'Tunai';
    case 'qris':
      return 'QRIS';
    case 'transfer':
      return 'Transfer Bank';
    case 'piutang_po':
      return 'Pre-Order / Kasbon';
  }
}

export function labelKategoriKas(cat: CashCategory): string {
  const map: Record<CashCategory, string> = {
    penjualan_kasir: 'Penjualan Kasir (POS)',
    pelunasan_piutang: 'Pelunasan Piutang / Pre-Order',
    belanja_bahan_baku: 'Belanja Bahan Baku Supply Chain',
    sewa_dan_bazar: 'Sewa Stan & Operasional Bazar',
    transport_logistik: 'Transportasi & Logistik Stan',
    bagi_hasil_anggota: 'Pencairan Bagi Hasil Barista / Terapis / Mitra',
    listrik_internet_air: 'Listrik, Air & Internet Sekretariat',
    kemasan_umum: 'Perlengkapan & Kemasan Umum',
    pembelian_alat_aset: 'Pembelian Peralatan Usaha (Investasi Aset)',
    modal_dan_hibah: 'Setoran Modal / Hibah Pemberdayaan UMKM',
    pembayaran_utang_supplier: 'Pembayaran Utang Supplier / Konsinyasi',
    transfer_antar_dompet: 'Mutasi / Transfer Antar Dompet Kas',
    lainnya: 'Pemasukan / Pengeluaran Lainnya',
  };
  return map[cat] || cat;
}

/**
 * Menghitung HPP per porsi dari Resep (Bill of Materials) berdasarkan harga terbaru Supply Chain.
 */
export function computeRecipeHpp(
  recipe: RecipeSop | undefined,
  materials: RawMaterial[]
): {
  batchMaterialCost: number;
  hppPerPortion: number;
  lineCosts: { rawMaterialId: string; name: string; amount: number; unit: string; cost: number }[];
} {
  if (!recipe) {
    return { batchMaterialCost: 0, hppPerPortion: 0, lineCosts: [] };
  }
  const matMap = new Map(materials.map((m) => [m.id, m]));
  let batchMaterialCost = 0;
  const lineCosts = recipe.ingredients.map((ing) => {
    const mat = matMap.get(ing.rawMaterialId);
    const unitCost = mat ? mat.costPerRecipeUnit : 0;
    const cost = Math.round(ing.amount * unitCost);
    batchMaterialCost += cost;
    return {
      rawMaterialId: ing.rawMaterialId,
      name: mat ? mat.name : ing.rawMaterialName,
      amount: ing.amount,
      unit: ing.recipeUnit,
      cost,
    };
  });

  const portions = Math.max(1, recipe.yieldPortions || 1);
  const hppPerPortion = Math.round(batchMaterialCost / portions + (recipe.overheadPerPortion || 0));
  return { batchMaterialCost, hppPerPortion, lineCosts };
}

/**
 * Menghasilkan HPP efektif untuk item katalog sesuai mode fleksibel (Unset / Manual / Recipe Auto),
 * beserta rekomendasi harga jual yang TIDAK mengunci harga jual pengurus.
 */
export function resolveMenuItemHppAndRecommendation(
  item: CatalogMenuItem,
  recipes: RecipeSop[],
  materials: RawMaterial[]
): {
  effectiveHpp: number;
  hppKnown: boolean;
  recipeCalculatedHpp: number | null;
  grossProfitPerUnit: number;
  marginPercent: number | null;
  recommendedMinPrice: number | null;
  recommendedIdealPrice: number | null;
  advisoryNote: string;
} {
  const linkedRecipe = item.recipeId ? recipes.find((r) => r.id === item.recipeId) : undefined;
  const recipeCalc = linkedRecipe ? computeRecipeHpp(linkedRecipe, materials).hppPerPortion : null;

  // Jasa murni tanpa bahan baku (mis. Terapi Pijat TePi): HPP bahan Rp 0 adalah kondisi lengkap & sah,
  // bukan "HPP belum diisi", sehingga tidak memunculkan peringatan salah di Laporan Laba Rugi.
  if (item.kind === 'jasa_layanan' && item.hppMode === 'unset') {
    return {
      effectiveHpp: 0,
      hppKnown: true,
      recipeCalculatedHpp: recipeCalc,
      grossProfitPerUnit: item.sellingPrice,
      marginPercent: item.sellingPrice > 0 ? 100 : 0,
      recommendedMinPrice: null,
      recommendedIdealPrice: null,
      advisoryNote: `Jasa murni tanpa bahan baku resep (HPP Bahan Rp 0). Pembagian biaya utama dicatat lewat Bagi Hasil Terapis (${item.operatorSharePercent}%) dan biaya perlengkapan umum di Buku Kas.`,
    };
  }

  let effectiveHpp = 0;
  let hppKnown = false;

  if (item.hppMode === 'unset') {
    effectiveHpp = 0;
    hppKnown = false;
  } else if (item.hppMode === 'manual') {
    effectiveHpp = item.manualHpp || 0;
    hppKnown = effectiveHpp > 0;
  } else if (item.hppMode === 'recipe_auto') {
    effectiveHpp = recipeCalc ?? item.manualHpp ?? 0;
    hppKnown = effectiveHpp > 0;
  }

  if (!hppKnown) {
    return {
      effectiveHpp: 0,
      hppKnown: false,
      recipeCalculatedHpp: recipeCalc,
      grossProfitPerUnit: item.sellingPrice,
      marginPercent: null,
      recommendedMinPrice: recipeCalc ? Math.ceil((recipeCalc * 1.4) / 500) * 500 : null,
      recommendedIdealPrice: recipeCalc ? Math.ceil((recipeCalc * 2.0) / 1000) * 1000 : null,
      advisoryNote:
        recipeCalc && recipeCalc > 0
          ? `HPP belum diaktifkan, namun dari takaran resep terhitung sekitar ${formatRp(recipeCalc)}/porsi.`
          : 'HPP belum diisi (Rp 0). Menu tetap dapat dijual normal dengan harga perkiraan.',
    };
  }

  const grossProfitPerUnit = item.sellingPrice - effectiveHpp;
  const marginPercent =
    item.sellingPrice > 0 ? Math.round((grossProfitPerUnit / item.sellingPrice) * 100) : 0;

  // Standar UMKM F&B/Produk: minimal margin kotor ~35% (harga ~1.55x HPP), ideal ~50-55% (harga ~2x-2.2x HPP)
  const recommendedMinPrice = Math.ceil((effectiveHpp * 1.55) / 500) * 500;
  const recommendedIdealPrice = Math.ceil((effectiveHpp * 2.1) / 1000) * 1000;

  let advisoryNote = `Margin sehat (${marginPercent}%). Untung kotor ${formatRp(grossProfitPerUnit)} per ${item.unitLabel}.`;
  if (grossProfitPerUnit <= 0) {
    advisoryNote = `Perhatian: Harga jual (${formatRp(item.sellingPrice)}) di bawah HPP (${formatRp(effectiveHpp)}). Saran harga minimal ${formatRp(recommendedMinPrice)}.`;
  } else if (marginPercent < 30) {
    advisoryNote = `Margin tipis (${marginPercent}%). Saran harga ideal UMKM: ${formatRp(recommendedMinPrice)} – ${formatRp(recommendedIdealPrice)} (opsional, tidak wajib).`;
  }

  return {
    effectiveHpp,
    hppKnown: true,
    recipeCalculatedHpp: recipeCalc,
    grossProfitPerUnit,
    marginPercent,
    recommendedMinPrice,
    recommendedIdealPrice,
    advisoryNote,
  };
}
