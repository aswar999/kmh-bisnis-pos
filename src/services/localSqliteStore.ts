import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  AccessibilitySettings,
  GoogleSheetsDirectConfig,
  KmhAppState,
  PrinterSettings,
} from '../types/models';
import {
  createInitialKmhState,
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

export async function loadKmhState(): Promise<KmhAppState> {
  return readJsonKey<KmhAppState>(KEY_APP_STATE, createInitialKmhState);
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
  return readJsonKey<AccessibilitySettings>(KEY_A11Y, () => DEFAULT_A11Y_SETTINGS);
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
