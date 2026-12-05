import { CashCategory, KmhAppState } from '../types/models';
import { expenseLedger, isActiveSale } from './accounting';
import { formatRp, labelKategoriKas } from './formatters';
import { isDelivered, recognitionDate } from './ledgerOps';
import { inPeriod, ReportPeriod } from './report';
import { DEFAULT_PLACE } from './defaults';

/**
 * Bagi hasil per acara (bazar, pernikahan, pameran).
 *
 * Laba acara = penjualan bersih acara - modal barang terjual - bagi hasil per penjualan
 *              - jatah karyawan - biaya yang ditandai untuk acara itu.
 * Bila laba: sisihkan dulu porsi kas usaha, sisanya dibagi menurut beban kerja.
 * Bila rugi atau impas: tidak ada yang dibagi, karena membagi uang saat rugi memakai modal usaha.
 */

export interface EventRole {
  id: string;
  label: string;
  weight: number;
}

export interface EventShareSettings {
  kasPercent: number;
  roles: EventRole[];
}

export const DEFAULT_EVENT_ROLES: EventRole[] = [
  { id: 'masak', label: 'Masak atau siapkan barang', weight: 1.5 },
  { id: 'jaga', label: 'Jaga stand dan melayani', weight: 1 },
  { id: 'angkut', label: 'Bantu angkut dan beres-beres', weight: 0.5 },
];

export const DEFAULT_EVENT_SETTINGS: EventShareSettings = { kasPercent: 30, roles: DEFAULT_EVENT_ROLES };

/** Kategori yang bukan biaya acara: sudah dihitung di tempat lain atau bukan biaya. */
const NOT_EVENT_COST = new Set<CashCategory>([
  'penjualan_kasir',
  'pelunasan_piutang',
  'belanja_bahan_baku',
  'bagi_hasil_anggota',
  'bagi_hasil_acara',
  'pembayaran_utang_supplier',
  'pembelian_alat_aset',
  'transfer_antar_dompet',
]);

export type PlaceKind = 'acara' | 'lokasi';

export interface PlaceInfo {
  name: string;
  kind: PlaceKind;
  lastUsed: string;
  date?: string;
  endDate?: string;
}

const norm = (v: string) => v.trim().replace(/\s+/g, ' ').toLowerCase();

/** Nama tempat atau acara yang sama, tanpa membedakan huruf besar kecil dan spasi berlebih. */
export function samePlace(a: string | undefined, b: string | undefined): boolean {
  return !!a && !!b && norm(a) === norm(b);
}

/** Jenis tempat: dari daftar tempat; nama lama tanpa daftar dianggap acara, kecuali "Toko". */
export function placeKind(state: KmhAppState, name: string): PlaceKind {
  const reg = (state.events || []).find((e) => norm(e.name) === norm(name));
  if (reg) return reg.kind || 'acara';
  return norm(name) === norm(DEFAULT_PLACE) ? 'lokasi' : 'acara';
}

/** Semua tempat berjualan (lokasi tetap dan acara), terbaru lebih dulu. */
export function listPlaces(state: KmhAppState): PlaceInfo[] {
  const map = new Map<string, PlaceInfo>();
  (state.events || []).forEach((e) => {
    const name = e.name.trim();
    if (!name) return;
    map.set(norm(name), { name, kind: e.kind || 'acara', lastUsed: e.date || e.createdAt, date: e.date, endDate: e.endDate });
  });
  state.shifts.forEach((sh) => {
    const name = sh.eventName?.trim();
    if (!name) return;
    const cur = map.get(norm(name));
    if (cur) {
      if (cur.lastUsed < sh.openedAt) cur.lastUsed = sh.openedAt;
    } else {
      map.set(norm(name), { name, kind: placeKind(state, name), lastUsed: sh.openedAt });
    }
  });
  return Array.from(map.values()).sort((a, b) => (a.lastUsed < b.lastUsed ? 1 : -1));
}

/** Nama acara (bukan lokasi tetap), terbaru lebih dulu. */
export function listEvents(state: KmhAppState): string[] {
  return listPlaces(state)
    .filter((p) => p.kind === 'acara')
    .map((p) => p.name);
}

