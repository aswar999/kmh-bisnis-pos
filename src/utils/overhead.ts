import { CashCategory, CatalogMenuItem, KmhAppState, OverheadSettings, lineBaseQty } from '../types/models';
import { depreciationInPeriod, expenseInPeriod, expenseLedger, isActiveSale } from './accounting';
import { formatRp, labelKategoriKas, resolveMenuItemHppAndRecommendation } from './formatters';
import { isDelivered, recognitionDate } from './ledgerOps';
import { placeKind } from './eventShare';

/**
 * Biaya lain (overhead): biaya yang tidak menempel ke satu produk, misalnya sewa, listrik,
 * gaji, dan penyusutan alat. PeKa menghitungnya dari catatan, bukan dari isian bebas,
 * lalu membaginya ke setiap produk untuk menentukan harga dan titik impas.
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
  'perbaikan_alat',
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
  return (
    c.kind === 'jasa_layanan' &&
    ((c.durationMinutes || 0) > 0 || Boolean(c.optionGroups?.some((g) => g.options.some((o) => (o.durationMinutes || 0) > 0))))
  );
}

/** Lama kerja satu satuan baris: dari pilihan (mis. pijat 90 menit) bila ada, selain itu dari produk. */
export function lineMinutes(item: CatalogMenuItem | undefined, options: { group: string; name: string }[] | undefined): number {
  for (const o of options || []) {
    const opt = item?.optionGroups?.find((g) => g.name === o.group)?.options.find((x) => x.name === o.name);
    if ((opt?.durationMinutes || 0) > 0) return opt!.durationMinutes as number;
  }
  return item?.durationMinutes || 0;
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
  expenseLedger(state)
    // Biaya yang ditandai untuk acara ditanggung acara itu (lihat Bagi Hasil Acara), bukan biaya bulanan.
    .filter(
      (l) =>
        l.direction === 'out' &&
        !l.oneOff &&
        OVERHEAD_CATEGORIES.includes(l.category) &&
        !(l.eventName && placeKind(state, l.eventName) === 'acara')
    )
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

  // 4. Penjualan 30 hari terakhir, disetarakan ke sebulan. Hanya hari yang sudah selesai:
  //    hari ini belum selesai, dan hari pertama mencatat biasanya hanya sebagian hari.
  const startOfDay = (t: number) => {
    const d = new Date(t);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  };
  const timeOf = (s: (typeof state.sales)[number]) => new Date(recognitionDate(s)).getTime();
  const windowSales = state.sales.filter((s) => isActiveSale(s) && isDelivered(s) && inWindow(recognitionDate(s)));
  const today = startOfDay(now);
  const finished = windowSales.filter((s) => timeOf(s) < today);
  const onlyToday = windowSales.length > 0 && finished.length === 0;
  let sales = onlyToday ? windowSales : finished;
  let startT = from;
  const firstSale = sales.reduce((m, s) => Math.min(m, timeOf(s)), now);
  const firstDay = startOfDay(firstSale);
  if (!onlyToday && firstDay > from) {
    // Mulai mencatat di tengah jendela 30 hari: lewati hari pertama bila ada hari lain
    const later = sales.filter((s) => timeOf(s) >= firstDay + DAY);
    if (later.length) {
      sales = later;
      startT = firstDay + DAY;
    } else startT = firstDay;
  }
  const endT = onlyToday ? now : today;
  const daysOfData = !sales.length
    ? 0
    : onlyToday
    ? 1
    : Math.max(1, Math.min(WINDOW_DAYS, Math.round((endT - Math.max(startT, from)) / DAY)));
  const scale = daysOfData ? WINDOW_DAYS / daysOfData : 0;
  const soldQty = new Map<string, number>();
  // Untuk jasa berwaktu: menit kerja dan penjualan sungguhan per produk, termasuk pilihan durasi.
  const soldMinutes = new Map<string, number>();
  const soldRevenue = new Map<string, number>();
  let revenue = 0;
  let variableCost = 0;
  sales.forEach((s) => {
    revenue += s.totalAmount;
    variableCost += s.totalHpp + s.totalOperatorShare;
    s.lines.forEach((l) => {
      // Jatah gratis karyawan bukan penjualan, jadi tidak ikut menanggung biaya lain.
      if (!l.staffFree) {
        soldQty.set(l.catalogItemId, (soldQty.get(l.catalogItemId) || 0) + lineBaseQty(l));
        const item = state.catalog.find((c) => c.id === l.catalogItemId);
        soldMinutes.set(l.catalogItemId, (soldMinutes.get(l.catalogItemId) || 0) + lineBaseQty(l) * lineMinutes(item, l.options));
        soldRevenue.set(l.catalogItemId, (soldRevenue.get(l.catalogItemId) || 0) + l.unitPrice * l.quantity);
      }
    });
  });
  const units = Array.from(soldQty.values()).reduce((a, b) => a + b, 0);
  const revenueMonthly = round(revenue * scale);
  const unitsMonthly = round(units * scale);
  const overheadRate = revenueMonthly > 0 ? totalMonthly / revenueMonthly : 0;

  // 5. Pembagian ke tiap produk
  const method: AllocationMethod = settings.method || 'otomatis';
  const catalog = state.catalog;
  let perMinute = 0;
  if (method === 'otomatis') {
    const timed = catalog.filter(isDurationService);
    const timedRevenue = timed.reduce((a, c) => a + (soldRevenue.get(c.id) || 0), 0) * scale;
    const minutes = timed.reduce((a, c) => a + (soldMinutes.get(c.id) || 0), 0) * scale;
    // Bagian biaya untuk jasa berwaktu sebanding omzetnya, lalu dibagi per menit kerja
    if (minutes > 0 && revenueMonthly > 0) perMinute = (totalMonthly * (timedRevenue / revenueMonthly)) / minutes;
  }
  const perUnitFlat = unitsMonthly > 0 ? totalMonthly / unitsMonthly : 0;

  const items: ItemCost[] = catalog
    // Biaya lain (ongkos jalan, ongkos kirim) bukan produk: tidak perlu saran harga dan biaya umum.
    .filter((c) => c.active && !c.feeItem)
    .map((c) => {
      const hpp = resolveMenuItemHppAndRecommendation(c, state.recipes, state.materials);
      let basis: ItemCost['basis'] = 'harga';
      let overheadPerUnit = c.sellingPrice * overheadRate;
      if (method === 'rata') {
        basis = 'rata';
        overheadPerUnit = perUnitFlat;
      } else if (method === 'otomatis' && isDurationService(c) && perMinute > 0) {
        basis = 'durasi';
        // Rata-rata menit per satuan yang terjual (mis. campuran 60 dan 90 menit), atau lama kerja produk.
        const sold = soldQty.get(c.id) || 0;
        const avgMinutes = sold > 0 ? (soldMinutes.get(c.id) || 0) / sold : c.durationMinutes || lineMinutes(c, undefined);
        overheadPerUnit = perMinute * avgMinutes;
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
  if (!sales.length) warnings.push('Belum ada penjualan 30 hari terakhir, jadi biaya belum bisa dibagi ke produk.');
  else if (onlyToday)
    warnings.push('Penjualan baru tercatat hari ini, dan hari ini belum selesai. Hasil ini perkiraan kasar dan lebih tepat mulai besok.');
  else if (daysOfData < MIN_RELIABLE_DAYS)
    warnings.push(`Catatan penjualan baru ${daysOfData} hari. Hasil ini perkiraan sementara dan makin tepat setelah dua minggu.`);
  if (revenueMonthly > 0 && overheadRate > 0.4 && totalMonthly <= revenueMonthly)
    warnings.push(
      `Biaya lain sudah ${Math.round(overheadRate * 100)} persen dari omzet. Menaikkan harga saja tidak cukup: penjualan perlu bertambah, atau biaya tetap perlu ditekan.`
    );
  if (revenueMonthly > 0 && totalMonthly > revenueMonthly)
    warnings.push('Biaya lain lebih besar dari omzet sebulan. Periksa lagi jawaban Anda, atau usaha ini sedang rugi.');
  if (sales.some((s) => s.lines.some((l) => !l.hppKnown)))
    warnings.push('Ada produk terjual yang modal bahannya belum diisi. Titik impas dan untung jadi terlihat lebih baik dari sebenarnya.');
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

/** Perkiraan biaya lain per porsi untuk produk yang sedang diubah (belum tersimpan). */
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

/** Harga terendah supaya produk ini tidak rugi setelah bahan, bagi hasil, dan biaya lain. */
export function breakEvenPrice(r: OverheadResult, c: ItemCost, sharePercent: number): number | null {
  if (c.materialCost === null) return null;
  const share = sharePercent / 100;
  const denom = c.basis === 'harga' ? 1 - share - r.overheadRate : 1 - share;
  if (denom <= 0.02) return null;
  const fixed = c.basis === 'harga' ? c.materialCost : c.materialCost + c.overheadPerUnit;
  return Math.ceil(fixed / denom / 500) * 500;
}

/**
 * Penjelasan modal penuh satu produk dalam kalimat pendek, untuk tindakan "Kenapa rugi?".
 * Urutan sama dengan cara menghitungnya, supaya pengguna bisa mengikuti dan memeriksa.
 */
export function explainItemCost(
  r: OverheadResult,
  c: ItemCost,
  item: { operatorSharePercent: number; kind: CatalogMenuItem['kind'] }
): string[] {
  const rp = (v: number) => formatRp(v >= 1_000_000 ? round(v, 1000) : Math.round(v));
  const out: string[] = [];
  out.push(`Harga jual ${formatRp(c.price)} per ${c.unitLabel}.`);
  const costLabel = item.kind === 'barang_jadi' ? 'Modal beli barang' : 'Modal bahan';
  if (c.materialCost === null) {
    out.push(`${costLabel} belum diisi, jadi modal penuh belum bisa dihitung. Isi komposisi atau modal barang di produk ini.`);
    return out;
  }
  out.push(`${costLabel} ${formatRp(c.materialCost)}.`);
  if (c.shareAmount > 0) out.push(`Bagi hasil petugas ${item.operatorSharePercent} persen: ${formatRp(c.shareAmount)}.`);
  const total = rp(r.totalMonthly);
  if (c.basis === 'durasi' && r.perMinute > 0) {
    const minutes = Math.round(c.overheadPerUnit / r.perMinute);
    out.push(
      `Bagian biaya lain ${formatRp(c.overheadPerUnit)}. Biaya lain ${total} sebulan dibagi menurut lama pengerjaan: ${formatRp(Math.round(r.perMinute))} per menit, dikali ${minutes} menit.`
    );
  } else if (c.basis === 'rata') {
    out.push(`Bagian biaya lain ${formatRp(c.overheadPerUnit)}. Biaya lain ${total} sebulan dibagi rata ke sekitar ${r.unitsMonthly} penjualan sebulan.`);
  } else {
    const pct = Math.round(r.overheadRate * 100);
    out.push(
      `Bagian biaya lain ${formatRp(c.overheadPerUnit)}. Biaya lain ${total} sebulan adalah ${pct} persen dari omzet sekitar ${rp(r.revenueMonthly)} sebulan, jadi setiap penjualan ikut menanggung ${pct} persen dari harganya.`
    );
  }
  const full = c.fullCost as number;
  const net = c.netProfit as number;
  out.push(
    net < 0
      ? `Modal penuhnya ${formatRp(full)}, jadi setiap penjualan kurang ${formatRp(-net)}.`
      : `Modal penuhnya ${formatRp(full)}, jadi setiap penjualan untung bersih ${formatRp(net)}.`
  );
  const top = [...r.sources].sort((a, b) => b.amount - a.amount).slice(0, 3);
  if (top.length) out.push(`Biaya lain terbesar: ${top.map((x) => `${x.label.toLowerCase()} ${rp(x.amount)}`).join(', ')}.`);
  if (net < 0) {
    const ways: string[] = [];
    if (r.revenueMonthly > 0 && r.totalMonthly >= r.revenueMonthly)
      out.push('Biaya lain sudah lebih besar dari seluruh omzet, jadi menaikkan harga saja tidak cukup.');
    const minPrice = breakEvenPrice(r, c, item.operatorSharePercent);
    if (minPrice) ways.push(`naikkan harga menjadi sekitar ${formatRp(minPrice)} atau lebih`);
    if (r.breakEvenRevenueMonthly && r.breakEvenRevenueMonthly > r.revenueMonthly)
      ways.push(`tambah penjualan sampai omzet sekitar ${rp(r.breakEvenRevenueMonthly)} sebulan, sekarang sekitar ${rp(r.revenueMonthly)}`);
    // Upah pemilik bukan biaya yang disarankan untuk dipotong
    const cuttable = top.find((x) => x.key !== 'upah-pemilik' && x.key !== 'penyusutan');
    if (cuttable) ways.push(`tekan biaya terbesar, yaitu ${cuttable.label.toLowerCase()}`);
    if (ways.length) {
      out.push(`Supaya tidak rugi, ${ways[0]}.`);
      ways.slice(1).forEach((w) => out.push(`Cara lain, ${w}.`));
    }
  }
  if (r.provisional)
    out.push(
      r.daysOfData <= 1
        ? 'Ini perkiraan kasar karena penjualan baru tercatat satu hari. Angkanya makin tepat setelah dua minggu.'
        : `Ini perkiraan sementara karena penjualan baru tercatat ${r.daysOfData} hari. Angkanya makin tepat setelah dua minggu.`
    );
  return out;
}
