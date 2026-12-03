import { formatRp } from './formatters';

/**
 * Panduan harga jual untuk yang baru belajar usaha.
 * Semua masukan dalam rupiah dan jumlah biasa; tidak ada istilah markup atau margin.
 */

export interface PriceGuideInput {
  /** Belanja bahan untuk sekali buat. */
  batchCost: number;
  /** Jadi berapa satuan dari sekali buat. */
  batchYield: number;
  /** Kemasan per satuan (plastik, kertas, cup). */
  packagingPerUnit: number;
  /** Biaya lain sebulan: sewa, listrik, gas, gaji, termasuk gaji sendiri. */
  monthlyCosts: number;
  /** Perkiraan laku berapa satuan sebulan. */
  monthlyUnits: number;
  /** Target untung: rupiah per satuan, atau persen dari harga jual. */
  profitMode: 'rupiah' | 'persen';
  profitValue: number;
  /** Harga di tempat lain, 0 bila tidak tahu. */
  marketPrice: number;
}

export interface PriceGuideResult {
  materialPerUnit: number;
  overheadPerUnit: number;
  fullCost: number;
  suggested: number;
  thin: number;
  safe: number;
  lines: string[];
  warnings: string[];
}

const roundUp500 = (v: number) => Math.ceil(v / 500) * 500;
const fromMargin = (cost: number, pct: number) => cost / (1 - Math.min(0.9, Math.max(0, pct)));

export function computePriceGuide(i: PriceGuideInput, unit = 'satuan'): PriceGuideResult | null {
  if (i.batchCost <= 0 || i.batchYield <= 0) return null;
  const materialPerUnit = i.batchCost / i.batchYield + Math.max(0, i.packagingPerUnit);
  const overheadPerUnit = i.monthlyCosts > 0 && i.monthlyUnits > 0 ? i.monthlyCosts / i.monthlyUnits : 0;
  const fullCost = materialPerUnit + overheadPerUnit;
  const target =
    i.profitMode === 'rupiah' ? fullCost + Math.max(0, i.profitValue) : fromMargin(fullCost, i.profitValue / 100);
  const suggested = roundUp500(target);
  const thin = roundUp500(fromMargin(fullCost, 0.1));
  const safe = roundUp500(Math.max(suggested, fromMargin(fullCost, 0.35)));
  const profitAt = (p: number) => p - fullCost;

  const lines = [
    `Modal bahan dan kemasan per ${unit}: ${formatRp(Math.round(materialPerUnit))}. Dari belanja ${formatRp(i.batchCost)} dibagi ${i.batchYield} ${unit}${i.packagingPerUnit > 0 ? `, ditambah kemasan ${formatRp(i.packagingPerUnit)}` : ''}.`,
    overheadPerUnit > 0
      ? `Bagian biaya lain per ${unit}: ${formatRp(Math.round(overheadPerUnit))}. Dari biaya bulanan ${formatRp(i.monthlyCosts)} dibagi perkiraan laku ${i.monthlyUnits} ${unit} sebulan.`
      : `Biaya lain belum diisi, jadi harga di bawah hanya menutup bahan dan kemasan.`,
    `Modal penuh per ${unit}: ${formatRp(Math.round(fullCost))}. Di bawah harga ini setiap penjualan rugi.`,
    `Harga saran: ${formatRp(suggested)}, untung ${formatRp(Math.round(profitAt(suggested)))} per ${unit}.`,
    `Harga tipis: ${formatRp(thin)}, untung ${formatRp(Math.round(profitAt(thin)))}. Cocok untuk promo singkat, tidak untuk selamanya.`,
    `Harga aman: ${formatRp(safe)}, untung ${formatRp(Math.round(profitAt(safe)))}. Memberi ruang bila harga bahan naik.`,
  ];
  if (i.profitMode === 'persen') {
    lines.push(
      `Untung ${i.profitValue} persen dari harga jual berarti dari setiap Rp10.000 yang dibayar pembeli, ${formatRp(Math.round(i.profitValue * 100))} adalah untung. Ini berbeda dengan menaikkan modal ${i.profitValue} persen, yang hasilnya lebih kecil.`
    );
  }

  const warnings: string[] = [];
  if (i.marketPrice > 0) {
    if (i.marketPrice < fullCost) {
      warnings.push(
        `Harga di tempat lain ${formatRp(i.marketPrice)} lebih rendah dari modal penuh Anda. Coba cari bahan lebih murah, sesuaikan ukuran, atau jual lebih banyak supaya bagian biaya lain per ${unit} turun. Jangan ikut harga itu sebelum modalnya turun.`
      );
    } else if (i.marketPrice < suggested) {
      warnings.push(
        `Harga di tempat lain ${formatRp(i.marketPrice)} lebih rendah dari harga saran. Bila ikut harga itu, untungnya ${formatRp(Math.round(i.marketPrice - fullCost))} per ${unit}. Bisa dipakai bila Anda punya kelebihan lain, misalnya rasa atau pelayanan.`
      );
    } else {
      lines.push(
        `Harga di tempat lain ${formatRp(i.marketPrice)}, lebih tinggi dari harga saran. Anda bisa menjual sampai sekitar harga itu.`
      );
    }
  }
  if (i.monthlyCosts <= 0) {
    warnings.push('Ingat gaji Anda sendiri, gas, listrik, dan sewa. Banyak usaha baru lupa menghitungnya lalu heran kenapa uangnya tidak bertambah.');
  }
  return { materialPerUnit, overheadPerUnit, fullCost, suggested, thin, safe, lines, warnings };
}
