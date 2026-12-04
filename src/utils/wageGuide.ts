import { PROVINCE_WAGE_DATA, ProvinceWageData } from '../data/bpsWageData';
import { formatRp } from './formatters';

/**
 * Saran gaji karyawan untuk usaha mikro dan kecil.
 *
 * Usaha mikro dan kecil tidak wajib membayar upah minimum (UMP atau UMK). Upah disepakati bersama,
 * dengan batas bawah menurut PP 36 Tahun 2021 Pasal 36: paling sedikit 50 persen dari rata-rata
 * konsumsi masyarakat provinsi, dan paling sedikit 25 persen di atas garis kemiskinan provinsi.
 * Aplikasi memakai angka per kapita BPS. Untuk kerja kurang dari 8 jam sehari, batas dihitung sebanding.
 */

export interface WageGuideInput {
  provinceId: string;
  area: 'kota' | 'desa';
  daysPerMonth: number;
  hoursPerDay: number;
  /** Perkiraan penjualan per hari biasa. 0 bila belum tahu. */
  dailyRevenue: number;
  /** Modal bahan dan barang per hari biasa. */
  dailyGoodsCost: number;
  /** Biaya lain per hari: sewa, listrik, gas (tanpa gaji). */
  dailyOtherCosts: number;
  /** Barang terjual per hari biasa, untuk bonus per barang. 0 bila tidak dihitung. */
  dailyUnits: number;
}

export interface WageOption {
  id: 'harian' | 'persen' | 'gabungan';
  title: string;
  summary: string;
  detail: string;
  /** Perkiraan gaji sebulan pada hari biasa. */
  monthly: number;
  /** Gaji sebulan ditambah cadangan THR (seperduabelas), untuk Biaya Lain. */
  monthlyWithThr: number;
}

export interface WageGuideResult {
  province: ProvinceWageData;
  floorMonthly: number;
  floorDaily: number;
  decentMonthly: number;
  decentDaily: number;
  lines: string[];
  options: WageOption[];
  warnings: string[];
}

const up1000 = (v: number) => Math.ceil(v / 1000) * 1000;
const up100 = (v: number) => Math.ceil(v / 100) * 100;

export function findProvince(id: string): ProvinceWageData | undefined {
  return PROVINCE_WAGE_DATA.find((p) => p.id === id);
}

