import { CashCategory, KmhAppState } from '../types/models';
import { isActiveSale } from './accounting';
import { formatRp, labelKategoriKas } from './formatters';
import { isDelivered } from './ledgerOps';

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

/** Nama acara dari daftar acara dan shift kasir, terbaru lebih dulu. */
export function listEvents(state: KmhAppState): string[] {
  const latest = new Map<string, string>();
  (state.events || []).forEach((e) => {
    const name = e.name.trim();
    const when = e.date || e.createdAt;
    if (name && (!latest.has(name) || (latest.get(name) as string) < when)) latest.set(name, when);
  });
  state.shifts.forEach((s) => {
    const name = s.eventName?.trim();
    if (name && (!latest.has(name) || (latest.get(name) as string) < s.openedAt)) latest.set(name, s.openedAt);
  });
  return Array.from(latest.entries())
    .sort((a, b) => (a[1] < b[1] ? 1 : -1))
    .map(([name]) => name);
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

export function computeEventProfit(state: KmhAppState, eventName: string): EventProfit {
  let salesCount = 0;
  let netRevenue = 0;
  let goodsCost = 0;
  let operatorShare = 0;
  let staffAllowance = 0;
  state.sales
    .filter((s) => s.eventName === eventName && isActiveSale(s) && isDelivered(s))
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
  state.cashLedger.forEach((c) => {
    if (c.eventName !== eventName || c.isInternalTransfer) return;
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
    .filter((m) => m.eventName === eventName && m.mutationType === 'stok_opname_waste' && m.quantityRecipeUnit < 0)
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
    .filter((c) => c.category === 'bagi_hasil_acara' && c.direction === 'out' && c.eventName === eventName)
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
