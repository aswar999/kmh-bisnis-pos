import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  AccessibilitySettings,
  GoogleSheetsDirectConfig,
  KmhAppState,
  PrinterSettings,
} from '../types/models';
import {
  createCleanProductionState,
  DEFAULT_A11Y_SETTINGS,
  DEFAULT_GOOGLE_SHEETS_CONFIG,
  DEFAULT_PRINTER_SETTINGS,
} from '../data/seedData';
import {
  CREATE_ROWS_SQL,
  loadStateRows,
  META_KEY,
  quarantineBrokenRows,
  RowDb,
  RowStateSaver,
} from './stateRowStore';
import { DEFAULT_NOTIFICATION_SETTINGS, NotificationSettings } from '../utils/reminders';
import { recordError } from './errorLog';

/**
 * Format lama: seluruh state satu teks JSON. Sejak format baris (stateRowStore)
 * kunci ini tidak ditulis lagi, tapi dibiarkan sebagai cadangan yang tetap bisa dibaca.
 */
const KEY_APP_STATE = 'kmh_app_state_v1';
const KEY_PRINTER = 'kmh_printer_settings_v1';
const KEY_A11Y = 'kmh_a11y_settings_v1';
const KEY_SHEETS = 'kmh_google_sheets_cfg_v1';

type BindValue = string | number;

interface SqliteDbHandle {
  execAsync: (sql: string) => Promise<void>;
  getFirstAsync: <T>(sql: string, params?: unknown[]) => Promise<T | null>;
  getAllAsync: <T>(sql: string, params: BindValue[]) => Promise<T[]>;
  runAsync: (sql: string, params?: unknown[]) => Promise<unknown>;
  withTransactionAsync: (task: () => Promise<void>) => Promise<void>;
}

function toRowDb(db: SqliteDbHandle): RowDb {
  return {
    exec: (sql) => db.execAsync(sql),
    all: <T>(sql: string, params: BindValue[] = []) => db.getAllAsync<T>(sql, params),
    first: <T>(sql: string, params: BindValue[] = []) => db.getFirstAsync<T>(sql, params),
    run: async (sql, params = []) => {
      await db.runAsync(sql, params);
    },
    transaction: (task) => db.withTransactionAsync(task),
  };
}

let sqliteHandlePromise: Promise<SqliteDbHandle | null> | null = null;

async function getNativeSqlite(): Promise<SqliteDbHandle | null> {
  if (Platform.OS === 'web') {
    return null;
  }
  if (!sqliteHandlePromise) {
    sqliteHandlePromise = (async () => {
      try {
        const SQLite = await import('expo-sqlite');
        const db = await SQLite.openDatabaseAsync('kmh_bisnis_offline.db');
        await db.execAsync(`
          PRAGMA journal_mode = WAL;
          CREATE TABLE IF NOT EXISTS kmh_kv_store (
            k TEXT PRIMARY KEY NOT NULL,
            v TEXT NOT NULL,
            updated_at TEXT NOT NULL
          );
          ${CREATE_ROWS_SQL}
        `);
        return db as unknown as SqliteDbHandle;
      } catch {
        return null;
      }
    })();
  }
  return sqliteHandlePromise;
}

async function readJsonKey<T>(key: string, fallbackFactory: () => T): Promise<T> {
  let raw: string | null;
  try {
    raw = await readRawKey(key);
  } catch (e) {
    // Gagal membaca (bukan isi rusak): pakai bawaan untuk sesi ini, tetapi jangan menimpa isi lama.
    recordError(e, false);
    return fallbackFactory();
  }
  if (raw) {
    try {
      return JSON.parse(raw) as T;
    } catch (e) {
      // Isi rusak: simpan salinannya dulu sebelum diganti bawaan, seperti data usaha.
      recordError(e, false);
      await writeJsonKey(`${key}_rusak_${Date.now()}`, raw);
      reportProblem({
        message: 'Sebagian pengaturan tidak bisa dibaca dan dikembalikan ke bawaan. Periksa lagi pengaturan Anda.',
        tone: 'warning',
      });
    }
  }
  const initial = fallbackFactory();
  await writeJsonKey(key, initial);
  return initial;
}

async function writeJsonKey<T>(key: string, value: T): Promise<void> {
  const serialized = JSON.stringify(value);
  const now = new Date().toISOString();
  try {
    const db = await getNativeSqlite();
    if (db) {
      await db.runAsync(
        'INSERT OR REPLACE INTO kmh_kv_store (k, v, updated_at) VALUES (?, ?, ?);',
        [key, serialized, now]
      );
      return;
    }
    await AsyncStorage.setItem(key, serialized);
  } catch (e) {
    // Pengaturan gagal disimpan: dicatat supaya terlihat di Tiket Bantuan.
    recordError(e, false);
  }
}

async function readRawKey(key: string): Promise<string | null> {
  const db = await getNativeSqlite();
  if (db) {
    const row = await db.getFirstAsync<{ v: string }>('SELECT v FROM kmh_kv_store WHERE k = ?;', [
      key,
    ]);
    return row?.v ?? null;
  }
  return AsyncStorage.getItem(key);
}

