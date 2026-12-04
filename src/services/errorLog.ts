import AsyncStorage from '@react-native-async-storage/async-storage';
import { ErrorRecord } from '../utils/supportTicket';

/**
 * Pencatat error otomatis untuk fitur Laporkan Masalah.
 * Menyimpan maksimal 10 error terakhir di HP, lalu ikut terlampir saat pengguna
 * mengirim laporan. Tidak ada yang dikirim tanpa pengguna menekan Kirim.
 */

const STORAGE_KEY = 'peka_error_log_v1';
const MAX_KEPT = 10;

let currentScreen = 'Awal';
let installed = false;

export function setCurrentScreen(name: string): void {
  currentScreen = name;
}

export function getCurrentScreen(): string {
  return currentScreen;
}

export async function getRecentErrors(): Promise<ErrorRecord[]> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as ErrorRecord[]) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function clearRecentErrors(): Promise<void> {
  try {
    await AsyncStorage.removeItem(STORAGE_KEY);
  } catch {
    // abaikan
  }
}

export async function recordError(error: unknown, fatal: boolean): Promise<void> {
  try {
    const err = error instanceof Error ? error : new Error(String(error));
    const entry: ErrorRecord = {
      message: err.message || String(error),
      stack: err.stack,
      fatal,
      at: new Date().toISOString(),
      screen: currentScreen,
    };
    const existing = await getRecentErrors();
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify([entry, ...existing].slice(0, MAX_KEPT)));
  } catch {
    // Pencatat error tidak boleh membuat error baru
  }
}

/**
 * Menangkap error JavaScript yang tidak tertangani di seluruh aplikasi.
 * Penangan bawaan React Native tetap dipanggil setelahnya.
 */
export function installGlobalErrorHandler(): void {
  if (installed) return;
  const utils = (globalThis as { ErrorUtils?: {
    getGlobalHandler: () => (error: unknown, isFatal?: boolean) => void;
    setGlobalHandler: (fn: (error: unknown, isFatal?: boolean) => void) => void;
  } }).ErrorUtils;
  if (!utils) return; // web
  installed = true;
  const previous = utils.getGlobalHandler();
  utils.setGlobalHandler((error, isFatal) => {
    // Simpan dulu (secepat mungkin), baru teruskan ke penangan bawaan.
    void recordError(error, Boolean(isFatal));
    previous(error, isFatal);
  });
}
