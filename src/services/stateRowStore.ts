import { KmhAppState } from '../types/models';

/**
 * Penyimpanan data usaha per baris.
 *
 * Dulu seluruh KmhAppState ditulis ulang sebagai satu teks JSON setiap kali ada
 * perubahan. Dengan data setahun itu berarti puluhan MB per transaksi.
 * Sekarang setiap daftar (penjualan, buku kas, mutasi stok, dan lainnya) disimpan
 * satu baris per catatan. Saat menyimpan, hanya catatan yang berubah yang ditulis.
 *
 * Perubahan dikenali dari referensi objek: semua pembaruan state membuat objek baru
 * untuk catatan yang berubah dan memakai ulang objek lama untuk yang tidak berubah.
 *
 * Modul ini tidak bergantung pada React Native supaya bisa diuji di Node.
 */

/** Daftar dalam state yang disimpan satu baris per catatan (kunci: field `id`). */
export const ROW_COLLECTIONS = [
  'units',
  'operators',
  'suppliers',
  'materials',
  'stockMutations',
  'recipes',
  'catalog',
  'wallets',
  'shifts',
  'sales',
  'cashLedger',
  'payables',
  'fixedAssets',
] as const;

export type RowCollection = (typeof ROW_COLLECTIONS)[number];

export const ROWS_TABLE = 'kmh_state_rows';
export const META_KEY = 'kmh_app_state_v2_meta';

/** Jumlah baris per perintah SQL (4 parameter per baris, jauh di bawah batas SQLite). */
const BATCH_ROWS = 200;

/** Antarmuka database minimal; dipenuhi expo-sqlite di HP dan node:sqlite di tes. */
export interface RowDb {
  exec(sql: string): Promise<void>;
  all<T>(sql: string, params?: (string | number)[]): Promise<T[]>;
  first<T>(sql: string, params?: (string | number)[]): Promise<T | null>;
  run(sql: string, params?: (string | number)[]): Promise<void>;
  transaction(task: () => Promise<void>): Promise<void>;
}

export const CREATE_ROWS_SQL = `
  CREATE TABLE IF NOT EXISTS ${ROWS_TABLE} (
    coll TEXT NOT NULL,
    id TEXT NOT NULL,
    seq INTEGER NOT NULL,
    v TEXT NOT NULL,
    PRIMARY KEY (coll, id)
  ) WITHOUT ROWID;
`;

interface MetaRecord {
  /** Field selain daftar baris (nama usaha, pengaturan biaya lain, dsb.). */
  fields: Record<string, unknown>;
  /** Daftar yang ada di state dan disimpan sebagai baris. */
  rowCollections: RowCollection[];
}

interface CollSnapshot {
  arr: readonly unknown[];
  /** id -> objek terakhir yang tersimpan dan urutannya. */
  byId: Map<string, { obj: unknown; seq: number }>;
  minSeq: number;
  maxSeq: number;
}

function seqRange(byId: Map<string, { seq: number }>): { minSeq: number; maxSeq: number } {
  let minSeq = Infinity;
  let maxSeq = -Infinity;
  byId.forEach(({ seq }) => {
    if (seq < minSeq) minSeq = seq;
    if (seq > maxSeq) maxSeq = seq;
  });
  return { minSeq: minSeq === Infinity ? 0 : minSeq, maxSeq: maxSeq === -Infinity ? -1 : maxSeq };
}

/** Gambaran isi database terakhir, untuk mencari selisih saat menyimpan. */
export interface PersistedSnapshot {
  meta: string;
  colls: Map<RowCollection, CollSnapshot>;
}

export interface SaveStats {
  rowsWritten: number;
  rowsDeleted: number;
  metaWritten: boolean;
}

function isRowCollection(key: string): key is RowCollection {
  return (ROW_COLLECTIONS as readonly string[]).includes(key);
}

function idOf(el: unknown): unknown {
  return (el as { id?: unknown } | null)?.id;
}

/** Daftar hanya bisa disimpan per baris bila setiap catatan punya id teks yang unik. */
function hasUniqueIds(arr: readonly unknown[]): boolean {
  const seen = new Set<string>();
  for (const el of arr) {
    const id = idOf(el);
    if (typeof id !== 'string' || seen.has(id)) return false;
    seen.add(id);
  }
  return true;
}

