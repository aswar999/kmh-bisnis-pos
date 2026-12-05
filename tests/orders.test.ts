import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDemoState } from '../src/data/demoScenarios';
import { applyMarkDelivered } from '../src/utils/ledgerOps';
import { normalizeWaPhone } from '../src/utils/formatters';
import {
  cleanDueTime,
  dayKey,
  describeOrder,
  dueDateFromToday,
  groupOpenOrders,
  orderGroup,
  orderGroupLabel,
  needsConfirmation,
  orderPlan,
  orderReminderText,
} from '../src/utils/orders';
import { computeSakReportFor } from '../src/utils/report';
import { stockMismatches } from '../src/utils/stockLedger';

const NOW = new Date(2026, 11, 4, 13, 0).getTime();
const DAY = 86_400_000;

test('nomor WhatsApp dibersihkan dari spasi dan tanda strip', () => {
  assert.equal(normalizeWaPhone('0812-3456 7890'), '6281234567890');
  assert.equal(normalizeWaPhone('+62 812 3456'), '628123456');
  assert.equal(normalizeWaPhone(''), '');
});

test('jam ambil dirapikan, yang tidak sah ditolak', () => {
  assert.equal(cleanDueTime('14.00'), '14.00');
  assert.equal(cleanDueTime('9'), '09.00');
  assert.equal(cleanDueTime('7:30'), '07.30');
  assert.equal(cleanDueTime('25.00'), '');
  assert.equal(cleanDueTime('siang'), '');
});

test('pesanan dikelompokkan menurut tanggal ambil', () => {
  assert.equal(orderGroup({ dueAt: dueDateFromToday(-1, NOW) }, NOW), 'terlambat');
  assert.equal(orderGroup({ dueAt: dueDateFromToday(0, NOW) }, NOW), 'hari_ini');
  assert.equal(orderGroup({ dueAt: dueDateFromToday(1, NOW) }, NOW), 'besok');
  assert.equal(orderGroup({ dueAt: dueDateFromToday(5, NOW) }, NOW), 'minggu_ini');
  assert.equal(orderGroup({ dueAt: dueDateFromToday(7, NOW) }, NOW), 'minggu_ini');
  assert.equal(orderGroup({ dueAt: dueDateFromToday(8, NOW) }, NOW), 'bulan:2026-12');
  assert.equal(orderGroup({ dueAt: dueDateFromToday(95, NOW) }, NOW), 'bulan:2027-03');
  assert.equal(orderGroupLabel('bulan:2027-03'), 'Maret 2027');
  assert.equal(orderGroupLabel('minggu_ini'), '7 Hari ke Depan');
  assert.equal(orderGroup({}, NOW), 'tanpa_tanggal');
});

test('contoh Kedai Kopi: pesanan menunggu tampil per hari, yang sudah diserahkan tidak', () => {
  const s = createDemoState('produk', NOW);
  const groups = groupOpenOrders(s, NOW);
  const names = groups.flatMap((g) => g.orders.map((o) => `${g.group}:${o.customerName}`));
  assert.ok(names.includes('hari_ini:Arisan RT 05'));
  assert.ok(names.includes('besok:Bu Rina'));
  assert.ok(!names.some((n) => n.includes('Kantor Kelurahan')));
  const rina = groups.flatMap((g) => g.orders).find((o) => o.customerName === 'Bu Rina')!;
  assert.match(describeOrder(rina, NOW), /Bu Rina, diambil besok pukul 10\.00\. 20 Kopsuren Botol\. sudah lunas\./);
  const msg = orderReminderText(rina, s.businessName, NOW);
  assert.match(msg, /Jadwal ambil atau kirim: besok pukul 10\.00/);
});

test('pesanan lunas di depan: titipan pelanggan dulu, penjualan saat diserahkan', () => {
  const s = createDemoState('produk', NOW);
  const rina = s.sales.find((x) => x.customerName === 'Bu Rina')!;
  assert.equal(rina.fulfillment, 'pesanan');
  assert.equal(rina.remainingDebt, 0);
  const before = computeSakReportFor(s, {}, 'all');
  assert.ok(before.customerDeposits >= rina.amountPaid);

  const after = applyMarkDelivered(s, rina.id, 'Dina', new Date(NOW + DAY).toISOString(), (p) => `${p}-uji`);
  const r = computeSakReportFor(after, {}, 'all');
  assert.equal(r.grossRevenue - before.grossRevenue, rina.subtotal);
  assert.equal(before.customerDeposits - r.customerDeposits, rina.amountPaid);
  assert.deepEqual(stockMismatches(after), []);
});