/** Acara yang sedang berlangsung hari ini menurut tanggal mulai dan selesainya. */
export function eventRunningToday(state: KmhAppState, now: Date = new Date()): string | undefined {
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const dayOf = (iso: string) => {
    const d = new Date(iso);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  };
  const hit = (state.events || []).find(
    (e) => (e.kind || 'acara') === 'acara' && e.date && dayOf(e.date) <= day && day <= dayOf(e.endDate || e.date)
  );
  return hit?.name;
}

/** Ubah "20-12-2026" atau "20/12/2026" menjadi ISO tengah hari waktu HP. Kosong bila tidak sah. */
export function parseDayInput(raw: string): string | undefined {
  const m = raw.trim().match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (!m) return undefined;
  const d = new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]), 12);
  if (d.getDate() !== Number(m[1]) || d.getMonth() !== Number(m[2]) - 1) return undefined;
  return d.toISOString();
}

export interface EventCostLine {
  label: string;
  amount: number;
}

export interface EventProfit {
  salesCount: number;
  netRevenue: number;
  goodsCost: number;
  operatorShare: number;
  staffAllowance: number;
  costs: EventCostLine[];
  costTotal: number;
  /** Modal sisa barang yang rusak atau dibuang dari acara ini. */
  wasteCost: number;
  profit: number;
  /** Bagi hasil acara yang sudah dicairkan sebelumnya. */
  paidOut: number;
}

export function computeEventProfit(state: KmhAppState, eventName: string, period?: ReportPeriod): EventProfit {
  let salesCount = 0;
  let netRevenue = 0;
  let goodsCost = 0;
  let operatorShare = 0;
  let staffAllowance = 0;
  state.sales
    .filter((s) => samePlace(s.eventName, eventName) && isActiveSale(s) && isDelivered(s) && inPeriod(recognitionDate(s), period))
    .forEach((s) => {
      salesCount += 1;
      netRevenue += s.totalAmount;
      s.lines.forEach((l) => {
        if (l.staffFree) staffAllowance += l.totalHpp;
        else goodsCost += l.totalHpp;
        operatorShare += l.operatorShareAmount;
      });
    });

  const byLabel = new Map<string, number>();
  let paidOut = 0;
  expenseLedger(state).forEach((c) => {
    if (!samePlace(c.eventName, eventName) || c.isInternalTransfer || !inPeriod(c.createdAt, period)) return;
    if (c.category === 'bagi_hasil_acara') {
      // Pencairan keluar; pembatalan pencairan masuk kembali.
      paidOut += c.direction === 'out' ? c.amount : -c.amount;
      return;
    }
    if (c.direction !== 'out') return;
    if (c.activity !== 'operasi' || NOT_EVENT_COST.has(c.category)) return;
    const label = labelKategoriKas(c.category);
    byLabel.set(label, (byLabel.get(label) || 0) + c.amount);
  });
  const costs = Array.from(byLabel.entries()).map(([label, amount]) => ({ label, amount }));
  const costTotal = costs.reduce((a, c) => a + c.amount, 0);
  const wasteCost = state.stockMutations
    .filter(
      (m) => samePlace(m.eventName, eventName) && m.mutationType === 'stok_opname_waste' && m.quantityRecipeUnit < 0 && inPeriod(m.createdAt, period)
    )
    .reduce((a, m) => a + m.totalCostImpact, 0);
  const profit = netRevenue - goodsCost - operatorShare - staffAllowance - costTotal - wasteCost;
  return { salesCount, netRevenue, goodsCost, operatorShare, staffAllowance, costs, costTotal, wasteCost, profit, paidOut };
}

export type WorkloadMethod = 'jam' | 'barang' | 'gabungan';

/** Isian tim yang tersimpan sampai pencairan dicatat. */
export interface EventDraft {
  method: WorkloadMethod;
  kasPercent: number;
  members: { name: string; hours: string; roleId: string; items: string }[];
}

export interface PayoutRecord {
  id: string;
  createdAt: string;
  name: string;
  amount: number;
  walletId: string;
  cancelled: boolean;
}

/** Riwayat pencairan bagi hasil satu acara, terbaru lebih dulu. */
export function listPayouts(state: KmhAppState, eventName: string): PayoutRecord[] {
  const cancelled = new Set(
    state.cashLedger
      .filter((c) => c.category === 'bagi_hasil_acara' && c.direction === 'in' && c.referenceId)
      .map((c) => c.referenceId as string)
  );
  return state.cashLedger
    .filter((c) => c.category === 'bagi_hasil_acara' && c.direction === 'out' && samePlace(c.eventName, eventName))
    .map((c) => ({
      id: c.id,
      createdAt: c.createdAt,
      name: c.description.replace(`Bagi hasil acara ${eventName} untuk `, ''),
      amount: c.amount,
      walletId: c.walletId,
      cancelled: cancelled.has(c.id),
    }));
}