export function emptySnapshot(): PersistedSnapshot {
  return { meta: '', colls: new Map() };
}

/**
 * Menentukan nomor urut untuk catatan baru tanpa mengubah nomor urut catatan lama.
 * Catatan baru di depan (pola `[baru, ...lama]`) mendapat nomor lebih kecil,
 * di belakang lebih besar, di tengah nomor kosong di antaranya.
 * Nomor urut selalu bilangan bulat supaya tersimpan dan terbaca persis sama.
 * Mengembalikan null bila urutan lama berubah atau tidak ada nomor kosong,
 * sehingga daftar itu dinomori ulang.
 */
function assignSeqs(ids: string[], prev: CollSnapshot | undefined): number[] | null {
  const seqs: number[] = new Array(ids.length);
  const known: number[] = [];
  ids.forEach((id, i) => {
    const old = prev?.byId.get(id);
    if (old) {
      seqs[i] = old.seq;
      known.push(i);
    }
  });
  if (known.length === 0) return ids.map((_, i) => i);
  for (let k = 1; k < known.length; k++) {
    if (!(seqs[known[k]] > seqs[known[k - 1]])) return null;
  }
  // Isi celah sebelum, di antara, dan sesudah catatan lama.
  let prevIdx = -1;
  for (let k = 0; k <= known.length; k++) {
    const nextIdx = k < known.length ? known[k] : ids.length;
    const gap = nextIdx - prevIdx - 1;
    if (gap > 0) {
      const lo = prevIdx >= 0 ? seqs[prevIdx] : undefined;
      const hi = nextIdx < ids.length ? seqs[nextIdx] : undefined;
      for (let j = 0; j < gap; j++) {
        let s: number;
        if (lo === undefined) s = (hi as number) - (gap - j);
        else if (hi === undefined) s = lo + 1 + j;
        else s = lo + 1 + j;
        if (hi !== undefined && !(s < hi)) return null; // tidak ada nomor kosong
        seqs[prevIdx + 1 + j] = s;
      }
    }
    prevIdx = nextIdx;
  }
  return seqs;
}

type Row = (string | number)[];

interface CollPlan {
  upserts: Row[];
  deletes: Row[];
  /** Dijalankan setelah transaksi berhasil untuk memperbarui snapshot. */
  apply: () => CollSnapshot;
}

/**
 * Jalur cepat untuk pola paling sering: catatan baru ditambahkan di depan
 * (`[baru, ...lama]`) atau di belakang (`[...lama, baru]`) tanpa mengubah yang lama.
 * Hanya membandingkan referensi objek, tanpa membuat peta baru.
 */
function planAddOnly(coll: RowCollection, arr: readonly unknown[], prev: CollSnapshot): CollPlan | null {
  const k = arr.length - prev.arr.length;
  if (k <= 0) return null;
  let offset = -1;
  if (arr[k] === prev.arr[0] && arr[arr.length - 1] === prev.arr[prev.arr.length - 1]) offset = k;
  else if (arr[0] === prev.arr[0] && arr[prev.arr.length - 1] === prev.arr[prev.arr.length - 1]) offset = 0;
  if (offset < 0) return null;
  for (let i = 0; i < prev.arr.length; i++) {
    if (arr[offset + i] !== prev.arr[i]) return null;
  }
  const newStart = offset === 0 ? prev.arr.length : 0;
  const added = new Set<string>();
  const upserts: Row[] = [];
  for (let j = 0; j < k; j++) {
    const el = arr[newStart + j];
    const id = idOf(el);
    if (typeof id !== 'string' || added.has(id) || prev.byId.has(id)) return null;
    added.add(id);
    const seq = offset === 0 ? prev.maxSeq + 1 + j : prev.minSeq - k + j;
    upserts.push([coll, id, seq, JSON.stringify(el)]);
  }
  return {
    upserts,
    deletes: [],
    apply: () => {
      upserts.forEach((r, j) => prev.byId.set(r[1] as string, { obj: arr[newStart + j], seq: r[2] as number }));
      return {
        arr,
        byId: prev.byId,
        minSeq: offset === 0 ? prev.minSeq : prev.minSeq - k,
        maxSeq: offset === 0 ? prev.maxSeq + k : prev.maxSeq,
      };
    },
  };
}

