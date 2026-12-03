import { CashCategory, CatalogMenuItem, KmhAppState, OverheadSettings } from '../types/models';
import { depreciationInPeriod, expenseInPeriod, isActiveSale } from './accounting';
import { labelKategoriKas, resolveMenuItemHppAndRecommendation } from './formatters';
import { isDelivered, recognitionDate } from './ledgerOps';

/**
 * Biaya lain (overhead): biaya yang tidak menempel ke satu menu, misalnya sewa, listrik,
 * gaji, dan penyusutan alat. PeKa menghitungnya dari catatan, bukan dari isian bebas,
 * lalu membaginya ke setiap menu untuk menentukan harga dan titik impas.
 *
 * Laporan untung rugi tidak memakai angka ini: biaya-biaya itu sudah tercatat sebagai
 * beban di sana, jadi memasukkannya lagi ke modal per porsi akan menghitungnya dua kali.
 */

const DAY = 86_400_000;
export const WINDOW_DAYS = 30;
/** Di bawah ini datanya dianggap belum cukup dan hasilnya ditandai perkiraan sementara. */
export const MIN_RELIABLE_DAYS = 14;
/** Target untung bersih untuk saran harga. */
export const TARGET_NET_MARGIN = 0.2;

/** Kategori uang keluar yang termasuk biaya lain. */
export const OVERHEAD_CATEGORIES: CashCategory[] = [
  'sewa_dan_bazar',
  'listrik_internet_air',
  'gaji_karyawan',
  'transport_logistik',
  'kemasan_umum',
  'bunga_pinjaman',
  'lainnya',
];
// Tidak termasuk: belanja bahan (sudah masuk modal bahan), beli alat (masuk lewat penyusutan),
// bagi hasil (sudah dihitung per transaksi), bayar utang dan pindah saldo (bukan biaya).

export type AllocationMethod = 'otomatis' | 'harga' | 'rata';

export interface OverheadSource {
  key: string;
  label: string;
  amount: number;
  from: 'catatan' | 'jawaban' | 'aset';
}

export interface ItemCost {
  itemId: string;
  name: string;
  unitLabel: string;
  price: number;
  basis: 'harga' | 'durasi' | 'rata';
  /** Modal bahan per porsi; null bila belum diisi. */
  materialCost: number | null;
  overheadPerUnit: number;
  shareAmount: number;
  fullCost: number | null;
  netProfit: number | null;
  suggestedPrice: number | null;
  soldPerMonth: number;
}

export interface OverheadResult {
  sources: OverheadSource[];
  totalMonthly: number;
  /** Penjualan disetarakan ke sebulan. */
  revenueMonthly: number;
  unitsMonthly: number;
  /** Bagian setiap rupiah penjualan yang habis untuk biaya lain (0 sampai 1). */
  overheadRate: number;
  daysOfData: number;
  provisional: boolean;
  /** Omzet sebulan yang dibutuhkan supaya semua biaya tertutup. */
  breakEvenRevenueMonthly: number | null;
  breakEvenUnitsPerDay: number | null;
  method: AllocationMethod;
  items: ItemCost[];
  warnings: string[];
  /** Biaya lain per menit kerja jasa berwaktu (cara otomatis), dan per porsi (cara rata). */
  perMinute: number;
  perUnitFlat: number;
  salaryRecorded: boolean;
  /** Kategori biaya umum yang belum tercatat 30 hari terakhir dan belum dijawab. */
  missing: ('sewa' | 'utilitas')[];
}

function round(v: number, step = 1): number {
  return Math.round(v / step) * step;
}

function isDurationService(c: CatalogMenuItem): boolean {
  return c.kind === 'jasa_layanan' && (c.durationMinutes || 0) > 0;
}

