import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { createDemoState } from '../src/data/demoScenarios';
import { DEFAULT_NOTIFICATION_SETTINGS, MAX_SCHEDULED, NotificationSettings, planReminders } from '../src/utils/reminders';
import { parseWhatsNew } from '../src/utils/releaseNotes';

// Pukul 10 pagi waktu HP, supaya jam pengingat 07.00 hari ini sudah lewat.
const NOW = (() => {
  const d = new Date(2026, 11, 4, 10, 0, 0, 0);
  return d.getTime();
})();
const on: NotificationSettings = { ...DEFAULT_NOTIFICATION_SETTINGS, enabled: true, reminderTime: '07.00' };

test('pengingat mati atau tanpa jam harian tidak menjadwalkan apa pun', () => {
  const s = createDemoState('produk', NOW);
  assert.deepEqual(planReminders(s, { ...on, enabled: false }, NOW), []);
  assert.deepEqual(planReminders(s, { ...on, reminderTime: '' }, NOW), []);
});

test('jadwal hanya di masa depan, kuncinya unik, urut, dan tidak melebihi batas', () => {
  const s = createDemoState('produk', NOW);
  const plan = planReminders(s, on, NOW);
  assert.ok(plan.length > 0);
  assert.ok(plan.length <= MAX_SCHEDULED);
  assert.ok(plan.every((r) => r.at > NOW));
  assert.equal(new Set(plan.map((r) => r.key)).size, plan.length);
  for (let i = 1; i < plan.length; i++) assert.ok(plan[i - 1].at <= plan[i].at);
});

test('pesanan besok diingatkan pada jam harian berikutnya dan membuka layar Pesanan', () => {
  const s = createDemoState('produk', NOW);
  const plan = planReminders(s, on, NOW);
  const first = plan.find((r) => r.key.startsWith('pesanan:'));
  assert.ok(first, 'ada pengingat pesanan');
  assert.equal(first!.route, '/pesanan');
  assert.equal(new Date(first!.at).getHours(), 7);
  assert.match(first!.body, /Bu Rina/);
});

test('jenis yang dimatikan tidak dijadwalkan', () => {
  const s = createDemoState('produk', NOW);
  const plan = planReminders(s, { ...on, pesanan: false, cadangan: false }, NOW);
  assert.ok(!plan.some((r) => r.key.startsWith('pesanan:')));
  assert.ok(!plan.some((r) => r.key === 'cadangan'));
});

test('cadangan data diingatkan tanggal 1 dan membuka Cadangan Data', () => {
  const plan = planReminders(createDemoState('produk', NOW), on, NOW);
  const c = plan.find((r) => r.key === 'cadangan');
  assert.ok(c);
  assert.equal(new Date(c!.at).getDate(), 1);
  assert.equal(c!.route, '/pengaturan/sinkron');
});

test('shift yang masih terbuka diingatkan pada jam pilihan pengguna', () => {
  const s = createDemoState('produk', NOW);
  const plan = planReminders(s, { ...on, shiftTime: '21.00' }, NOW);
  const r = plan.find((x) => x.key === 'shift');
  assert.ok(r);
  assert.equal(new Date(r!.at).getHours(), 21);
  assert.ok(!planReminders(s, on, NOW).some((x) => x.key === 'shift'), 'kosong berarti mati');
});

test('angka rupiah bisa disembunyikan dari notifikasi', () => {
  const s = createDemoState('produk', NOW);
  const hidden = planReminders(s, { ...on, sembunyikanRupiah: true, ringkasanTime: '21.00' }, NOW);
  assert.ok(hidden.every((r) => !/Rp/.test(r.body)));
});

test('mode privasi juga menyembunyikan nama pemesan di notifikasi pesanan', () => {
  const s = createDemoState('produk', NOW);
  const base = s.sales.find((x) => !x.voidedAt)!;
  const besok = new Date(NOW + 86_400_000).toISOString();
  s.sales = [{ ...base, id: 'sal-pesan', fulfillment: 'pesanan', dueAt: besok, customerName: 'Bu Sri Lestari' }, ...s.sales];
  const shown = planReminders(s, on, NOW).filter((r) => r.key.startsWith('pesanan:'));
  assert.ok(shown.some((r) => r.body.includes('Bu Sri Lestari')), 'biasanya nama tampil');
  const hidden = planReminders(s, { ...on, sembunyikanRupiah: true }, NOW).filter((r) => r.key.startsWith('pesanan:'));
  assert.ok(hidden.length > 0);
  assert.ok(hidden.every((r) => !r.body.includes('Bu Sri Lestari')), 'nama tidak tampil');
  assert.ok(hidden.some((r) => /1 pesanan/.test(r.body)));
});

test('Apa yang Baru: judul versi dan petunjuk unduhan dilewati, tanda Markdown dibuang', () => {
  const body = [
    '## Versi 1.5.0',
    'Pembaruan **kecil**.',
    '### Diskon dan promo',
    '- Diskon `persen` di Kasir.',
    '* Promo tersimpan.',
    '---',
    '- Untuk pemilik usaha dan kasir: unduh peka-release-v1.5.0.apk.',
  ].join('\n');
  assert.deepEqual(parseWhatsNew(body), [
    { items: ['Pembaruan kecil.'] },
    { heading: 'Diskon dan promo', items: ['Diskon persen di Kasir.', 'Promo tersimpan.'] },
  ]);
  assert.deepEqual(parseWhatsNew(''), []);
});

test('skrip catatan rilis mengambil bagian versi yang diminta', () => {
  const script = path.join(__dirname, '..', '..', 'scripts', 'release-notes.js');
  const out = execFileSync('node', [script, '1.4.0'], { encoding: 'utf8' });
  assert.match(out, /Tampilan dan kemudahan/);
  assert.ok(!/## Versi/.test(out));
  const sections = parseWhatsNew(out);
  assert.ok(sections.length > 1);
  assert.ok(sections.every((s) => s.items.every((i) => !/\.apk/.test(i))));
});
