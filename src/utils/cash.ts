/** Pecahan rupiah yang beredar: koin Rp100 sampai Rp1.000, kertas Rp1.000 sampai Rp100.000. */
export const RUPIAH_DENOMINATIONS = [100, 200, 500, 1_000, 2_000, 5_000, 10_000, 20_000, 50_000, 100_000];

/** Pecahan yang dipakai untuk membulatkan saran uang diterima. */
const ROUNDING_STEPS = [5_000, 10_000, 20_000, 50_000, 100_000];

/**
 * Saran nominal uang tunai yang mungkin diserahkan pembeli, di atas total belanja.
 * Dihitung dari pecahan yang benar-benar ada, jadi tidak muncul nominal aneh seperti
 * Rp150.000 untuk belanja Rp12.000. Contoh: 37.000 menjadi 40.000, 50.000, 100.000.
 */
export function suggestCashAmounts(total: number, max = 4): number[] {
  const t = Math.max(0, Math.round(total));
  if (t <= 0) return [];
  const set = new Set<number>();
  for (const step of ROUNDING_STEPS) {
    const v = Math.ceil(t / step) * step;
    if (v > t) set.add(v);
  }
  // Untuk belanja di atas Rp100.000, tambahkan kelipatan seratus ribu berikutnya.
  if (t >= 100_000) set.add((Math.floor(t / 100_000) + 1) * 100_000);
  return [...set].sort((a, b) => a - b).slice(0, max);
}
