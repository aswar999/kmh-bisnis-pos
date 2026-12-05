import { KmhAppState } from '../types/models';
import { isActiveSale } from './accounting';
import { isIntermediateMaterial, isLowStock } from './bom';
import { formatRp } from './formatters';
import { isDelivered } from './ledgerOps';
import { dayKey, daysUntilDue, openOrders, orderItemsText } from './orders';
import { isProducedGood, remainingBatches } from './production';

/**
 * PENGINGAT DI HP INI (notifikasi lokal, tanpa server).
 *
 * Isinya disusun dari data terakhir di HP ini, lalu dijadwalkan ke sistem Android. Jadwal disusun
 * ulang setiap data berubah, saat aplikasi dibuka, dan oleh tugas latar sekitar dua kali sehari.
 * Semua jam diisi sendiri oleh pengguna; tidak ada jam bawaan.
 */

export interface NotificationSettings {
  enabled: boolean;
  /** Jam pengingat harian, mis. "07.00". Wajib diisi saat notifikasi dinyalakan. */
  reminderTime: string;
  pesanan: boolean;
  acara: boolean;
  stok: boolean;
  batasSimpan: boolean;
  /** Ingatkan shift yang belum ditutup pada jam ini. Kosong = mati. */
  shiftTime: string;
  /** Ringkasan piutang dan utang setiap Senin. */
  keuangan: boolean;
  /** Ingatkan menyimpan cadangan data setiap tanggal 1. */
  cadangan: boolean;
  /** Ingatkan bila sampai jam ini belum ada penjualan. Kosong = mati. */
  lupaCatatTime: string;
  /** Ringkasan penjualan hari ini pada jam ini. Kosong = mati. */
  ringkasanTime: string;
  /** Beri tahu bila ada versi PeKa baru. */
  pembaruan: boolean;
  /** Sembunyikan angka rupiah di notifikasi (layar kunci bisa dilihat orang lain). */
  /** Mode privasi layar kunci: angka rupiah dan nama pelanggan tidak ditampilkan. */
  sembunyikanRupiah: boolean;
  /** Versi terakhir yang sudah diberitahukan, supaya tidak berulang. */
  lastUpdateNotified?: string;
}

export const DEFAULT_NOTIFICATION_SETTINGS: NotificationSettings = {
  enabled: false,
  reminderTime: '',
  pesanan: true,
  acara: true,
  stok: true,
  batasSimpan: true,
  shiftTime: '',
  keuangan: true,
  cadangan: true,
  lupaCatatTime: '',
  ringkasanTime: '',
  pembaruan: true,
  sembunyikanRupiah: false,
};

export interface PlannedReminder {
  /** Kunci unik dan stabil, mis. "pesanan:2026-12-05". */
  key: string;
  at: number;
  title: string;
  body: string;
  /** Layar yang dibuka saat notifikasi diketuk. */
  route: string;
}

const DAY = 86_400_000;
/** Batas jadwal ke depan; sisanya dijadwalkan ulang saat aplikasi dibuka atau oleh tugas latar. */
export const HORIZON_DAYS = 14;
/** Batas jumlah notifikasi terjadwal sekaligus. */
export const MAX_SCHEDULED = 60;

/** Waktu jam "HH.MM" pada hari ke-`plusDays` dari sekarang, waktu HP. Null bila jam tidak sah. */
export function timeOnDay(time: string, plusDays: number, now: number): number | null {
  const m = time.trim().match(/^(\d{1,2})[.:](\d{2})$/);
  if (!m) return null;
  const d = new Date(now);
  d.setHours(Number(m[1]), Number(m[2]), 0, 0);
  return d.getTime() + plusDays * DAY;
}

/** Jam berikutnya yang belum lewat: hari ini bila masih nanti, kalau tidak besok. */
function nextAt(time: string, now: number): number | null {
  const today = timeOnDay(time, 0, now);
  if (today === null) return null;
  return today > now ? today : today + DAY;
}

const list = (names: string[], max = 4) =>
  names.length <= max ? names.join(', ') : `${names.slice(0, max).join(', ')}, dan ${names.length - max} lainnya`;

