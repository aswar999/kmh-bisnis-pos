import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createDemoState } from '../src/data/demoScenarios';
import {
  CREATE_ROWS_SQL,
  emptySnapshot,
  loadStateRows,
  META_KEY,
  quarantineBrokenRows,
  RowDb,
  RowStateSaver,
  saveStateRows,
} from '../src/services/stateRowStore';
import { KmhAppState, SaleTransaction } from '../src/types/models';

const NOW = Date.parse('2026-12-02T12:00:00+07:00');

/** Database SQLite sungguhan (node:sqlite) dengan antarmuka yang sama seperti di HP. */
function openDb(file = ':memory:'): { db: RowDb; raw: DatabaseSync } {
  const raw = new DatabaseSync(file);
  raw.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS kmh_kv_store (k TEXT PRIMARY KEY NOT NULL, v TEXT NOT NULL, updated_at TEXT NOT NULL);
    ${CREATE_ROWS_SQL}
  `);
  const db: RowDb = {
    exec: async (sql) => {
      raw.exec(sql);
    },
    all: async <T>(sql: string, params: (string | number)[] = []) =>
      raw.prepare(sql).all(...params) as T[],
    first: async <T>(sql: string, params: (string | number)[] = []) =>
      (raw.prepare(sql).get(...params) as T | undefined) ?? null,
    run: async (sql, params = []) => {
      raw.prepare(sql).run(...params);
    },
    transaction: async (task) => {
      raw.exec('BEGIN');
      try {
        await task();
        raw.exec('COMMIT');
      } catch (e) {
        raw.exec('ROLLBACK');
        throw e;
      }
    },
  };
  return { db, raw };
}

/** Data kira-kira setahun: demo 30 hari diulang 12 kali dengan id berbeda. */
function yearOfData(): KmhAppState {
  const base = createDemoState('produk', NOW);
  const s: KmhAppState = { ...base, sales: [], cashLedger: [], stockMutations: [], shifts: [] };
  for (let m = 0; m < 12; m++) {
    const p = m === 0 ? '' : `y${m}-`;
    s.sales.push(...base.sales.map((x) => ({ ...x, id: p + x.id, invoiceNumber: p + x.invoiceNumber })));
    s.cashLedger.push(...base.cashLedger.map((x) => ({ ...x, id: p + x.id })));
    s.stockMutations.push(...base.stockMutations.map((x) => ({ ...x, id: p + x.id })));
    s.shifts.push(
      ...base.shifts
        .filter((x) => m === 0 || x.status !== 'open')
        .map((x) => ({ ...x, id: p + x.id }))
    );
  }
  return s;
}

/** Meniru pembaruan state saat satu penjualan dicatat (pola sama dengan KmhStoreContext). */
function addSale(prev: KmhAppState, n: number): KmhAppState {
  const template = prev.sales[0];
  const sale: SaleTransaction = { ...template, id: `baru-${n}`, invoiceNumber: `BARU-${n}` };
  const ledger = { ...prev.cashLedger[0], id: `kas-baru-${n}`, referenceId: sale.id };
  const mat = prev.materials[0];
  return {
    ...prev,
    sales: [sale, ...prev.sales],
    cashLedger: [ledger, ...prev.cashLedger],
    materials: prev.materials.map((m) => (m === mat ? { ...m, stockBasecamp: m.stockBasecamp - 1 } : m)),
  };
}

test('simpan lalu muat menghasilkan state yang sama persis', async () => {
  const { db } = openDb();
  const state = createDemoState('campuran', NOW);
  await saveStateRows(db, state, emptySnapshot());
  const loaded = await loadStateRows(db);
  assert.ok(loaded);
  assert.deepEqual(loaded.state, JSON.parse(JSON.stringify(state)));
});

test('satu penjualan hanya menulis catatan yang berubah, urutan tetap benar', async () => {
  const { db } = openDb();
  const state = yearOfData();
  const first = await saveStateRows(db, state, emptySnapshot());
  const next = addSale(state, 1);
  const res = await saveStateRows(db, next, first.snapshot);
  // penjualan baru, kas baru, satu bahan berubah
  assert.equal(res.stats.rowsWritten, 3);
  assert.equal(res.stats.rowsDeleted, 0);
  assert.equal(res.stats.metaWritten, false);

  const loaded = await loadStateRows(db);
  assert.ok(loaded);
  assert.deepEqual(loaded.state.sales, JSON.parse(JSON.stringify(next.sales)));
  assert.deepEqual(loaded.state.cashLedger, JSON.parse(JSON.stringify(next.cashLedger)));
  assert.deepEqual(loaded.state.materials, JSON.parse(JSON.stringify(next.materials)));
});

test('tambah di belakang dan di depan berganti-ganti tetap urut', async () => {
  const { db } = openDb();
  let state = createDemoState('jasa', NOW);
  let snap = (await saveStateRows(db, state, emptySnapshot())).snapshot;
  for (let i = 0; i < 6; i++) {
    const extra = { ...state.cashLedger[0], id: `ekor-${i}` };
    const lead = { ...state.cashLedger[0], id: `kepala-${i}` };
    state = { ...state, cashLedger: i % 2 ? [lead, ...state.cashLedger] : [...state.cashLedger, extra] };
    const res = await saveStateRows(db, state, snap);
    assert.equal(res.stats.rowsWritten, 1);
    snap = res.snapshot;
  }
  const loaded = await loadStateRows(db);
  assert.deepEqual(loaded?.state.cashLedger, JSON.parse(JSON.stringify(state.cashLedger)));
});

test('sisip di tengah, hapus, dan ubah urutan tetap tersimpan benar', async () => {
  const { db } = openDb();
  let state = createDemoState('produk', NOW);
  let snap = (await saveStateRows(db, state, emptySnapshot())).snapshot;

  // sisip di tengah berkali-kali di tempat yang sama
  for (let i = 0; i < 80; i++) {
    const sales = [...state.sales];
    sales.splice(3, 0, { ...sales[0], id: `tengah-${i}` });
    state = { ...state, sales };
    snap = (await saveStateRows(db, state, snap)).snapshot;
  }
  // hapus dan tambah di akhir
  state = {
    ...state,
    sales: [...state.sales.filter((_, i) => i % 5 !== 0), { ...state.sales[1], id: 'akhir' }],
  };
  snap = (await saveStateRows(db, state, snap)).snapshot;
  // balik urutan (dinomori ulang)
  state = { ...state, cashLedger: [...state.cashLedger].reverse() };
  snap = (await saveStateRows(db, state, snap)).snapshot;
  // nama usaha berubah: hanya meta yang ditulis
  state = { ...state, businessName: 'Usaha Baru' };
  const res = await saveStateRows(db, state, snap);
  assert.equal(res.stats.rowsWritten, 0);
  assert.equal(res.stats.metaWritten, true);

  const loaded = await loadStateRows(db);
  assert.ok(loaded);
  assert.deepEqual(loaded.state, JSON.parse(JSON.stringify(state)));
});

test('setelah dibuka ulang, sisip di tengah dan di depan tetap urut', async () => {
  const { db } = openDb();
  let state = createDemoState('produk', NOW);
  await saveStateRows(db, state, emptySnapshot());
  for (let round = 0; round < 3; round++) {
    const loaded = await loadStateRows(db);
    assert.ok(loaded);
    let snap = loaded.snapshot;
    state = { ...state, ...(loaded.state as KmhAppState) };
    const sales = [...(loaded.state.sales as SaleTransaction[])];
    sales.splice(2, 0, { ...sales[0], id: `tengah-r${round}` });
    state = { ...state, sales: [{ ...sales[0], id: `depan-r${round}` }, ...sales] };
    snap = (await saveStateRows(db, state, snap)).snapshot;
  }
  const final = await loadStateRows(db);
  assert.deepEqual(final?.state.sales, JSON.parse(JSON.stringify(state.sales)));
});

test('daftar tanpa id unik disimpan utuh dan tidak hilang', async () => {
  const { db } = openDb();
  const base = createDemoState('produk', NOW);
  const state = { ...base, payables: [base.payables[0] ?? ({ id: 'x' } as never), { id: 'x' } as never] };
  state.payables[0] = { ...state.payables[0], id: 'x' };
  const res = await saveStateRows(db, state, emptySnapshot());
  const loaded = await loadStateRows(db);
  assert.ok(loaded);
  assert.deepEqual(loaded.state.payables, JSON.parse(JSON.stringify(state.payables)));
  // kembali normal: baris ditulis, salinan di meta hilang
  const fixed = { ...state, payables: [{ ...state.payables[0], id: 'a' }] };
  await saveStateRows(db, fixed, res.snapshot);
  const again = await loadStateRows(db);
  assert.deepEqual(again?.state.payables, JSON.parse(JSON.stringify(fixed.payables)));
});

test('antrean simpan menggabungkan simpanan beruntun dan tidak kehilangan perubahan', async () => {
  const { db } = openDb();
  const saver = new RowStateSaver(async () => db);
  let state = createDemoState('produk', NOW);
  const saves: Promise<void>[] = [];
  for (let i = 0; i < 20; i++) {
    state = addSale(state, i);
    saves.push(saver.save(state));
  }
  await Promise.all(saves);
  await saver.flush();
  const loaded = await loadStateRows(db);
  assert.equal(loaded?.state.sales?.length, state.sales.length);
  assert.equal(loaded?.state.sales?.[0].id, 'baru-19');
});

test('transaksi gagal tidak merusak data; simpanan berikutnya menyusulkan perubahan', async () => {
  const { db } = openDb();
  let fail = true;
  const flaky: RowDb = {
    ...db,
    run: async (sql, params) => {
      if (fail && sql.includes('kmh_state_rows')) throw new Error('disk penuh');
      return db.run(sql, params);
    },
  };
  const state = createDemoState('produk', NOW);
  const first = await saveStateRows(db, state, emptySnapshot());
  const errors: unknown[] = [];
  const saver = new RowStateSaver(async () => flaky, first.snapshot, undefined, (e) => errors.push(e));
  const s1 = addSale(state, 1);
  await saver.save(s1);
  assert.equal(errors.length, 1);
  assert.equal((await loadStateRows(db))?.state.sales?.length, state.sales.length);
  fail = false;
  const s2 = addSale(s1, 2);
  await saver.save(s2);
  const loaded = await loadStateRows(db);
  assert.deepEqual(loaded?.state.sales, JSON.parse(JSON.stringify(s2.sales)));
});

test('ukur: data setahun, format lama vs format baris (file sungguhan)', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'peka-bench-'));
  try {
    const { db, raw } = openDb(join(dir, 'bench.db'));
    let state = yearOfData();
    const blob = JSON.stringify(state);
    t.diagnostic(
      `data setahun: ${(blob.length / 1e6).toFixed(1)} MB, ${state.sales.length} penjualan, ` +
        `${state.cashLedger.length} catatan kas, ${state.stockMutations.length} mutasi stok`
    );

    const oldTimes: number[] = [];
    for (let i = 0; i < 5; i++) {
      const s = addSale(state, 1000 + i);
      const t0 = performance.now();
      raw
        .prepare('INSERT OR REPLACE INTO kmh_kv_store (k, v, updated_at) VALUES (?, ?, ?);')
        .run('kmh_app_state_v1', JSON.stringify(s), new Date().toISOString());
      oldTimes.push(performance.now() - t0);
    }

    const t0 = performance.now();
    let snap = (await saveStateRows(db, state, emptySnapshot())).snapshot;
    const migrateMs = performance.now() - t0;

    const newTimes: number[] = [];
    for (let i = 0; i < 5; i++) {
      state = addSale(state, i);
      const t1 = performance.now();
      snap = (await saveStateRows(db, state, snap)).snapshot;
      newTimes.push(performance.now() - t1);
    }
    const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
    t.diagnostic(`format lama, per penjualan: ${median(oldTimes).toFixed(1)} ms (median)`);
    t.diagnostic(`pindah sekali ke format baris: ${migrateMs.toFixed(0)} ms`);
    t.diagnostic(`format baris, per penjualan: ${median(newTimes).toFixed(1)} ms (median)`);
    raw.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('satu catatan rusak dilewati, catatan lain tetap termuat, lalu dipindahkan keluar', async () => {
  const { db, raw } = openDb();
  const state = createDemoState('produk', NOW);
  await saveStateRows(db, state, emptySnapshot());
  const victim = raw.prepare("SELECT seq FROM kmh_state_rows WHERE coll = 'sales' ORDER BY seq LIMIT 1").get() as { seq: number };
  raw.prepare('UPDATE kmh_state_rows SET v = ? WHERE coll = ? AND seq = ?').run('{"id": "terpotong', 'sales', victim.seq);

  const loaded = await loadStateRows(db);
  assert.ok(loaded);
  assert.equal(loaded.metaBroken, false);
  assert.equal(loaded.broken.length, 1);
  assert.equal(loaded.state.sales?.length, state.sales.length - 1);
  assert.equal(loaded.state.businessName, state.businessName);
  assert.equal(loaded.state.cashLedger?.length, state.cashLedger.length);

  await quarantineBrokenRows(db, loaded.broken, '2026-12-05T03:00:00.000Z');
  const copy = raw.prepare("SELECT v FROM kmh_kv_store WHERE k LIKE 'kmh_rows_rusak_%'").get() as { v: string };
  assert.match(copy.v, /terpotong/);
  const again = await loadStateRows(db);
  assert.equal(again?.broken.length, 0);
  assert.equal(again?.state.sales?.length, state.sales.length - 1);
});

test('info usaha rusak: catatan tetap termuat, info usaha ditulis ulang saat simpan berikutnya', async () => {
  const { db, raw } = openDb();
  const state = createDemoState('produk', NOW);
  await saveStateRows(db, state, emptySnapshot());
  raw.prepare('UPDATE kmh_kv_store SET v = ? WHERE k = ?').run('{"fields": {"businessName": "Kedai', META_KEY);

  const loaded = await loadStateRows(db);
  assert.ok(loaded);
  assert.equal(loaded.metaBroken, true);
  assert.equal(loaded.state.sales?.length, state.sales.length);
  const fixed = { ...state, ...loaded.state, businessName: 'Diisi Ulang' } as KmhAppState;
  await saveStateRows(db, fixed, loaded.snapshot);
  const again = await loadStateRows(db);
  assert.equal(again?.metaBroken, false);
  assert.equal(again?.state.businessName, 'Diisi Ulang');
});

test('simpanan yang gagal dicoba lagi otomatis sampai berhasil', async () => {
  const { db } = openDb();
  let failures = 2;
  const flaky: RowDb = {
    ...db,
    run: async (sql, params) => {
      if (failures > 0 && sql.includes('kmh_state_rows')) {
        failures--;
        throw new Error('database or disk is full');
      }
      return db.run(sql, params);
    },
  };
  const errors: unknown[] = [];
  let saved = 0;
  const saver = new RowStateSaver(async () => flaky, emptySnapshot(), () => saved++, (e) => errors.push(e), 5);
  const state = createDemoState('produk', NOW);
  await saver.save(state);
  for (let i = 0; i < 50 && saved === 0; i++) await new Promise((r) => setTimeout(r, 10));
  assert.equal(errors.length, 2);
  assert.equal(saved, 1);
  assert.equal((await loadStateRows(db))?.state.sales?.length, state.sales.length);
});
