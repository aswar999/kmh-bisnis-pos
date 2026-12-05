import { PackUnit, RawMaterial } from '../types/models';
import { formatAngka } from './formatters';

/**
 * Satuan bertingkat. Stok selalu disimpan dalam satuan dasar bahan (recipeUnit), jadi data lama
 * dan laporan tidak berubah. Satuan lain hanya cara menulis dan membaca jumlah:
 * - satuan baku sekeluarga (gram, ons, kg; ml, liter) dikenali otomatis,
 * - kemasan (dus, karung, pak) diisi pengguna per bahan, sebagai isi dalam satuan dasar.
 * Satuan beli lama (purchaseUnit + conversionFactor) otomatis menjadi satu kemasan.
 */

interface StdUnit {
  key: string;
  names: string[];
  /** Jumlah satuan terkecil keluarganya (gram atau ml). */
  factor: number;
  /** Dibacakan lengkap untuk pembaca layar. */
  spoken: string;
  /** Tidak muncul di daftar pilihan utama, supaya daftar pendek. Tetap dikenali bila tertulis. */
  hidden?: boolean;
}

const FAMILIES: Record<'berat' | 'isi', StdUnit[]> = {
  berat: [
    { key: 'gram', names: ['gram', 'gr', 'g', 'grm'], factor: 1, spoken: 'gram' },
    { key: 'ons', names: ['ons'], factor: 100, spoken: 'ons' },
    { key: 'kg', names: ['kg', 'kilo', 'kilogram', 'kgs'], factor: 1000, spoken: 'kilogram' },
    { key: 'kuintal', names: ['kuintal', 'kwintal', 'kw'], factor: 100_000, spoken: 'kuintal', hidden: true },
    { key: 'ton', names: ['ton'], factor: 1_000_000, spoken: 'ton', hidden: true },
  ],
  isi: [
    { key: 'ml', names: ['ml', 'mililiter', 'milliliter', 'cc'], factor: 1, spoken: 'mililiter' },
    { key: 'liter', names: ['liter', 'l', 'lt', 'ltr', 'litre'], factor: 1000, spoken: 'liter' },
  ],
};

/** Ucapan satuan hitungan umum yang dibaca janggal oleh pembaca layar bila disingkat. */
const SPOKEN_COUNT: Record<string, string> = { pcs: 'buah', pc: 'buah', btr: 'butir', bks: 'bungkus', btl: 'botol', lbr: 'lembar' };

/** "kg (1.000 gram)" jadi "kg": keterangan dalam kurung bukan bagian nama satuan. */
export function cleanUnitName(name: string): string {
  return name.replace(/\(.*?\)/g, '').trim().replace(/\s+/g, ' ');
}

function findStd(name: string): { family: 'berat' | 'isi'; unit: StdUnit } | null {
  const n = cleanUnitName(name).toLowerCase();
  for (const family of ['berat', 'isi'] as const) {
    const unit = FAMILIES[family].find((u) => u.names.includes(n));
    if (unit) return { family, unit };
  }
  return null;
}

export interface UnitOption {
  /** Nama yang tampil, mis. "kg", "dus". */
  name: string;
  /** Banyaknya satuan dasar dalam 1 satuan ini. */
  factor: number;
  kind: 'dasar' | 'baku' | 'kemasan';
  /** Nama yang dibacakan, mis. "kilogram". */
  spoken: string;
  hidden?: boolean;
  /** Kemasan: keterangan isi, mis. "isi 24 botol". */
  note?: string;
}

type UnitSource = Pick<RawMaterial, 'recipeUnit' | 'purchaseUnit' | 'conversionFactor' | 'packUnits'>;