/** Ringkasan untuk dibagikan ke tim lewat WhatsApp: tanpa simbol, kalimat biasa. */
export function buildEventSummaryText(
  eventName: string,
  profit: EventProfit,
  rec: ShareRecommendation,
  kasPercent: number,
  payouts: { name: string; amount: number; reason?: string }[]
): string {
  const out: string[] = [`*Bagi hasil acara ${eventName}*`, ''];
  out.push(`Penjualan bersih: ${formatRp(profit.netRevenue)}`);
  out.push(`Modal barang terjual: ${formatRp(profit.goodsCost)}`);
  if (profit.operatorShare > 0) out.push(`Bagi hasil per penjualan: ${formatRp(profit.operatorShare)}`);
  if (profit.staffAllowance > 0) out.push(`Jatah karyawan: ${formatRp(profit.staffAllowance)}`);
  profit.costs.forEach((c) => out.push(`${c.label}: ${formatRp(c.amount)}`));
  if (profit.wasteCost > 0) out.push(`Sisa barang rusak atau dibuang: ${formatRp(profit.wasteCost)}`);
  out.push(profit.profit >= 0 ? `*Laba acara: ${formatRp(profit.profit)}*` : `*Rugi acara: ${formatRp(-profit.profit)}*`);
  if (rec.message) {
    out.push('', rec.message);
    return out.join(NL);
  }
  out.push('', `Untuk kas usaha ${kasPercent} persen. Bagian tim ${formatRp(rec.pool)}.`, '');
  payouts.forEach((p, i) => out.push(`${i + 1}. ${p.name}: ${formatRp(p.amount)}${p.reason ? `. ${p.reason}` : ''}`));
  const total = payouts.reduce((a, p) => a + p.amount, 0);
  out.push('', `Total dibagi ${formatRp(total)}. Tetap di kas usaha ${formatRp(Math.max(0, rec.available - total))}.`);
  return out.join(NL);
}

const NL = String.fromCharCode(10);

export interface EventMember {
  name: string;
  hours: number;
  roleId: string;
  itemsMade: number;
}

export interface ShareRow {
  name: string;
  amount: number;
  percent: number;
  reason: string;
}

export interface ShareRecommendation {
  /** Laba yang tersisa untuk dibagi (setelah yang sudah dicairkan). */
  available: number;
  kasAmount: number;
  pool: number;
  rows: ShareRow[];
  /** Pesan bila tidak ada yang bisa dibagi atau data tim belum lengkap. */
  message?: string;
}

const roundDown500 = (v: number) => Math.floor(v / 500) * 500;
const angka = (v: number) => String(Math.round(v * 10) / 10).replace('.', ',');

/**
 * Saran bagian tiap anggota tim.
 * - jam: jam kerja dikali bobot peran.
 * - barang: jumlah barang yang dibuat.
 * - gabungan: separuh menurut jam dan peran, separuh menurut barang.
 * Bagian dibulatkan ke bawah per Rp500; sisa pembulatan masuk kas usaha.
 */
