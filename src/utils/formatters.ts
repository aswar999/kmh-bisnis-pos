import {
  CashCategory,
  CatalogMenuItem,
  PaymentMethod,
  RawMaterial,
  RecipeSop,
} from '../types/models';
import { unitCostOfMaterial } from './bom';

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

  // Angka sangat besar: "1 miliar 250 juta", bukan "1250 juta".
  const triliun = Math.floor(clean / 1_000_000_000_000);
  const miliar = Math.floor((clean % 1_000_000_000_000) / 1_000_000_000);
  const juta = Math.floor((clean % 1_000_000_000) / 1_000_000);
  const sisaJuta = clean % 1_000_000;
  const ribu = Math.floor(sisaJuta / 1_000);
  const ratus = sisaJuta % 1_000;

  const parts: string[] = [];
  if (triliun > 0) parts.push(`${triliun} triliun`);
  if (miliar > 0) parts.push(`${miliar} miliar`);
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

/**
 * Membaca angka dari input pengguna Indonesia, sama di semua kolom:
 * - Koma adalah desimal, titik pemisah ribuan: "1.250,5" menjadi 1250,5, dan "2,5" menjadi 2,5.
 * - Tanpa koma, titik yang diikuti tepat tiga angka adalah pemisah ribuan: "5.000" menjadi 5000,
 *   "1.500.000" menjadi 1500000. Titik lain tetap desimal: "1.5" menjadi 1,5.
 * Dulu "5.000" dibaca 5, sehingga diskon, harga, atau stok bisa tercatat seribu kali lebih kecil.
 */
export function parseDecimalInput(raw: string): number {
  const cleaned = (raw || '').replace(/[^\d.,-]/g, '');
  if (!cleaned) return 0;
  const normalized = cleaned.includes(',')
    ? cleaned.replace(/\./g, '').replace(',', '.')
    : /^-?\d{1,3}(\.\d{3})+$/.test(cleaned)
    ? cleaned.replace(/\./g, '')
    : cleaned;
  const n = parseFloat(normalized);
  return Number.isFinite(n) ? n : 0;
}

export function makeUid(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now()}-${rand}`;
}

/**
 * Nomor nota: INV-YYYYMMDD-001. Bila HP punya kode (A, B, ...), kode ditaruh sebelum urutan:
 * INV-YYYYMMDD-A001, supaya beberapa HP dalam satu usaha tidak pernah membuat nomor yang sama.
 */
export function makeInvoiceNo(seq: number, d = new Date(), deviceCode = ''): string {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `INV-${yyyy}${mm}${dd}-${deviceCode}${String(seq).padStart(3, '0')}`;
}

/** Nomor WhatsApp untuk tautan wa.me: hanya angka, awalan 0 diganti 62. */
export function normalizeWaPhone(raw?: string): string {
  const digits = (raw || '').replace(/\D/g, '');
  return digits.startsWith('0') ? `62${digits.slice(1)}` : digits;
}

/** Kode HP yang sah: satu atau dua huruf besar. Kosong berarti satu HP saja. */
export function cleanDeviceCode(code: string | null | undefined): string {
  const c = (code || '').trim().toUpperCase();
  return /^[A-Z]{1,2}$/.test(c) ? c : '';
}

/**
 * Urutan nota berikutnya untuk satu hari dan satu kode HP: nomor terbesar yang sudah ada
 * ditambah satu. Nota HP lain (kode berbeda) tidak ikut dihitung.
 */
export function nextInvoiceSeq(invoiceNumbers: readonly string[], datePart: string, deviceCode: string, lastIssued = 0): number {
  const max = invoiceNumbers.reduce((acc, no) => {
    const m = no.match(/^[A-Z]+-(\d{8})-([A-Z]{0,2})(\d+)$/);
    return m && m[1] === datePart && m[2] === deviceCode ? Math.max(acc, parseInt(m[3], 10)) : acc;
  }, 0);
  return Math.max(max, lastIssued) + 1;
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
      return 'Bayar Nanti (Kasbon)';
  }
}

export function labelKategoriKas(cat: CashCategory): string {
  const map: Record<CashCategory, string> = {
    penjualan_kasir: 'Penjualan Kasir',
    pelunasan_piutang: 'Pelunasan Piutang',
    belanja_bahan_baku: 'Belanja Bahan',
    sewa_dan_bazar: 'Sewa Tempat',
    transport_logistik: 'Transport dan Pengiriman',
    bagi_hasil_anggota: 'Pencairan Bagi Hasil Petugas',
    bagi_hasil_acara: 'Bagi Hasil Acara',
    listrik_internet_air: 'Listrik, Air, dan Internet',
    gaji_karyawan: 'Gaji Karyawan',
    selisih_kas: 'Selisih Kas Laci',
    prive_pemilik: 'Ambil Uang untuk Pribadi (Prive)',
    kemasan_umum: 'Perlengkapan dan Kemasan Umum',
    belanja_harian: 'Belanja Bahan Harian',
    perbaikan_alat: 'Perbaikan dan Perawatan Alat',
    pembelian_alat_aset: 'Pembelian Alat Usaha',
    modal_dan_hibah: 'Setoran Modal Pemilik',
    hibah_bantuan: 'Hibah atau Bantuan',
    pinjaman_masuk: 'Terima Pinjaman',
    cicilan_pinjaman: 'Bayar Pokok Pinjaman',
    bunga_pinjaman: 'Bunga Pinjaman',
    pembayaran_utang_supplier: 'Pembayaran Utang ke Pemasok',
    transfer_antar_dompet: 'Pindah Saldo Antar Dompet',
    lainnya: 'Lainnya',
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
    // Bahan olahan (mis. Espresso) dihitung dari harga bahan dasarnya.
    const unitCost = mat ? unitCostOfMaterial(mat.id, materials) : 0;
    const exactCost = ing.amount * unitCost;
    // Dijumlah tanpa pembulatan per baris agar bahan murah per gram tidak hilang jadi Rp 0.
    batchMaterialCost += exactCost;
    return {
      rawMaterialId: ing.rawMaterialId,
      name: mat ? mat.name : ing.rawMaterialName,
      amount: ing.amount,
      unit: mat ? mat.recipeUnit : ing.recipeUnit,
      cost: Math.round(exactCost),
    };
  });

  const portions = Math.max(1, recipe.yieldPortions || 1);
  const hppPerPortion = Math.round(batchMaterialCost / portions + (recipe.overheadPerPortion || 0));
  return { batchMaterialCost: Math.round(batchMaterialCost), hppPerPortion, lineCosts };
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

  // Jasa murni tanpa bahan baku (mis. pijat, servis): HPP bahan Rp 0 adalah kondisi lengkap & sah,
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
      advisoryNote: `Jasa tanpa bahan (modal bahan Rp 0). Pembagian biaya utama dicatat lewat Bagi Hasil Petugas (${item.operatorSharePercent}%) dan biaya perlengkapan umum di Buku Kas.`,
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
          ? `Modal (HPP) belum diaktifkan, namun dari takaran resep terhitung sekitar ${formatRp(recipeCalc)}/porsi.`
          : 'Modal (HPP) belum diisi (Rp 0). Produk tetap dapat dijual normal dengan harga perkiraan.',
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
    advisoryNote = `Perhatian: Harga jual (${formatRp(item.sellingPrice)}) di bawah modal (${formatRp(effectiveHpp)}). Saran harga minimal ${formatRp(recommendedMinPrice)}.`;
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