/** Susun semua pengingat untuk beberapa hari ke depan dari data saat ini. */
export function planReminders(state: KmhAppState, s: NotificationSettings, now = Date.now()): PlannedReminder[] {
  if (!s.enabled || timeOnDay(s.reminderTime, 0, now) === null) return [];
  // Angka rupiah bisa disembunyikan, karena notifikasi tampil di layar kunci.
  const total = (n: number) => (s.sembunyikanRupiah ? '' : `, total ${formatRp(n)}`);
  const out: PlannedReminder[] = [];
  const push = (r: PlannedReminder | null) => {
    if (r && r.at > now) out.push(r);
  };

  // 1. Pesanan: satu notifikasi per hari berisi yang terlambat, hari ini, besok, dan yang mulai
  // perlu dikonfirmasi (tinggal 7 hari dan belum lunas).
  if (s.pesanan) {
    const orders = openOrders(state).filter((o) => o.dueAt);
    for (let k = 0; k <= HORIZON_DAYS; k++) {
      const at = timeOnDay(s.reminderTime, k, now);
      if (at === null || at <= now) continue;
      const due = (o: (typeof orders)[number]) => daysUntilDue(o.dueAt as string, now) - k;
      const late = orders.filter((o) => due(o) < 0);
      const today = orders.filter((o) => due(o) === 0);
      const tomorrow = orders.filter((o) => due(o) === 1);
      const confirm = orders.filter((o) => due(o) === 7 && o.remainingDebt > 0);
      if (!late.length && !today.length && !tomorrow.length && !confirm.length) continue;
      const who = (o: (typeof orders)[number]) => `${o.customerName || 'Pelanggan'}${o.dueTime ? ` pukul ${o.dueTime}` : ''} (${orderItemsText(o)})`;
      // Mode privasi: nama pelanggan juga tidak tampil di layar kunci, cukup jumlah pesanannya.
      const names = (xs: typeof orders, full: (o: (typeof orders)[number]) => string) =>
        s.sembunyikanRupiah ? `${xs.length} pesanan` : list(xs.map(full));
      const nameOnly = (o: (typeof orders)[number]) => o.customerName || 'Pelanggan';
      const parts = [
        today.length ? `Hari ini: ${names(today, who)}.` : '',
        tomorrow.length ? `Besok: ${names(tomorrow, who)}.` : '',
        late.length ? `Terlambat, belum ditandai diserahkan: ${names(late, nameOnly)}.` : '',
        confirm.length ? `Perlu dikonfirmasi, seminggu lagi dan belum lunas: ${names(confirm, nameOnly)}.` : '',
      ];
      const count = today.length + tomorrow.length + late.length + confirm.length;
      push({ key: `pesanan:${dayKey(at)}`, at, title: `Pesanan (${count})`, body: parts.filter(Boolean).join(' '), route: '/pesanan' });
    }
  }

  // 2. Acara besok: siapkan stok dan buka shift dengan nama acaranya.
  if (s.acara) {
    (state.events || [])
      .filter((e) => e.kind !== 'lokasi' && e.date)
      .forEach((e) => {
        const before = daysUntilDue(e.date as string, now) - 1;
        if (before < 0 || before > HORIZON_DAYS) return;
        const at = timeOnDay(s.reminderTime, before, now);
        if (at === null) return;
        push({
          key: `acara:${e.id}`,
          at,
          title: 'Acara besok',
          body: `${e.name} mulai besok. Siapkan stok, lalu buka shift dengan nama acara ini supaya penjualannya tercatat untuk acara itu.`,
          route: '/',
        });
      });
  }

  // 3. Stok menipis (dari data terakhir): pada jam pengingat berikutnya.
  if (s.stok) {
    const low = state.materials
      .filter((m) => !isIntermediateMaterial(m) && isLowStock(m))
      .map((m) => m.name);
    const at = nextAt(s.reminderTime, now);
    if (low.length && at !== null) {
      push({ key: 'stok', at, title: 'Stok menipis', body: `Stok hampir habis atau minus: ${list(low)}. Catat belanja setelah membeli, atau hitung ulang stok bila minus.`, route: '/stok' });
    }
  }

  // 4. Batas simpan hasil produksi: pada hari stoknya melewati batas.
  if (s.batasSimpan) {
    const targets = [
      ...state.materials.filter((m) => isIntermediateMaterial(m) && m.shelfLifeDays).map((m) => ({ kind: 'material' as const, id: m.id, name: m.name, unit: m.recipeUnit, life: m.shelfLifeDays as number, route: '/stok' })),
      ...state.catalog.filter((c) => isProducedGood(c) && c.shelfLifeDays).map((c) => ({ kind: 'item' as const, id: c.id, name: c.name, unit: c.unitLabel, life: c.shelfLifeDays as number, route: '/menu' })),
    ];
    targets.forEach((t) => {
      remainingBatches(state.stockMutations, t).forEach((b, i) => {
        const expiresIn = Math.max(0, daysUntilDue(new Date(Date.parse(b.madeAt) + t.life * DAY).toISOString(), now));
        if (expiresIn > HORIZON_DAYS) return;
        const at = expiresIn === 0 ? nextAt(s.reminderTime, now) : timeOnDay(s.reminderTime, expiresIn, now);
        if (at === null) return;
        push({
          key: `simpan:${t.id}:${i}`,
          at,
          title: 'Lewat batas simpan',
          body: `${b.remaining} ${t.unit} ${t.name} sudah ${t.life} hari sejak dibuat. Periksa, lalu catat di Sisa Barang bila dibuang.`,
          route: t.route,
        });
      });
    });
  }

  // 5. Shift yang belum ditutup.
  const open = state.shifts.find((x) => x.status === 'open');
  if (open && s.shiftTime) {
    const at = nextAt(s.shiftTime, now);
    if (at !== null) {
      push({
        key: 'shift',
        at,
        title: 'Shift belum ditutup',
        body: `Shift ${open.cashierName} di ${open.eventName} masih terbuka. Tutup shift dan hitung uang laci.`,
        route: '/',
      });
    }
  }

  // 6. Ringkasan piutang dan utang setiap Senin.
  if (s.keuangan) {
    const receivables = state.sales.filter((x) => isActiveSale(x) && isDelivered(x) && x.remainingDebt > 0);
    const recTotal = receivables.reduce((a, x) => a + x.remainingDebt, 0) + (state.openingReceivables || []).reduce((a, r) => a + Math.max(0, r.totalAmount - r.paidAmount), 0);
    const recCount = receivables.length + (state.openingReceivables || []).filter((r) => r.totalAmount > r.paidAmount).length;
    const payables = state.payables.filter((p) => p.status === 'belum_lunas');
    const payTotal = payables.reduce((a, p) => a + p.totalAmount - p.paidAmount, 0);
    if (recCount || payables.length) {
      const today = new Date(now).getDay();
      const toMonday = (8 - today) % 7;
      let at = timeOnDay(s.reminderTime, toMonday, now);
      if (at !== null && at <= now) at += 7 * DAY;
      if (at !== null) {
        const parts = [
          recCount ? `${recCount} piutang pelanggan belum lunas${total(recTotal)}.` : '',
          payables.length ? `${payables.length} utang ke pemasok belum dibayar${total(payTotal)}.` : '',
        ];
        push({ key: 'keuangan', at, title: 'Piutang dan utang', body: parts.filter(Boolean).join(' '), route: '/keuangan' });
      }
    }
  }

  // 7. Cadangan data setiap tanggal 1.
  if (s.cadangan) {
    const m = s.reminderTime.trim().match(/^(\d{1,2})[.:](\d{2})$/);
    if (m) {
      const d = new Date(now);
      const firstAt = (monthOffset: number) => new Date(d.getFullYear(), d.getMonth() + monthOffset, 1, Number(m[1]), Number(m[2])).getTime();
      const at = firstAt(0) > now ? firstAt(0) : firstAt(1);
      push({
        key: 'cadangan',
        at,
        title: 'Simpan cadangan data',
        body: 'Data usaha tersimpan di HP ini. Simpan cadangannya bulan ini supaya tidak hilang bila HP rusak atau hilang.',
        route: '/pengaturan/sinkron',
      });
    }
  }

  const todaysSales = state.sales.filter((x) => isActiveSale(x) && dayKey(x.createdAt) === dayKey(now));

  // 8. Lupa mencatat: belum ada penjualan sampai jam ini.
  if (s.lupaCatatTime) {
    const today = timeOnDay(s.lupaCatatTime, 0, now);
    if (today !== null) {
      // Hari ini hanya bila memang belum ada penjualan; besok dijadwalkan, dibatalkan saat ada penjualan.
      const at = today > now && todaysSales.length === 0 ? today : today + DAY;
      push({
        key: 'lupa',
        at,
        title: 'Belum ada penjualan tercatat',
        body: 'Hari ini belum ada penjualan di PeKa. Bila sudah berjualan, catat di Kasir supaya laporannya lengkap.',
        route: '/',
      });
    }
  }

  // 9. Ringkasan hari ini, dari data terakhir yang tercatat.
  if (s.ringkasanTime) {
    const at = timeOnDay(s.ringkasanTime, 0, now);
    if (at !== null && at > now) {
      const sum = todaysSales.reduce((a, x) => a + x.totalAmount, 0);
      push({
        key: 'ringkasan',
        at,
        title: 'Ringkasan hari ini',
        body: todaysSales.length
          ? `${todaysSales.length} transaksi tercatat${s.sembunyikanRupiah ? '' : `, penjualan ${formatRp(sum)}`}. Buka Keuangan untuk laba hari ini.`
          : 'Belum ada transaksi tercatat hari ini.',
        route: '/keuangan',
      });
    }
  }

  return out.sort((a, b) => a.at - b.at).slice(0, MAX_SCHEDULED);
}
