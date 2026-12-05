import { KmhAppState, SaleTransaction, lineBaseQty, lineOptionsText } from '../types/models';
import { isActiveSale } from './accounting';
import { isDelivered } from './ledgerOps';
import { consumeMaterials, isProducedGood } from './production';
import { formatAngka, formatRp } from './formatters';

/**
 * PESANAN: barang atau jasa yang diserahkan nanti, mis. dimsum pesanan, kue ulang tahun,
 * katering, rias pengantin. Bisa dibayar lunas di depan, dengan uang muka, atau saat diambil.
 * Uang yang sudah masuk dicatat sebagai titipan pelanggan; penjualan baru dihitung saat diserahkan.
 */

/**
 * Kelompok pesanan: Terlambat, Hari Ini, Besok, 7 Hari ke Depan, lalu per bulan
 * (mis. "bulan:2027-03" untuk Maret 2027), dan Tanpa Tanggal.
 */
export type OrderGroup = 'terlambat' | 'hari_ini' | 'besok' | 'minggu_ini' | `bulan:${string}` | 'tanpa_tanggal';

const FIXED_LABELS: Record<string, string> = {
  terlambat: 'Terlambat',
  hari_ini: 'Hari Ini',
  besok: 'Besok',
  minggu_ini: '7 Hari ke Depan',
  tanpa_tanggal: 'Tanpa Tanggal',
};

const DAY = 86_400_000;
const HARI = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const BULAN_PANJANG = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

/** Pesanan yang belum lunas dan tinggal sekian hari lagi perlu dikonfirmasi ke pemesan. */
export const CONFIRM_WITHIN_DAYS = 7;

/** Judul kelompok untuk dibaca: "7 Hari ke Depan", "Maret 2027". */
export function orderGroupLabel(group: OrderGroup): string {
  if (group.startsWith('bulan:')) {
    const [y, m] = group.slice(6).split('-').map(Number);
    return `${BULAN_PANJANG[m - 1]} ${y}`;
  }
  return FIXED_LABELS[group] || group;
}