/** Semua satuan yang bisa dipakai untuk bahan ini, dari yang terkecil. */
export function materialUnits(m: UnitSource): UnitOption[] {
  const base = cleanUnitName(m.recipeUnit) || 'buah';
  const std = findStd(base);
  const out: UnitOption[] = [];
  const has = (name: string) => out.some((u) => u.name.toLowerCase() === name.toLowerCase());
  const add = (u: UnitOption) => {
    if (u.factor > 0 && u.name && !has(u.name)) out.push(u);
  };
  if (std) {
    FAMILIES[std.family].forEach((u) =>
      add({
        name: u.key,
        factor: u.factor / std.unit.factor,
        kind: u.key === std.unit.key ? 'dasar' : 'baku',
        spoken: u.spoken,
        hidden: u.hidden && u.key !== std.unit.key,
      })
    );
  } else {
    add({ name: base, factor: 1, kind: 'dasar', spoken: SPOKEN_COUNT[base.toLowerCase()] || base });
  }
  const packs: PackUnit[] = [...(m.packUnits || [])];
  // Satuan beli lama menjadi kemasan, kecuali satuan baku sekeluarga yang sudah dikenali.
  const legacy = cleanUnitName(m.purchaseUnit || '');
  const legacyStd = legacy ? findStd(legacy) : null;
  if (legacy && m.conversionFactor > 0 && !(legacyStd && std && legacyStd.family === std.family)) {
    packs.unshift({ name: legacy, factor: m.conversionFactor });
  }
  packs.forEach((p) => {
    const existing = out.find((u) => u.name.toLowerCase() === cleanUnitName(p.name).toLowerCase());
    if (existing) return;
    add({
      name: cleanUnitName(p.name),
      factor: p.factor,
      kind: 'kemasan',
      spoken: cleanUnitName(p.name),
      note: `isi ${formatAngka(p.contains && p.containsUnit ? p.contains : p.factor)} ${
        p.contains && p.containsUnit ? p.containsUnit : unitLabel(m, base)
      }`,
    });
  });
  return out.sort((a, b) => a.factor - b.factor);
}

/** Satuan untuk daftar pilihan: yang tersembunyi hanya muncul bila sedang dipakai. */
export function unitChoices(m: UnitSource, current?: string): UnitOption[] {
  return materialUnits(m).filter((u) => !u.hidden || u.name === current);
}

export function findUnit(m: UnitSource, name: string): UnitOption | undefined {
  const n = cleanUnitName(name).toLowerCase();
  const units = materialUnits(m);
  return units.find((u) => u.name.toLowerCase() === n) || (findStd(n) ? units.find((u) => u.name === findStd(n)!.unit.key) : undefined);
}

/** Nama satuan dasar yang tampil. */
export function baseUnitName(m: UnitSource): string {
  return materialUnits(m).find((u) => u.kind === 'dasar')?.name || cleanUnitName(m.recipeUnit);
}

function unitLabel(m: UnitSource, name: string): string {
  const std = findStd(name);
  return std ? std.unit.key : cleanUnitName(name);
}

/** Jumlah dalam satuan tertentu menjadi satuan dasar. Satuan tak dikenal dianggap satuan dasar. */
export function toBaseQty(m: UnitSource, qty: number, unitName: string): number {
  const u = findUnit(m, unitName);
  return qty * (u?.factor || 1);
}