export function recommendShares(
  profit: EventProfit,
  members: EventMember[],
  method: WorkloadMethod,
  settings: EventShareSettings
): ShareRecommendation {
  const available = Math.max(0, profit.profit - profit.paidOut);
  if (profit.profit <= 0) {
    return {
      available: 0,
      kasAmount: 0,
      pool: 0,
      rows: [],
      message:
        profit.profit < 0
          ? `Acara ini rugi ${formatRp(-profit.profit)}. Tidak ada laba untuk dibagi. Membagi uang sekarang berarti memakai modal usaha. Bila tim tetap perlu dibantu, catat uang makan atau transport sebagai biaya acara di Buku Kas.`
          : 'Acara ini impas, tidak untung dan tidak rugi. Tidak ada laba untuk dibagi.',
    };
  }
  if (available <= 0) {
    return { available: 0, kasAmount: 0, pool: 0, rows: [], message: 'Laba acara ini sudah dicairkan semuanya.' };
  }
  const kasPercent = Math.min(100, Math.max(0, settings.kasPercent));
  const kasBase = Math.round((available * kasPercent) / 100);
  const pool = available - kasBase;

  const roleOf = (id: string) => settings.roles.find((r) => r.id === id) || { id, label: 'Peran lain', weight: 1 };
  const hourPoints = members.map((m) => Math.max(0, m.hours) * roleOf(m.roleId).weight);
  const itemPoints = members.map((m) => Math.max(0, m.itemsMade));
  const sumH = hourPoints.reduce((a, b) => a + b, 0);
  const sumI = itemPoints.reduce((a, b) => a + b, 0);
  const useH = method !== 'barang';
  const useI = method !== 'jam';
  if ((useH && sumH <= 0) || (useI && sumI <= 0) || members.length === 0) {
    const need =
      method === 'jam'
        ? 'jam kerja tiap orang'
        : method === 'barang'
          ? 'jumlah barang yang dibuat tiap orang'
          : 'jam kerja dan jumlah barang tiap orang';
    return { available, kasAmount: kasBase, pool, rows: [], message: `Isi ${need} dulu untuk melihat saran pembagian.` };
  }

  const fractions = members.map((_, i) => {
    const h = useH ? hourPoints[i] / sumH : 0;
    const it = useI ? itemPoints[i] / sumI : 0;
    return method === 'gabungan' ? (h + it) / 2 : useH ? h : it;
  });
  const maxF = Math.max(...fractions);
  const rows = members.map((m, i) => {
    const amount = roundDown500(pool * fractions[i]);
    const role = roleOf(m.roleId);
    const parts: string[] = [];
    if (useH) parts.push(`bekerja ${angka(m.hours)} jam sebagai ${role.label.toLowerCase()} (bobot ${angka(role.weight)})`);
    if (useI) parts.push(`membuat ${angka(m.itemsMade)} barang`);
    const pct = Math.round(fractions[i] * 100);
    const rank = members.length > 1 && fractions[i] === maxF ? ', bagian terbesar di tim' : '';
    return {
      name: m.name.trim() || `Anggota ${i + 1}`,
      amount,
      percent: pct,
      reason: `${m.name.trim() || `Anggota ${i + 1}`} disarankan ${formatRp(amount)}, yaitu ${pct} persen dari bagian tim${rank}, karena ${parts.join(' dan ')}.`,
    };
  });
  const handedOut = rows.reduce((a, r) => a + r.amount, 0);
  return { available, kasAmount: available - handedOut, pool, rows };
}

/** Penjualan bersih per hari untuk satu acara, urut tanggal. */
export function dailySales(state: KmhAppState, eventName: string): { day: string; total: number; count: number }[] {
  const map = new Map<string, { total: number; count: number }>();
  state.sales
    .filter((s) => samePlace(s.eventName, eventName) && isActiveSale(s) && isDelivered(s))
    .forEach((s) => {
      const d = new Date(recognitionDate(s));
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const cur = map.get(key) || { total: 0, count: 0 };
      cur.total += s.totalAmount;
      cur.count += 1;
      map.set(key, cur);
    });
  return Array.from(map.entries())
    .sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .map(([day, v]) => ({ day, ...v }));
}

export interface PlaceProfitRow extends EventProfit {
  name: string;
  kind: PlaceKind;
}

/** Laba per tempat (lokasi tetap dan acara) dalam satu periode, hanya yang ada kegiatannya. */
export function profitByPlace(state: KmhAppState, period?: ReportPeriod): { rows: PlaceProfitRow[]; untaggedCosts: number } {
  const rows = listPlaces(state)
    .map((p) => ({ name: p.name, kind: p.kind, ...computeEventProfit(state, p.name, period) }))
    .filter((r) => r.salesCount > 0 || r.costTotal > 0 || r.wasteCost > 0);
  const untaggedCosts = expenseLedger(state)
    .filter(
      (c) =>
        c.direction === 'out' &&
        c.activity === 'operasi' &&
        !c.isInternalTransfer &&
        !c.eventName &&
        !NOT_EVENT_COST.has(c.category) &&
        c.category !== 'bunga_pinjaman' &&
        inPeriod(c.createdAt, period)
    )
    .reduce((a, c) => a + c.amount, 0);
  return { rows, untaggedCosts };
}