export function computeOverhead(state: KmhAppState, now = Date.now(), settings: OverheadSettings = state.overheadSettings || {}): OverheadResult {
  const from = now - WINDOW_DAYS * DAY;
  const fromIso = new Date(from).toISOString();
  const toIso = new Date(now).toISOString();
  const inWindow = (iso: string) => {
    const t = new Date(iso).getTime();
    return t >= from && t <= now;
  };

  // 1. Biaya dari catatan uang keluar 30 hari terakhir (apa adanya, tanpa dikalikan:
  //    tagihan bulanan seperti sewa dibayar sekali sebulan).
  const byCat = new Map<CashCategory, number>();
  // Sewa setahun yang dibayar di muka hanya dihitung bagian 30 hari ini.
  state.cashLedger
    .filter((l) => l.direction === 'out' && OVERHEAD_CATEGORIES.includes(l.category))
    .forEach((l) => {
      const part = expenseInPeriod(l, fromIso, toIso);
      if (part > 0) byCat.set(l.category, (byCat.get(l.category) || 0) + part);
    });
  const sources: OverheadSource[] = [];
  OVERHEAD_CATEGORIES.forEach((cat) => {
    const amount = byCat.get(cat) || 0;
    if (amount > 0) sources.push({ key: cat, label: labelKategoriKas(cat), amount, from: 'catatan' });
  });

  // 2. Penyusutan alat selama 30 hari
  const dep = (state.fixedAssets || []).reduce((a, asset) => a + depreciationInPeriod(asset, fromIso, toIso), 0);
  if (dep > 0) sources.push({ key: 'penyusutan', label: 'Penyusutan alat', amount: dep, from: 'aset' });

  // 3. Jawaban pengguna untuk biaya yang belum tercatat
  const extra = settings.extraMonthly || {};
  const missing: ('sewa' | 'utilitas')[] = [];
  /** Gaji hanya ditanyakan bila belum ada catatan gaji 30 hari terakhir. */
  const salaryRecorded = Boolean(byCat.get('gaji_karyawan'));
  if (!byCat.get('sewa_dan_bazar')) {
    if (extra.sewa !== undefined) {
      if (extra.sewa > 0) sources.push({ key: 'x-sewa', label: 'Sewa tempat (jawaban Anda)', amount: extra.sewa, from: 'jawaban' });
    } else missing.push('sewa');
  }
  if (!byCat.get('listrik_internet_air')) {
    if (extra.utilitas !== undefined) {
      if (extra.utilitas > 0) sources.push({ key: 'x-utilitas', label: 'Listrik, air, dan internet (jawaban Anda)', amount: extra.utilitas, from: 'jawaban' });
    } else missing.push('utilitas');
  }
  if (!salaryRecorded && (extra.gaji || 0) > 0) sources.push({ key: 'x-gaji', label: 'Gaji karyawan (jawaban Anda)', amount: extra.gaji as number, from: 'jawaban' });
  if ((extra.lainnya || 0) > 0) sources.push({ key: 'x-lainnya', label: 'Biaya rutin lain (jawaban Anda)', amount: extra.lainnya as number, from: 'jawaban' });
  if ((settings.ownerWageMonthly || 0) > 0) {
    sources.push({ key: 'upah-pemilik', label: 'Upah pemilik', amount: settings.ownerWageMonthly as number, from: 'jawaban' });
  }
  const totalMonthly = sources.reduce((a, s) => a + s.amount, 0);

  // 4. Penjualan 30 hari terakhir, disetarakan ke sebulan
  const sales = state.sales.filter((s) => isActiveSale(s) && isDelivered(s) && inWindow(recognitionDate(s)));
  const earliest = sales.reduce((m, s) => Math.min(m, new Date(recognitionDate(s)).getTime()), now);
  const daysOfData = sales.length ? Math.max(1, Math.min(WINDOW_DAYS, Math.ceil((now - earliest) / DAY))) : 0;
  const scale = daysOfData ? WINDOW_DAYS / daysOfData : 0;
  const soldQty = new Map<string, number>();
  let revenue = 0;
  let variableCost = 0;
  sales.forEach((s) => {
    revenue += s.totalAmount;
    variableCost += s.totalHpp + s.totalOperatorShare;
    s.lines.forEach((l) => soldQty.set(l.catalogItemId, (soldQty.get(l.catalogItemId) || 0) + l.quantity));
  });
  const units = Array.from(soldQty.values()).reduce((a, b) => a + b, 0);
  const revenueMonthly = round(revenue * scale);
  const unitsMonthly = round(units * scale);
  const overheadRate = revenueMonthly > 0 ? totalMonthly / revenueMonthly : 0;

  // 5. Pembagian ke tiap menu
  const method: AllocationMethod = settings.method || 'otomatis';
  const catalog = state.catalog;
  let perMinute = 0;
  if (method === 'otomatis') {
    const timed = catalog.filter(isDurationService);
    const timedRevenue = timed.reduce((a, c) => a + (soldQty.get(c.id) || 0) * c.sellingPrice, 0) * scale;
    const minutes = timed.reduce((a, c) => a + (soldQty.get(c.id) || 0) * (c.durationMinutes || 0), 0) * scale;
    // Bagian biaya untuk jasa berwaktu sebanding omzetnya, lalu dibagi per menit kerja
    if (minutes > 0 && revenueMonthly > 0) perMinute = (totalMonthly * (timedRevenue / revenueMonthly)) / minutes;
  }
  const perUnitFlat = unitsMonthly > 0 ? totalMonthly / unitsMonthly : 0;

  const items: ItemCost[] = catalog
    .filter((c) => c.active)
    .map((c) => {
      const hpp = resolveMenuItemHppAndRecommendation(c, state.recipes, state.materials);
      let basis: ItemCost['basis'] = 'harga';
      let overheadPerUnit = c.sellingPrice * overheadRate;
      if (method === 'rata') {
        basis = 'rata';
        overheadPerUnit = perUnitFlat;
      } else if (method === 'otomatis' && isDurationService(c) && perMinute > 0) {
        basis = 'durasi';
        overheadPerUnit = perMinute * (c.durationMinutes || 0);
      }
      overheadPerUnit = round(overheadPerUnit);
      const shareAmount = round((c.sellingPrice * c.operatorSharePercent) / 100);
      const materialCost = hpp.hppKnown ? hpp.effectiveHpp : null;
      const fullCost = materialCost === null ? null : materialCost + overheadPerUnit + shareAmount;
      const denom = 1 - c.operatorSharePercent / 100 - TARGET_NET_MARGIN;
      const suggestedPrice =
        materialCost === null || denom <= 0.05 ? null : Math.ceil((materialCost + overheadPerUnit) / denom / 500) * 500;
      return {
        itemId: c.id,
        name: c.name,
        unitLabel: c.unitLabel,
        price: c.sellingPrice,
        basis,
        materialCost,
        overheadPerUnit,
        shareAmount,
        fullCost,
        netProfit: fullCost === null ? null : c.sellingPrice - fullCost,
        suggestedPrice,
        soldPerMonth: round((soldQty.get(c.id) || 0) * scale),
      };
    });

  // 6. Titik impas: omzet yang menutup biaya lain setelah modal bahan dan bagi hasil
  const contribution = revenue > 0 ? 1 - variableCost / revenue : 0;
  const breakEvenRevenueMonthly = contribution > 0 && totalMonthly > 0 ? round(totalMonthly / contribution, 1000) : null;
  const avgPrice = units > 0 ? revenue / units : 0;
  const breakEvenUnitsPerDay =
    breakEvenRevenueMonthly !== null && avgPrice > 0 ? Math.ceil(breakEvenRevenueMonthly / avgPrice / WINDOW_DAYS) : null;

  const warnings: string[] = [];
  if (!sales.length) warnings.push('Belum ada penjualan 30 hari terakhir, jadi biaya belum bisa dibagi ke menu.');
  else if (daysOfData < MIN_RELIABLE_DAYS)
    warnings.push(`Catatan penjualan baru ${daysOfData} hari. Hasil ini perkiraan sementara dan makin tepat setelah dua minggu.`);
  if (revenueMonthly > 0 && overheadRate > 0.4 && totalMonthly <= revenueMonthly)
    warnings.push(
      `Biaya lain sudah ${Math.round(overheadRate * 100)} persen dari omzet. Menaikkan harga saja tidak cukup: penjualan perlu bertambah, atau biaya tetap perlu ditekan.`
    );
  if (revenueMonthly > 0 && totalMonthly > revenueMonthly)
    warnings.push('Biaya lain lebih besar dari omzet sebulan. Periksa lagi jawaban Anda, atau usaha ini sedang rugi.');
  if (sales.some((s) => s.lines.some((l) => !l.hppKnown)))
    warnings.push('Ada menu terjual yang modal bahannya belum diisi. Titik impas dan untung jadi terlihat lebih baik dari sebenarnya.');
  if (revenue > 0 && contribution <= 0)
    warnings.push('Modal bahan dan bagi hasil sudah menghabiskan seluruh penjualan, jadi tidak ada sisa untuk menutup biaya lain.');

  return {
    sources,
    totalMonthly,
    revenueMonthly,
    unitsMonthly,
    overheadRate,
    daysOfData,
    provisional: daysOfData < MIN_RELIABLE_DAYS,
    breakEvenRevenueMonthly,
    breakEvenUnitsPerDay,
    method,
    items,
    warnings,
    missing,
    perMinute,
    perUnitFlat,
    salaryRecorded,
  };
}

/** Perkiraan biaya lain per porsi untuk menu yang sedang diubah (belum tersimpan). */
export function estimateOverheadForItem(
  r: OverheadResult,
  item: { sellingPrice: number; kind: CatalogMenuItem['kind']; durationMinutes?: number }
): number {
  if (r.method === 'rata') return round(r.perUnitFlat);
  if (r.method === 'otomatis' && item.kind === 'jasa_layanan' && (item.durationMinutes || 0) > 0 && r.perMinute > 0)
    return round(r.perMinute * (item.durationMinutes as number));
  return round(item.sellingPrice * r.overheadRate);
}

/** Pemeriksaan kewajaran jawaban sebelum disimpan. Mengembalikan pesan galat atau null. */
export function checkMonthlyAnswer(value: number, label: string, revenueMonthly: number): string | null {
  if (!Number.isFinite(value) || value < 0) return `${label} tidak boleh minus.`;
  if (value > 0 && value < 1000) return `${label} terlalu kecil. Isi dalam rupiah per bulan, mis. 750000.`;
  if (revenueMonthly > 0 && value > revenueMonthly * 3)
    return `${label} lebih dari tiga kali omzet sebulan. Periksa lagi angkanya.`;
  return null;
}