/** Satuan beli lama (mis. "kg" untuk bahan bersatuan gram), dipakai sebagai pilihan awal belanja. */
export function defaultPurchaseUnit(m: UnitSource): string {
  const legacy = cleanUnitName(m.purchaseUnit || '');
  return (legacy && findUnit(m, legacy)?.name) || baseUnitName(m);
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Jumlah stok dalam satuan yang mudah dibaca.
 * - Ada kemasan: dari kemasan terbesar, mis. "2 dus dan 5 botol", "1 karung dan 12,5 kg".
 * - Satuan baku: satuan terbesar yang angkanya minimal 1, mis. 1.970 gram jadi "1,97 kg".
 * spoken: satuan ditulis lengkap untuk pembaca layar, mis. "1,97 kilogram".
 */
export function formatQty(m: UnitSource, baseQty: number, opts: { spoken?: boolean } = {}): string {
  const units = materialUnits(m);
  const word = (u: UnitOption) => (opts.spoken ? u.spoken : u.name);
  const sign = baseQty < 0 ? 'minus ' : '';
  let rest = Math.abs(baseQty);
  if (rest < 1e-9) return `0 ${word(units.find((u) => u.kind === 'dasar') || units[0])}`;

  const parts: string[] = [];
  const packs = units.filter((u) => u.kind === 'kemasan').sort((a, b) => b.factor - a.factor);
  for (const p of packs) {
    if (parts.length >= 3) break;
    const n = Math.floor(rest / p.factor + 1e-9);
    if (n >= 1) {
      parts.push(`${formatAngka(n)} ${word(p)}`);
      rest = round2(rest - n * p.factor);
    }
  }
  if (rest > 1e-9) {
    // Sisa ditulis dengan satuan baku terbesar yang angkanya minimal 1 (ons tidak dipakai di tampilan).
    const plain = units.filter((u) => u.kind !== 'kemasan' && !u.hidden && u.name !== 'ons').sort((a, b) => b.factor - a.factor);
    const fit = plain.find((u) => rest / u.factor >= 1) || plain[plain.length - 1] || units[0];
    parts.push(`${formatAngka(round2(rest / fit.factor))} ${word(fit)}`);
  }
  const text = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} dan ${parts[parts.length - 1]}` : parts[0];
  return sign + text;
}

/** Kalimat isi kemasan untuk pratinjau, mis. "1 dus berisi 24 botol". */
export function describeUnit(m: UnitSource, u: UnitOption, opts: { spoken?: boolean } = {}): string {
  if (u.kind === 'dasar') return `${opts.spoken ? u.spoken : u.name}`;
  return `1 ${opts.spoken ? u.spoken : u.name} berisi ${formatQty({ ...m, packUnits: [], purchaseUnit: '', conversionFactor: 0 }, u.factor, opts)}`;
}

/** Satuan untuk menyebut harga: kg untuk bahan berat, liter untuk bahan cair, selain itu satuan dasar. */
export function priceUnit(m: UnitSource): UnitOption {
  const units = materialUnits(m);
  return units.find((u) => u.name === 'kg') || units.find((u) => u.name === 'liter') || units.find((u) => u.kind === 'dasar') || units[0];
}

/** Ubah angka yang sedang diketik saat satuan diganti, supaya jumlah sebenarnya tidak berubah. */
export function convertQtyText(m: UnitSource, text: string, fromUnit: string, toUnit: string, parse: (t: string) => number): string {
  if (!text.trim()) return text;
  const from = findUnit(m, fromUnit)?.factor || 1;
  const to = findUnit(m, toUnit)?.factor || 1;
  const v = (parse(text) * from) / to;
  return String(Math.round(v * 10000) / 10000).replace('.', ',');
}

/** Konversi antar satuan baku sekeluarga, mis. kg ke gram = 1000. Null bila bukan satuan baku sekeluarga. */
export function standardFactor(from: string, to: string): number | null {
  const a = findStd(from);
  const b = findStd(to);
  return a && b && a.family === b.family ? a.unit.factor / b.unit.factor : null;
}

/** Satuan ukur yang wajar ditulis pecahan di Kasir, mis. 2,5 kg laundry, 1,5 jam sewa, 3,2 meter kain. */
export function isMeasureUnit(label: string): boolean {
  const n = cleanUnitName(label).toLowerCase();
  return !!findStd(n) || ['meter', 'm', 'cm', 'm2', 'meter persegi', 'jam', 'menit', 'hari'].includes(n);
}

/**
 * Pecah jumlah ke kemasan dari yang terbesar, mis. 53 botol menjadi dus 2 dan sisa 5 botol.
 * Dipakai hitung ulang stok yang diisi beberapa tingkat dalam satu baris.
 */
export function splitIntoPacks(m: UnitSource, baseQty: number): { packs: { name: string; count: number; factor: number }[]; rest: number } {
  const packs = materialUnits(m)
    .filter((u) => u.kind === 'kemasan')
    .sort((a, b) => b.factor - a.factor)
    .slice(0, 3);
  let rest = Math.max(0, baseQty);
  const out = packs.map((p) => {
    const count = Math.floor(rest / p.factor + 1e-9);
    rest = round2(rest - count * p.factor);
    return { name: p.name, count, factor: p.factor };
  });
  return { packs: out, rest };
}