/** Jalur umum: ubah, hapus, sisip di mana saja, atau ubah urutan. */
function planGeneral(coll: RowCollection, arr: readonly unknown[], prev: CollSnapshot | undefined): CollPlan | null {
  if (!hasUniqueIds(arr)) return null;
  const ids = arr.map((el) => idOf(el) as string);
  let seqs = assignSeqs(ids, prev);
  const renumber = seqs === null;
  if (!seqs) seqs = ids.map((_, i) => i);
  const upserts: Row[] = [];
  const deletes: Row[] = [];
  const byId = new Map<string, { obj: unknown; seq: number }>();
  arr.forEach((el, i) => {
    const id = ids[i];
    const old = prev?.byId.get(id);
    const seq = (seqs as number[])[i];
    if (renumber || !old || old.obj !== el || old.seq !== seq) {
      upserts.push([coll, id, seq, JSON.stringify(el)]);
    }
    byId.set(id, { obj: el, seq });
  });
  prev?.byId.forEach((_, id) => {
    if (!byId.has(id)) deletes.push([coll, id]);
  });
  return { upserts, deletes, apply: () => ({ arr, byId, ...seqRange(byId) }) };
}

/**
 * Menulis hanya bagian state yang berbeda dari snapshot, dalam satu transaksi.
 * Snapshot diperbarui hanya bila transaksi berhasil; snapshot yang dikembalikan
 * menggantikan yang lama (yang lama tidak boleh dipakai lagi).
 */
export async function saveStateRows(
  db: RowDb,
  state: KmhAppState,
  snapshot: PersistedSnapshot
): Promise<{ snapshot: PersistedSnapshot; stats: SaveStats }> {
  const fields: Record<string, unknown> = {};
  const rowCollections: RowCollection[] = [];
  const plans = new Map<RowCollection, CollPlan>();
  const upserts: Row[] = [];
  const deletes: Row[] = [];

  for (const [key, value] of Object.entries(state)) {
    if (!isRowCollection(key) && value !== undefined) fields[key] = value;
  }

  for (const coll of ROW_COLLECTIONS) {
    const value = (state as unknown as Record<string, unknown>)[coll];
    const prev = snapshot.colls.get(coll);
    if (Array.isArray(value)) {
      if (prev && prev.arr === value) {
        rowCollections.push(coll);
        continue;
      }
      const plan = (prev && planAddOnly(coll, value, prev)) || planGeneral(coll, value, prev);
      if (plan) {
        rowCollections.push(coll);
        plans.set(coll, plan);
        upserts.push(...plan.upserts);
        deletes.push(...plan.deletes);
        continue;
      }
    }
    // Daftar hilang, atau tanpa id unik: disimpan utuh di meta dan barisnya dihapus.
    if (value !== undefined) fields[coll] = value;
    prev?.byId.forEach((_, id) => deletes.push([coll, id]));
  }

  const metaJson = JSON.stringify({ fields, rowCollections } satisfies MetaRecord);
  const metaChanged = metaJson !== snapshot.meta;
  if (upserts.length || deletes.length || metaChanged) {
    await db.transaction(async () => {
      // Banyak baris per perintah: setiap perintah melewati jembatan native,
      // jadi menulis puluhan ribu baris satu per satu sangat lambat di HP.
      for (let i = 0; i < deletes.length; i += BATCH_ROWS) {
        const chunk = deletes.slice(i, i + BATCH_ROWS);
        await db.run(
          `DELETE FROM ${ROWS_TABLE} WHERE (coll, id) IN (VALUES ${chunk.map(() => '(?, ?)').join(', ')});`,
          chunk.flat()
        );
      }
      for (let i = 0; i < upserts.length; i += BATCH_ROWS) {
        const chunk = upserts.slice(i, i + BATCH_ROWS);
        await db.run(
          `INSERT OR REPLACE INTO ${ROWS_TABLE} (coll, id, seq, v) VALUES ${chunk.map(() => '(?, ?, ?, ?)').join(', ')};`,
          chunk.flat()
        );
      }
      // Meta ditulis terakhir: keberadaannya menandai data sudah berformat baris.
      if (metaChanged) {
        await db.run(
          'INSERT OR REPLACE INTO kmh_kv_store (k, v, updated_at) VALUES (?, ?, ?);',
          [META_KEY, metaJson, new Date().toISOString()]
        );
      }
    });
  }

  const colls = new Map<RowCollection, CollSnapshot>();
  for (const coll of rowCollections) {
    const plan = plans.get(coll);
    colls.set(coll, plan ? plan.apply() : (snapshot.colls.get(coll) as CollSnapshot));
  }
  return {
    snapshot: { meta: metaJson, colls },
    stats: { rowsWritten: upserts.length, rowsDeleted: deletes.length, metaWritten: metaChanged },
  };
}

