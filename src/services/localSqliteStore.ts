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

const KEY_APP_STATE = 'kmh_app_state_v1';
const KEY_PRINTER = 'kmh_printer_settings_v1';
const KEY_A11Y = 'kmh_a11y_settings_v1';
const KEY_SHEETS = 'kmh_google_sheets_cfg_v1';

interface SqliteDbHandle {
  execAsync: (sql: string) => Promise<void>;
  getFirstAsync: <T>(sql: string, params?: unknown[]) => Promise<T | null>;
  runAsync: (sql: string, params?: unknown[]) => Promise<unknown>;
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
  try {
    const db = await getNativeSqlite();
    if (db) {
      const row = await db.getFirstAsync<{ v: string }>(
        'SELECT v FROM kmh_kv_store WHERE k = ?;',
        [key]
      );
      if (row && row.v) {
        return JSON.parse(row.v) as T;
      }
    } else {
      const raw = await AsyncStorage.getItem(key);
      if (raw) {
        return JSON.parse(raw) as T;
      }
    }
  } catch {
    // Gunakan fallback awal jika gagal parse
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
  } catch {
    // Abaikan error tulis sekunder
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

function migrateKmhState(raw: Partial<KmhAppState>): KmhAppState {
  const base = createCleanProductionState();
  const merged = { ...base, ...raw } as KmhAppState;
  if (!merged.businessName) {
    // Data lama sebelum ada profil usaha: data KMH dikenali dari unit bawaannya.
    const isKmhData = (merged.units || []).some((u) => u.id === 'kopicek');
    merged.businessName = isKmhData ? 'Komunitas Mata Hati' : 'Usaha Saya';
  }
  return merged;
}

/**
 * Memuat data usaha. Mengembalikan null bila aplikasi baru pertama kali dibuka
 * (belum ada data) sehingga layar penyiapan usaha ditampilkan.
 * Data yang gagal dibaca TIDAK ditimpa: salinannya disimpan dulu ke kunci cadangan.
 */
export async function loadKmhState(): Promise<KmhAppState | null> {
  let raw: string | null = null;
  try {
    raw = await readRawKey(KEY_APP_STATE);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    return migrateKmhState(JSON.parse(raw) as Partial<KmhAppState>);
  } catch {
    await writeJsonKey(`${KEY_APP_STATE}_rusak_${Date.now()}`, raw);
    return null;
  }
}

export async function saveKmhState(state: KmhAppState): Promise<void> {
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

export async function loadGoogleSheetsConfig(): Promise<GoogleSheetsDirectConfig> {
  return readJsonKey<GoogleSheetsDirectConfig>(KEY_SHEETS, () => DEFAULT_GOOGLE_SHEETS_CONFIG);
}

export async function saveGoogleSheetsConfig(cfg: GoogleSheetsDirectConfig): Promise<void> {
  return writeJsonKey(KEY_SHEETS, cfg);
}