export function computeWageGuide(i: WageGuideInput): WageGuideResult | null {
  const province = findProvince(i.provinceId);
  if (!province) return null;
  const days = Math.min(31, Math.max(1, i.daysPerMonth || 26));
  const hourFactor = Math.min(1, Math.max(0.1, (i.hoursPerDay || 8) / 8));
  const poverty = i.area === 'desa' && province.povertyRural > 0 ? province.povertyRural : province.povertyCity;

  const legalFloor = Math.max(0.5 * province.consumption, 1.25 * poverty);
  const floorMonthly = up1000(legalFloor * hourFactor);
  const floorDaily = up1000(floorMonthly / days);
  const decentMonthly = up1000(province.consumption * hourFactor);
  const decentDaily = up1000(decentMonthly / days);

  const lines = [
    `Batas bawah di ${province.name}${i.area === 'desa' ? ' daerah desa' : ''}: ${formatRp(floorMonthly)} sebulan, atau ${formatRp(floorDaily)} per hari kerja untuk ${days} hari.`,
    `Gaji layak, setara rata-rata pengeluaran satu orang di ${province.name}: ${formatRp(decentMonthly)} sebulan, atau ${formatRp(decentDaily)} per hari.`,
  ];
  if (hourFactor < 1) {
    lines.push(`Karena kerja ${i.hoursPerDay} jam sehari, angka di atas sudah dihitung sebanding dengan kerja penuh 8 jam.`);
  }

  const options: WageOption[] = [];
  const warnings: string[] = [];
  const profitBeforeWage = i.dailyRevenue - i.dailyGoodsCost - i.dailyOtherCosts;

  if (i.dailyRevenue <= 0) {
    warnings.push('Isi perkiraan penjualan dan modal per hari untuk melihat gaji yang sanggup dibayar usaha ini.');
    return { province, floorMonthly, floorDaily, decentMonthly, decentDaily, lines, options, warnings };
  }

  lines.push(
    `Untung per hari sebelum gaji: ${formatRp(profitBeforeWage)}. Dari penjualan ${formatRp(i.dailyRevenue)} dikurangi modal ${formatRp(i.dailyGoodsCost)}${i.dailyOtherCosts > 0 ? ` dan biaya lain ${formatRp(i.dailyOtherCosts)}` : ''}.`
  );

  if (profitBeforeWage < floorDaily) {
    warnings.push(
      `Untung per hari belum cukup untuk membayar batas bawah ${formatRp(floorDaily)}. Sebelum menambah karyawan, coba naikkan penjualan atau harga, atau mulai dengan kerja paruh waktu.`
    );
  }

  // 1. Gaji harian tetap: di antara batas bawah dan gaji layak, paling banyak 40 persen dari untung sebelum gaji.
  const daily = up1000(Math.max(floorDaily, Math.min(decentDaily, 0.4 * Math.max(0, profitBeforeWage))));
  const ownerLeft = profitBeforeWage - daily;
  options.push({
    id: 'harian',
    title: 'Gaji harian tetap',
    summary: `${formatRp(daily)} per hari, sekitar ${formatRp(daily * days)} sebulan.`,
    monthly: daily * days,
    monthlyWithThr: up1000((daily * days * 13) / 12),
    detail: `Paling aman bagi karyawan karena jumlahnya pasti, ramai atau sepi. Sisa untung untuk Anda sekitar ${formatRp(ownerLeft)} per hari.${ownerLeft < daily ? ' Sisa untuk Anda lebih kecil dari gaji karyawan, jadi pastikan penjualan bisa naik.' : ''}`,
  });

  // 2. Persen dari penjualan: hari biasa setara batas bawah, dibatasi 5 sampai 30 persen.
  const pct = Math.min(30, Math.max(5, Math.ceil((floorDaily / i.dailyRevenue) * 100)));
  const pctAmount = up100((i.dailyRevenue * pct) / 100);
  options.push({
    id: 'persen',
    title: 'Persen dari penjualan',
    summary: `${pct} persen dari penjualan, sekitar ${formatRp(pctAmount)} pada hari biasa.`,
    monthly: pctAmount * days,
    monthlyWithThr: up1000((pctAmount * days * 13) / 12),
    detail: `Untung rugi ditanggung bersama: hari ramai karyawan dapat lebih, hari sepi lebih sedikit. Supaya adil, sepakati jaminan paling sedikit ${formatRp(floorDaily)} per hari.`,
  });

  // 3. Gabungan: gaji pokok 70 persen batas bawah, ditambah bonus bila penjualan lewat target.
  const base = up1000(floorDaily * 0.7);
  const bonusDetail =
    i.dailyUnits > 0
      ? `bonus ${formatRp(up100((i.dailyRevenue / i.dailyUnits) * 0.1))} untuk setiap barang di atas ${Math.round(i.dailyUnits)} barang sehari`
      : `bonus 10 persen dari penjualan di atas ${formatRp(i.dailyRevenue)} sehari`;
  options.push({
    id: 'gabungan',
    title: 'Gaji pokok ditambah bonus',
    summary: `${formatRp(base)} per hari, ditambah ${bonusDetail}.`,
    monthly: Math.max(base, floorDaily) * days,
    monthlyWithThr: up1000((Math.max(base, floorDaily) * days * 13) / 12),
    detail: `Karyawan punya pegangan tetap, dan ikut semangat saat ramai. Pastikan pada hari biasa totalnya tidak di bawah batas bawah ${formatRp(floorDaily)}.`,
  });

  warnings.push(
    'THR wajib dibayar bila karyawan sudah bekerja paling sedikit satu bulan terus-menerus: satu bulan gaji untuk masa kerja 12 bulan atau lebih, dan sebanding bila kurang. Supaya tidak berat menjelang hari raya, sisihkan seperduabelas gaji setiap bulan. Tombol Pakai di setiap pilihan sudah menghitung cadangan ini.'
  );
  warnings.push('Gaji yang disepakati dicatat di Buku Kas sebagai Gaji Karyawan, supaya modal penuh tiap barang ikut menghitungnya. Hitung juga gaji Anda sendiri di Hitung Biaya Lain.');
  return { province, floorMonthly, floorDaily, decentMonthly, decentDaily, lines, options, warnings };
}