/**
 * Membaca satu daftar sebagai satu teks JSON yang dirangkai oleh SQLite, supaya
 * puluhan ribu baris tidak menyeberangi jembatan native satu per satu.
 */
/** Baris yang tidak bisa dibaca: dilewati saat memuat, isinya disimpan apa adanya. */
export interface BrokenRow {
  coll: string;
  seq: number;
  v: string;
}

function tryParse(text: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false };
  }
}

async function readCollection(
  db: RowDb,
  coll: RowCollection
): Promise<{ arr: unknown[]; byId: Map<string, { obj: unknown; seq: number }>; broken: BrokenRow[] }> {
  const agg = await db.first<{ vs: string | null; seqs: string | null }>(
    `SELECT '[' || group_concat(v, ',') || ']' AS vs, '[' || group_concat(seq, ',') || ']' AS seqs
       FROM (SELECT v, seq FROM ${ROWS_TABLE} WHERE coll = ? ORDER BY seq ASC);`,
    [coll]
  );
  const parsedArr = agg?.vs ? tryParse(agg.vs) : { ok: true as const, value: [] };
  const parsedSeqs = agg?.seqs ? tryParse(agg.seqs) : { ok: true as const, value: [] };
  const arr: unknown[] = parsedArr.ok && Array.isArray(parsedArr.value) ? parsedArr.value : [];
  const seqs: number[] = parsedSeqs.ok && Array.isArray(parsedSeqs.value) ? (parsedSeqs.value as number[]) : [];
  const byId = new Map<string, { obj: unknown; seq: number }>();
  const broken: BrokenRow[] = [];
  const ordered = parsedArr.ok && seqs.length === arr.length && seqs.every((x, i) => i === 0 || x > seqs[i - 1]);
  arr.forEach((obj, i) => byId.set(idOf(obj) as string, { obj, seq: seqs[i] }));
  if (!ordered || byId.size !== arr.length) {
    // Urutan rangkaian tidak terjamin di semua versi SQLite, atau ada baris yang rusak:
    // baca ulang per baris, dan lewati baris yang tidak bisa dibaca supaya sisanya tetap termuat.
    const rows = await db.all<{ seq: number; v: string }>(
      `SELECT seq, v FROM ${ROWS_TABLE} WHERE coll = ? ORDER BY seq ASC;`,
      [coll]
    );
    arr.length = 0;
    byId.clear();
    for (const r of rows) {
      const p = tryParse(r.v);
      if (!p.ok || !p.value || typeof p.value !== 'object') {
        broken.push({ coll, seq: r.seq, v: r.v });
        continue;
      }
      arr.push(p.value);
      byId.set(idOf(p.value) as string, { obj: p.value, seq: r.seq });
    }
  }
  return { arr, byId, broken };
}

/**
 * Membaca state berformat baris. Mengembalikan null bila belum ada (belum dimigrasi).
 * State yang dikembalikan masih mentah: belum dilengkapi nilai bawaan.
 */