test('rekap besok: barang yang perlu dibuat dan bahan yang dibutuhkan', () => {
  const s = createDemoState('produk', NOW);
  const besok = orderPlan(s, { from: dayKey(NOW + DAY), to: dayKey(NOW + DAY) }, NOW);
  assert.equal(besok.orders.length, 1);
  const botol = besok.items.find((i) => i.catalogItemId === 'cat-botol')!;
  assert.equal(botol.ordered, 20);
  assert.equal(botol.produced, true);
  assert.equal(botol.toMake, Math.max(0, 20 - (botol.inStock || 0)));
  if ((botol.toMake || 0) > 0) assert.ok(besok.materials.some((m) => m.name === 'Botol Plastik 250 ml'));

  const hariIni = orderPlan(s, { from: dayKey(NOW), to: dayKey(NOW) }, NOW);
  const gelas = hariIni.items.find((i) => i.catalogItemId === 'cat-kopsuren')!;
  assert.equal(gelas.ordered, 15);
  assert.equal(gelas.toMake, undefined);
  const kopi = hariIni.materials.find((m) => m.name === 'Biji Kopi')!;
  assert.equal(kopi.need, 15 * 13);
});

test('pesanan jangka panjang: per bulan, dan perlu dikonfirmasi saat tinggal 7 hari dan belum lunas', () => {
  const s = createDemoState('jasa_besar', NOW);
  const groups = groupOpenOrders(s, NOW);
  const laras = groups.find((g) => g.orders.some((o) => o.customerName === 'Mbak Laras'));
  assert.equal(laras?.group, 'bulan:2027-03');
  const kirana = s.sales.find((x) => x.customerName === 'Mbak Kirana')!;
  assert.equal(needsConfirmation(kirana, NOW), true);
  assert.match(describeOrder(kirana, NOW), /Perlu dikonfirmasi ke pemesan\./);
  const larasSale = s.sales.find((x) => x.customerName === 'Mbak Laras')!;
  assert.equal(needsConfirmation(larasSale, NOW), false);
  assert.equal(needsConfirmation({ dueAt: dueDateFromToday(3, NOW), remainingDebt: 0 }, NOW), false);
  // Kelompok urut dari yang paling dekat.
  const order = groups.map((g) => g.group);
  assert.ok(order.indexOf('minggu_ini') < order.indexOf('bulan:2027-03'));
});

test('rekap 7 hari menjumlah semua pesanan minggu ini', () => {
  const s = createDemoState('produk', NOW);
  const week = orderPlan(s, { from: dayKey(NOW), to: dayKey(NOW + 6 * DAY) }, NOW);
  assert.equal(week.orders.length, 2);
});

import { dueWords } from '../src/utils/orders';

test('pesanan jasa dijadwalkan, pesanan barang diambil', () => {
  assert.equal(dueWords([{ kind: 'jasa_layanan' }]).verb, 'dijadwalkan');
  assert.equal(dueWords([{ kind: 'jasa_layanan' }, { kind: 'barang_jadi' }]).verb, 'diambil', 'campuran memakai kata barang');
  assert.equal(dueWords([{ kind: 'racikan_resep' }]).label, 'Diambil');
});

import { orderPlan as planOf } from '../src/utils/orders';
import { createDemoState as demoOf } from '../src/data/demoScenarios';

test('Yang Perlu Disiapkan menghitung bahan dari pilihan pesanan', () => {
  const s = demoOf('produk');
  const mat = s.materials.find((m) => !m.madeFrom)!;
  const base = s.sales.find((x) => !x.voidedAt && x.lines.length)!;
  const besok = new Date(Date.now() + 86_400_000).toISOString();
  const order = {
    ...base,
    id: 'pesan-uji',
    fulfillment: 'pesanan' as const,
    dueAt: besok,
    lines: [{ ...base.lines[0], quantity: 3, packContains: undefined, options: [{ group: 'Tambahan', name: 'Uji', priceDelta: 0, materials: [{ rawMaterialId: mat.id, amount: 10 }] }] }],
  };
  const tanpa = planOf({ ...s, sales: [{ ...order, lines: [{ ...order.lines[0], options: undefined }] }] }, { from: '2000-01-01', to: '2100-01-01' });
  const dengan = planOf({ ...s, sales: [order] }, { from: '2000-01-01', to: '2100-01-01' });
  const need = (p: ReturnType<typeof planOf>) => p.materials.find((m) => m.id === mat.id)?.need || 0;
  assert.equal(Math.round(need(dengan) - need(tanpa)), 30, '3 x 10');
});