/** Kunci hari lokal, mis. 2026-12-05. */
export function dayKey(isoOrMs: string | number): string {
  const d = new Date(isoOrMs);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Tanggal pesanan untuk hari ini ditambah `plusDays`, pukul 12 siang waktu HP. */
export function dueDateFromToday(plusDays: number, now = Date.now()): string {
  const d = new Date(now);
  d.setHours(12, 0, 0, 0);
  return new Date(d.getTime() + plusDays * DAY).toISOString();
}

/** Jam ambil: "14.00", "14:00", atau "9" menjadi "14.00". Kosong bila tidak sah. */
export function cleanDueTime(raw: string): string {
  const m = raw.trim().match(/^(\d{1,2})(?:[.:](\d{2}))?$/);
  if (!m) return '';
  const h = Number(m[1]);
  const min = Number(m[2] || 0);
  if (h > 23 || min > 59) return '';
  return `${String(h).padStart(2, '0')}.${String(min).padStart(2, '0')}`;
}

export function orderGroup(sale: Pick<SaleTransaction, 'dueAt'>, now = Date.now()): OrderGroup {
  if (!sale.dueAt) return 'tanpa_tanggal';
  const due = dayKey(sale.dueAt);
  const today = dayKey(now);
  if (due < today) return 'terlambat';
  if (due === today) return 'hari_ini';
  if (due === dayKey(now + DAY)) return 'besok';
  if (due <= dayKey(now + CONFIRM_WITHIN_DAYS * DAY)) return 'minggu_ini';
  return `bulan:${due.slice(0, 7)}`;
}

/** Hari tersisa sampai tanggal ambil (0 = hari ini, negatif = terlambat). */
export function daysUntilDue(dueAt: string, now = Date.now()): number {
  const a = new Date(dayKey(now) + 'T12:00:00');
  const b = new Date(dayKey(dueAt) + 'T12:00:00');
  return Math.round((b.getTime() - a.getTime()) / DAY);
}

/**
 * Perlu dikonfirmasi: belum lunas dan tanggal ambilnya tinggal 7 hari lagi atau kurang.
 * Biasanya saat ini pemesan diingatkan dan sisa pembayaran ditagih.
 */
export function needsConfirmation(sale: Pick<SaleTransaction, 'dueAt' | 'remainingDebt'>, now = Date.now()): boolean {
  if (!sale.dueAt || sale.remainingDebt <= 0) return false;
  const d = daysUntilDue(sale.dueAt, now);
  return d >= 0 && d <= CONFIRM_WITHIN_DAYS;
}

/** Kata hari untuk dibacakan: "hari ini", "besok", atau "Sabtu 6 Des". */
export function describeDueDay(dueAt: string, now = Date.now()): string {
  const g = orderGroup({ dueAt }, now);
  if (g === 'hari_ini') return 'hari ini';
  if (g === 'besok') return 'besok';
  const d = new Date(dueAt);
  const year = d.getFullYear() !== new Date(now).getFullYear() ? ` ${d.getFullYear()}` : '';
  return `${HARI[d.getDay()]} ${d.getDate()} ${BULAN[d.getMonth()]}${year}`;
}

/** Pesanan yang belum diserahkan dan tidak dibatalkan. */
export function openOrders(state: Pick<KmhAppState, 'sales'>): SaleTransaction[] {
  return state.sales.filter((s) => isActiveSale(s) && !isDelivered(s));
}

/** Pesanan terbuka per kelompok, urut dari yang paling dekat waktunya. */
export function groupOpenOrders(state: Pick<KmhAppState, 'sales'>, now = Date.now()): { group: OrderGroup; orders: SaleTransaction[] }[] {
  const sortKey = (s: SaleTransaction) => `${s.dueAt ? dayKey(s.dueAt) : '9999'} ${s.dueTime || '99.99'} ${s.createdAt}`;
  const all = openOrders(state).slice().sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
  // Urutan kelompok mengikuti urutan pesanan (sudah urut tanggal); Tanpa Tanggal paling akhir.
  const out: { group: OrderGroup; orders: SaleTransaction[] }[] = [];
  all.forEach((s) => {
    const g = orderGroup(s, now);
    const found = out.find((x) => x.group === g);
    if (found) found.orders.push(s);
    else out.push({ group: g, orders: [s] });
  });
  return out;
}

/** Ringkasan isi pesanan: "50 Dimsum Ayam, 30 Dimsum Udang". */
export function orderItemsText(sale: Pick<SaleTransaction, 'lines'>): string {
  return sale.lines.map((l) => `${formatAngka(l.quantity)} ${l.shortSpokenName || l.name}${lineOptionsText(l) ? ` (${lineOptionsText(l)})` : ''}`).join(', ');
}

/** Satu kalimat lengkap untuk satu pesanan, dipakai di layar dan pembaca layar. */
export function describeOrder(sale: SaleTransaction, now = Date.now()): string {
  const who = sale.customerName || 'Pelanggan';
  const when = sale.dueAt ? `${dueWords(sale.lines).verb} ${describeDueDay(sale.dueAt, now)}${sale.dueTime ? ` pukul ${sale.dueTime}` : ''}` : 'belum ada tanggal';
  const pay = sale.remainingDebt > 0 ? `sisa tagihan ${formatRp(sale.remainingDebt)}` : 'sudah lunas';
  const confirm = needsConfirmation(sale, now) ? ' Perlu dikonfirmasi ke pemesan.' : '';
  return `${who}, ${when}. ${orderItemsText(sale)}. ${pay}.${confirm}`;
}

/** Pesan pengingat untuk pemesan lewat WhatsApp. */
export function orderReminderText(sale: SaleTransaction, businessName: string, now = Date.now()): string {
  const nl = String.fromCharCode(10);
  const lines = [
    `Halo ${sale.customerName || 'Kak'}, kami dari ${businessName || 'toko kami'}.`,
    `Pesanan ${sale.invoiceNumber}: ${orderItemsText(sale)}.`,
    sale.dueAt ? `Jadwal ambil atau kirim: ${describeDueDay(sale.dueAt, now)}${sale.dueTime ? ` pukul ${sale.dueTime}` : ''}.` : '',
    sale.deliveryNote ? `Catatan: ${sale.deliveryNote}.` : '',
    sale.remainingDebt > 0 ? `Sisa pembayaran ${formatRp(sale.remainingDebt)}.` : 'Pembayaran sudah lunas.',
    'Terima kasih.',
  ];
  return lines.filter(Boolean).join(nl);
}

export interface PlanItem {
  catalogItemId: string;
  name: string;
  unit: string;
  ordered: number;
  /** Untuk barang jadi: stok yang sudah ada dan yang masih perlu dibuat. */
  inStock?: number;
  toMake?: number;
  produced: boolean;
}

export interface PlanMaterial {
  id: string;
  name: string;
  unit: string;
  need: number;
  have: number;
  short: number;
}

/**
 * Rekap untuk satu hari atau beberapa hari (`from` sampai `to`, kunci hari): barang yang dipesan, yang masih perlu dibuat, dan bahan yang dibutuhkan
 * dibanding stok. Pesanan terlambat ikut dihitung bila harinya hari ini.
 */
export function orderPlan(
  state: KmhAppState,
  range: { from: string; to: string },
  now = Date.now()
): { orders: SaleTransaction[]; items: PlanItem[]; materials: PlanMaterial[] } {
  const today = dayKey(now);
  const orders = openOrders(state).filter((s) => {
    if (!s.dueAt) return false;
    const d = dayKey(s.dueAt);
    return (d >= range.from && d <= range.to) || (range.from === today && d < today);
  });

  const qty = new Map<string, number>();
  orders.forEach((s) => s.lines.forEach((l) => qty.set(l.catalogItemId, (qty.get(l.catalogItemId) || 0) + lineBaseQty(l))));

  const usage = new Map<string, number>();
  const addRecipe = (recipeId: string | undefined, times: number) => {
    const r = recipeId ? state.recipes.find((x) => x.id === recipeId) : undefined;
    if (!r || times <= 0) return;
    const portions = Math.max(1, r.yieldPortions || 1);
    r.ingredients.forEach((ing) => usage.set(ing.rawMaterialId, (usage.get(ing.rawMaterialId) || 0) + (ing.amount * times) / portions));
  };

  const items: PlanItem[] = [];
  qty.forEach((ordered, id) => {
    const c = state.catalog.find((x) => x.id === id);
    if (!c) return;
    if (c.kind === 'barang_jadi') {
      const inStock = Math.max(0, c.finishedStock);
      const toMake = Math.max(0, ordered - inStock);
      const produced = isProducedGood(c);
      if (produced) addRecipe(c.recipeId, toMake);
      items.push({ catalogItemId: id, name: c.name, unit: c.unitLabel, ordered, inStock, toMake, produced });
      return;
    }
    if (c.autoDeductBom) addRecipe(c.recipeId, ordered);
    items.push({ catalogItemId: id, name: c.name, unit: c.unitLabel, ordered, produced: false });
  });

  // Bahan dari pilihan pesanan (mis. extra shot, ganti susu oat), seperti saat diserahkan di Kasir.
  orders.forEach((s) =>
    s.lines.forEach((l) =>
      (l.options || []).forEach((o) =>
        (o.materials || []).forEach((m) => usage.set(m.rawMaterialId, (usage.get(m.rawMaterialId) || 0) + m.amount * lineBaseQty(l)))
      )
    )
  );
  usage.forEach((v, k) => {
    if (v <= 1e-9) usage.delete(k);
  });

  // Hitung coba dengan aturan pemakaian yang sama seperti kasir: racikan yang ada dipakai dulu.
  const dry = consumeMaterials(state.materials, usage, 'basecamp', { nowIso: '', by: '', makeId: () => '', mutationType: 'produksi_bahan', note: '' });
  const need = new Map<string, number>();
  dry.mutations.forEach((m) => need.set(m.rawMaterialId, (need.get(m.rawMaterialId) || 0) - m.quantityRecipeUnit));
  const materials: PlanMaterial[] = [];
  need.forEach((n, id) => {
    const m = state.materials.find((x) => x.id === id);
    if (!m) return;
    const have = Math.max(0, m.stockBasecamp) + Math.max(0, m.stockBooth);
    const round = (x: number) => Math.round(x * 100) / 100;
    materials.push({ id, name: m.name, unit: m.recipeUnit, need: round(n), have: round(have), short: round(Math.max(0, n - have)) });
  });
  materials.sort((a, b) => b.short - a.short || a.name.localeCompare(b.name));
  return { orders, items, materials };
}

/**
 * Kata untuk waktu pesanan: barang "diambil", jasa (pijat, rias) "dijadwalkan". Pesanan campuran
 * memakai kata barang.
 */
export function dueWords(lines: readonly { kind: string }[]): { verb: string; label: string; field: string } {
  const service = lines.length > 0 && lines.every((l) => l.kind === 'jasa_layanan');
  return service
    ? { verb: 'dijadwalkan', label: 'Jadwal', field: 'Tanggal layanan' }
    : { verb: 'diambil', label: 'Diambil', field: 'Tanggal ambil atau kirim' };
}