export async function loadStateRows(db: RowDb): Promise<{
  state: Partial<KmhAppState>;
  snapshot: PersistedSnapshot;
  /** Baris rusak yang dilewati. */
  broken: BrokenRow[];
  /** Info usaha (nama dan pengaturan) tidak bisa dibaca; daftar catatan tetap dimuat. */
  metaBroken: boolean;
} | null> {
  const metaRow = await db.first<{ v: string }>('SELECT v FROM kmh_kv_store WHERE k = ?;', [META_KEY]);
  if (!metaRow) return null;
  const parsedMeta = tryParse(metaRow.v);
  const metaOk =
    parsedMeta.ok && !!parsedMeta.value && Array.isArray((parsedMeta.value as MetaRecord).rowCollections);
  let meta: MetaRecord;
  if (metaOk) {
    meta = parsedMeta.value as MetaRecord;
  } else {
    // Info usaha rusak: catatan tetap dimuat dari daftar yang ada di database.
    const found = await db.all<{ coll: string }>(`SELECT DISTINCT coll FROM ${ROWS_TABLE};`);
    meta = { fields: {}, rowCollections: found.map((r) => r.coll as RowCollection) };
  }
  const state: Record<string, unknown> = { ...meta.fields };
  const colls = new Map<RowCollection, CollSnapshot>();
  const broken: BrokenRow[] = [];
  for (const coll of meta.rowCollections) {
    const read = await readCollection(db, coll);
    state[coll] = read.arr;
    colls.set(coll, { arr: read.arr, byId: read.byId, ...seqRange(read.byId) });
    broken.push(...read.broken);
  }
  // Meta yang rusak tidak dipakai sebagai pembanding, jadi simpanan berikutnya menulis ulang info usaha.
  return {
    state: state as Partial<KmhAppState>,
    snapshot: { meta: metaOk ? metaRow.v : '', colls },
    broken,
    metaBroken: !metaOk,
  };
}

/**
 * Memindahkan baris rusak keluar dari tabel catatan: isinya disalin dulu ke kunci cadangan,
 * lalu barisnya dihapus, supaya tidak mengganggu pembukaan berikutnya.
 */
export async function quarantineBrokenRows(db: RowDb, broken: BrokenRow[], nowIso: string): Promise<void> {
  if (!broken.length) return;
  await db.transaction(async () => {
    await db.run('INSERT OR REPLACE INTO kmh_kv_store (k, v, updated_at) VALUES (?, ?, ?);', [
      `kmh_rows_rusak_${nowIso}`,
      JSON.stringify(broken),
      nowIso,
    ]);
    for (const b of broken) {
      await db.run(`DELETE FROM ${ROWS_TABLE} WHERE coll = ? AND seq = ?;`, [b.coll, b.seq]);
    }
  });
}

/**
 * Antrean simpan: menulis satu per satu, dan bila beberapa perubahan datang
 * beruntun hanya state terbaru yang ditulis (perubahan di antaranya ikut tersimpan
 * karena selisih dihitung terhadap isi database).
 */
export class RowStateSaver {
  private snapshot: PersistedSnapshot;
  private pending: KmhAppState | null = null;
  private running: Promise<void> | null = null;

  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private retryDelay = 0;

  constructor(
    private readonly getDb: () => Promise<RowDb>,
    snapshot: PersistedSnapshot = emptySnapshot(),
    private readonly onSaved?: (ms: number, stats: SaveStats) => void,
    private readonly onError?: (e: unknown) => void,
    /** Bila diisi, simpanan yang gagal dicoba lagi otomatis, mulai dari jeda ini sampai paling lama 1 menit. */
    private readonly retryMs?: number
  ) {
    this.snapshot = snapshot;
  }

  setSnapshot(snapshot: PersistedSnapshot): void {
    this.snapshot = snapshot;
  }

  save(state: KmhAppState): Promise<void> {
    this.pending = state;
    if (!this.running) {
      this.running = this.drain().finally(() => {
        this.running = null;
      });
    }
    return this.running;
  }

  /** Menunggu semua simpanan yang sedang antre selesai. */
  flush(): Promise<void> {
    return this.running ?? Promise.resolve();
  }

  private async drain(): Promise<void> {
    while (this.pending) {
      const state = this.pending;
      this.pending = null;
      const started = Date.now();
      try {
        const db = await this.getDb();
        const res = await saveStateRows(db, state, this.snapshot);
        this.snapshot = res.snapshot;
        this.retryDelay = 0;
        this.onSaved?.(Date.now() - started, res.stats);
      } catch (e) {
        // Snapshot tidak berubah, jadi simpanan berikutnya menulis ulang selisihnya.
        this.onError?.(e);
        if (this.retryMs && !this.pending && !this.retryTimer) {
          this.retryDelay = Math.min(60_000, this.retryDelay ? this.retryDelay * 2 : this.retryMs);
          this.retryTimer = setTimeout(() => {
            this.retryTimer = null;
            // Bila sudah ada perubahan baru, simpanan itu ikut membawa perubahan yang gagal.
            if (!this.running) this.save(state);
          }, this.retryDelay);
        }
      }
    }
  }
}
