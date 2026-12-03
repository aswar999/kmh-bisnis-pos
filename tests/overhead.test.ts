import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDemoState, DEMO_SCENARIOS } from '../src/data/demoScenarios';
import { checkMonthlyAnswer, computeOverhead } from '../src/utils/overhead';

// Pertengahan bulan supaya simulasi punya beberapa hari catatan
const NOW = Date.parse('2026-12-20T12:00:00+07:00');

test('biaya lain diambil dari catatan dan penyusutan, bukan isian bebas', () => {
  const s = createDemoState('produk', NOW);
  const r = computeOverhead(s, NOW);
  const keys = r.sources.map((x) => x.key);
  assert.ok(keys.includes('sewa_dan_bazar'), 'sewa dari catatan');
  assert.ok(keys.includes('penyusutan'), 'penyusutan mesin espresso');
  assert.ok(!keys.includes('belanja_bahan_baku'), 'belanja bahan tidak dihitung dua kali');
  assert.equal(r.totalMonthly, r.sources.reduce((a, x) => a + x.amount, 0));
  assert.deepEqual(r.missing, [], 'sewa dan listrik sudah tercatat, tidak ditanyakan');
});

test('cara sesuai harga: semua menu menanggung persentase yang sama', () => {
  const s = createDemoState('produk', NOW);
  const r = computeOverhead(s, NOW, { method: 'harga' });
  const esteh = r.items.find((i) => i.itemId === 'cat-esteh')!;
  const bubuk = r.items.find((i) => i.itemId === 'cat-bubuk')!;
  assert.ok(Math.abs(esteh.overheadPerUnit / esteh.price - bubuk.overheadPerUnit / bubuk.price) < 0.01);
  assert.ok(bubuk.overheadPerUnit > esteh.overheadPerUnit);
});

test('cara rata: semua menu menanggung rupiah yang sama', () => {
  const s = createDemoState('produk', NOW);
  const r = computeOverhead(s, NOW, { method: 'rata' });
  const values = new Set(r.items.map((i) => i.overheadPerUnit));
  assert.equal(values.size, 1);
});

test('jasa berwaktu dibagi sesuai lama pengerjaan', () => {
  const s = createDemoState('campuran', NOW);
  s.catalog.find((c) => c.id === 'cat-pijat30')!.durationMinutes = 30;
  s.catalog.find((c) => c.id === 'cat-pijat60')!.durationMinutes = 60;
  const r = computeOverhead(s, NOW);
  const p30 = r.items.find((i) => i.itemId === 'cat-pijat30')!;
  const p60 = r.items.find((i) => i.itemId === 'cat-pijat60')!;
  assert.equal(p30.basis, 'durasi');
  assert.ok(Math.abs(p60.overheadPerUnit - 2 * p30.overheadPerUnit) <= 1, 'pijat 60 menit menanggung dua kali lipat');
});

test('biaya yang belum tercatat ditanyakan, lalu jawabannya ikut dihitung', () => {
  const s = createDemoState('produk', NOW);
  s.overheadSettings = undefined;
  s.cashLedger = s.cashLedger.filter((l) => l.category !== 'sewa_dan_bazar');
  const before = computeOverhead(s, NOW);
  assert.ok(before.missing.includes('sewa'));
  const after = computeOverhead(s, NOW, { extraMonthly: { sewa: 750_000 }, ownerWageMonthly: 3_000_000 });
  assert.ok(!after.missing.includes('sewa'));
  assert.equal(after.totalMonthly, before.totalMonthly + 750_000 + 3_000_000);
});

test('titik impas dan saran harga masuk akal', () => {
  const s = createDemoState('produk_besar', NOW);
  const r = computeOverhead(s, NOW);
  assert.ok(r.breakEvenRevenueMonthly && r.breakEvenRevenueMonthly > r.totalMonthly, 'omzet impas lebih besar dari biaya lain');
  assert.ok(r.breakEvenUnitsPerDay && r.breakEvenUnitsPerDay > 0);
  r.items.forEach((i) => {
    if (i.suggestedPrice !== null && i.fullCost !== null) assert.ok(i.suggestedPrice > i.materialCost! + i.overheadPerUnit);
  });
});

test('data sedikit ditandai perkiraan sementara', () => {
  const t = Date.parse('2026-12-02T12:00:00+07:00');
  const full = createDemoState('produk', t);
  // Usaha yang baru mencatat lima hari
  const since = new Date(t - 5 * 86_400_000).toISOString();
  const s = { ...full, sales: full.sales.filter((x) => x.createdAt >= since) };
  const r = computeOverhead(s, t);
  assert.equal(r.provisional, true);
  assert.ok(r.warnings.some((w) => w.includes('perkiraan sementara')));
});

test('jawaban yang tidak wajar ditolak', () => {
  assert.ok(checkMonthlyAnswer(-5, 'Sewa', 1_000_000));
  assert.ok(checkMonthlyAnswer(500, 'Sewa', 1_000_000));
  assert.ok(checkMonthlyAnswer(50_000_000, 'Sewa', 1_000_000));
  assert.equal(checkMonthlyAnswer(750_000, 'Sewa', 30_000_000), null);
  assert.equal(checkMonthlyAnswer(0, 'Sewa', 30_000_000), null);
});

test('semua simulasi sudah menjawab Hitung Biaya Lain dan tidak ada pertanyaan tersisa', () => {
  for (const sc of DEMO_SCENARIOS) {
    const s = createDemoState(sc.id, NOW);
    assert.ok(s.overheadSettings?.reviewedAt, `${sc.id} sudah ditinjau`);
    const r = computeOverhead(s, NOW);
    assert.deepEqual(r.missing, [], `${sc.id} tanpa pertanyaan tersisa`);
    assert.ok(r.totalMonthly > 0 && r.items.length > 0, `${sc.id} punya hasil`);
    assert.ok(r.items.every((i) => i.fullCost === null || i.fullCost >= (i.materialCost ?? 0)), `${sc.id} modal penuh >= modal bahan`);
    // Jasa yang punya lama pengerjaan dibagi sesuai waktu
    s.catalog
      .filter((c) => c.kind === 'jasa_layanan' && c.durationMinutes)
      .forEach((c) => {
        const it = r.items.find((x) => x.itemId === c.id);
        if (it && r.perMinute > 0) assert.equal(it.basis, 'durasi', `${sc.id} ${c.id}`);
      });
  }
});

test('hibah dan pinjaman tidak ikut omzet; bunga pinjaman ikut biaya lain', () => {
  const s = createDemoState('produk_besar', NOW);
  const r = computeOverhead(s, NOW);
  const noFunding = computeOverhead(
    { ...s, cashLedger: s.cashLedger.filter((e) => e.category !== 'pinjaman_masuk' && e.category !== 'hibah_bantuan') },
    NOW
  );
  assert.equal(r.revenueMonthly, noFunding.revenueMonthly);
  assert.ok(r.sources.some((x) => x.key === 'bunga_pinjaman'), 'bunga KUR dihitung');
});