export function migrateKmhState(raw: Partial<KmhAppState>): KmhAppState {
  const base = createCleanProductionState();
  const merged = { ...base, ...raw } as KmhAppState;
  if (!merged.businessName) {
    // Data lama sebelum ada profil usaha: data KMH dikenali dari unit bawaannya.
    const isKmhData = (merged.units || []).some((u) => u.id === 'kopicek');
    merged.businessName = isKmhData ? 'Komunitas Mata Hati' : 'Usaha Saya';
  }
  return merged;
}

async function requireRowDb(): Promise<RowDb> {
  const db = await getNativeSqlite();
  if (!db) throw new Error('Database SQLite tidak tersedia');
  return toRowDb(db);
}

declare const __DEV__: boolean | undefined;

/**
 * Kabar masalah penyimpanan untuk ditampilkan di layar: gagal simpan, tersimpan kembali,
 * atau catatan rusak yang dilewati saat memuat. tone 'error' tetap tampil sampai ditutup.
 */
export type StorageProblem = { message: string; tone: 'error' | 'success' | 'warning' };
let problemListener: ((p: StorageProblem) => void) | null = null;
const queuedProblems: StorageProblem[] = [];
export function onStorageProblem(cb: ((p: StorageProblem) => void) | null): void {
  problemListener = cb;
  if (cb) queuedProblems.splice(0).forEach(cb);
}
function reportProblem(p: StorageProblem): void {
  if (problemListener) problemListener(p);
  else queuedProblems.push(p);
}

let saveFailing = false;

const rowSaver = new RowStateSaver(
  requireRowDb,
  undefined,
  (ms, stats) => {
    if (saveFailing) {
      saveFailing = false;
      reportProblem({ message: 'Data sudah tersimpan kembali di HP.', tone: 'success' });
    }
    if (typeof __DEV__ !== 'undefined' && __DEV__) {
      console.log(
        `[PeKa simpan] ${ms} ms, ${stats.rowsWritten} baris ditulis, ${stats.rowsDeleted} dihapus` +
          (stats.metaWritten ? ', info usaha ditulis' : '')
      );
    }
  },
  (e) => {
    recordError(e, false);
    if (!saveFailing) {
      saveFailing = true;
      const full = /full|penuh|SQLITE_FULL|disk/i.test(String(e));
      reportProblem({
        tone: 'error',
        message: full
          ? 'Data belum tersimpan karena memori HP penuh. Kosongkan sebagian memori HP. PeKa akan mencoba menyimpan lagi, jangan tutup PeKa dulu.'
          : 'Data belum tersimpan di HP. PeKa akan mencoba menyimpan lagi, jangan tutup PeKa dulu.',
      });
    }
  },
  5000
);

/**
 * Memuat data usaha. Mengembalikan null bila aplikasi baru pertama kali dibuka
 * (belum ada data) sehingga layar penyiapan usaha ditampilkan.
 * Data yang gagal dibaca TIDAK ditimpa: salinannya disimpan dulu ke kunci cadangan.
 *
 * Di HP, data disimpan per baris (lihat stateRowStore). Data lama berformat satu
 * teks JSON dipindahkan sekali saat pertama dibuka; kunci lamanya tidak dihapus.
 */
/** Dipanggil saat data lama sedang dipindahkan ke format baru (sekali saja). */
let migrationListener: ((busy: boolean) => void) | null = null;
export function onStorageMigration(cb: ((busy: boolean) => void) | null): void {
  migrationListener = cb;
}

/**
 * Membaca data usaha tanpa mengubah apa pun: tidak mengganti catatan penyimpan aplikasi, tidak
 * memindahkan baris rusak, dan tidak menulis. Dipakai tugas latar (pengingat), yang bisa berjalan
 * saat aplikasi terbuka; kalau memakai loadKmhState, simpanan aplikasi berikutnya menulis ulang
 * ribuan baris.
 */
export async function peekKmhState(): Promise<KmhAppState | null> {
  try {
    const db = await getNativeSqlite();
    if (db) {
      const loaded = await loadStateRows(toRowDb(db));
      if (loaded) return migrateKmhState(loaded.state);
    }
    const raw = await readRawKey(KEY_APP_STATE);
    return raw ? migrateKmhState(JSON.parse(raw) as Partial<KmhAppState>) : null;
  } catch (e) {
    recordError(e, false);
    return null;
  }
}

export async function loadKmhState(): Promise<KmhAppState | null> {
  const db = await getNativeSqlite();
  if (db) {
    const rowDb = toRowDb(db);
    let metaRaw: string | null = null;
    try {
      const loaded = await loadStateRows(rowDb);
      if (loaded) {
        if (loaded.broken.length || loaded.metaBroken) {
          const nowIso = new Date().toISOString();
          // Salinan apa adanya disimpan dulu, baru baris rusak dikeluarkan dari tabel catatan.
          if (loaded.metaBroken) {
            const metaRawCopy = await readRawKey(META_KEY).catch(() => null);
            if (metaRawCopy) await writeJsonKey(`${META_KEY}_rusak_${Date.now()}`, metaRawCopy);
          }
          await quarantineBrokenRows(rowDb, loaded.broken, nowIso).catch((e) => recordError(e, false));
          recordError(new Error(`Memuat data: ${loaded.broken.length} catatan rusak dilewati${loaded.metaBroken ? ', info usaha rusak' : ''}`), false);
          reportProblem({
            tone: 'error',
            message: [
              loaded.broken.length ? `${loaded.broken.length} catatan tidak bisa dibaca dan dilewati. Catatan lainnya tetap ada.` : '',
              loaded.metaBroken ? 'Nama usaha dan sebagian pengaturan tidak bisa dibaca, jadi perlu diisi ulang di Pengaturan.' : '',
              'Salinan catatan yang rusak disimpan di HP untuk diperiksa lewat Tiket Bantuan.',
            ]
              .filter(Boolean)
              .join(' '),
          });
        }
        rowSaver.setSnapshot(loaded.snapshot);
        return migrateKmhState(loaded.state);
      }
    } catch (e) {
      recordError(e, false);
      try {
        metaRaw = await readRawKey(META_KEY);
      } catch {
        metaRaw = null;
      }
      if (metaRaw) await writeJsonKey(`${META_KEY}_rusak_${Date.now()}`, metaRaw);
      return null;
    }
  }

  let raw: string | null = null;
  try {
    raw = await readRawKey(KEY_APP_STATE);
  } catch {
    return null;
  }
  if (!raw) return null;
  let state: KmhAppState;
  try {
    state = migrateKmhState(JSON.parse(raw) as Partial<KmhAppState>);
  } catch {
    await writeJsonKey(`${KEY_APP_STATE}_rusak_${Date.now()}`, raw);
    return null;
  }
  if (db) {
    // Pindahkan ke format baris. Bila gagal, kunci lama tetap ada dan dicoba lagi nanti.
    migrationListener?.(true);
    try {
      await rowSaver.save(state);
    } finally {
      migrationListener?.(false);
    }
  }
  return state;
}

/**
 * Menyimpan data usaha. Di HP hanya catatan yang berubah yang ditulis; simpanan
 * beruntun diantre dan digabung. Di web tetap satu teks JSON.
 */
export async function saveKmhState(state: KmhAppState): Promise<void> {
  const db = await getNativeSqlite();
  if (db) return rowSaver.save(state);
  return writeJsonKey(KEY_APP_STATE, state);
}

export async function loadPrinterSettings(): Promise<PrinterSettings> {
  return readJsonKey<PrinterSettings>(KEY_PRINTER, () => DEFAULT_PRINTER_SETTINGS);
}

export async function savePrinterSettings(settings: PrinterSettings): Promise<void> {
  return writeJsonKey(KEY_PRINTER, settings);
}

export async function loadA11ySettings(): Promise<AccessibilitySettings> {
  // Gabung dengan bawaan supaya pengaturan baru (mis. suara) punya nilai di data lama.
  const saved = await readJsonKey<Partial<AccessibilitySettings>>(KEY_A11Y, () => DEFAULT_A11Y_SETTINGS);
  return { ...DEFAULT_A11Y_SETTINGS, ...saved };
}

export async function saveA11ySettings(settings: AccessibilitySettings): Promise<void> {
  return writeJsonKey(KEY_A11Y, settings);
}

/** Pengaturan notifikasi: milik HP ini saja, tidak ikut data usaha. */
const KEY_NOTIFICATIONS = 'peka_notifications_v1';

export async function loadNotificationSettings(): Promise<NotificationSettings> {
  const saved = await readJsonKey<Partial<NotificationSettings>>(KEY_NOTIFICATIONS, () => DEFAULT_NOTIFICATION_SETTINGS);
  return { ...DEFAULT_NOTIFICATION_SETTINGS, ...saved };
}

export async function saveNotificationSettings(settings: NotificationSettings): Promise<void> {
  return writeJsonKey(KEY_NOTIFICATIONS, settings);
}

/**
 * Kode HP untuk nomor nota (A, B, ...). Milik HP ini saja, tidak ikut data usaha atau sinkron.
 * Nanti diberikan server saat HP didaftarkan ke usaha; kosong berarti HP tunggal.
 */
const KEY_DEVICE_CODE = 'peka_device_code_v1';

export async function loadDeviceCode(): Promise<string> {
  return readJsonKey<string>(KEY_DEVICE_CODE, () => '');
}

export async function saveDeviceCode(code: string): Promise<void> {
  return writeJsonKey(KEY_DEVICE_CODE, code);
}

export async function loadGoogleSheetsConfig(): Promise<GoogleSheetsDirectConfig> {
  return readJsonKey<GoogleSheetsDirectConfig>(KEY_SHEETS, () => DEFAULT_GOOGLE_SHEETS_CONFIG);
}

export async function saveGoogleSheetsConfig(cfg: GoogleSheetsDirectConfig): Promise<void> {
  return writeJsonKey(KEY_SHEETS, cfg);
}
