import { KmhAppState, WalletAccount } from '../types/models';

/**
 * Nilai bawaan yang dipakai di banyak layar, dikumpulkan di satu tempat.
 */

/** ID dompet bawaan dari data awal. Dipakai hanya bila dompet dengan jenis itu tidak ditemukan. */
export const WALLET_IDS = { tunai: 'wal-tunai', qris: 'wal-qris', bank: 'wal-bank' } as const;

/** Dompet pertama dengan jenis tertentu (tunai, qris, bank). */
export function walletIdOfType(wallets: WalletAccount[], type: WalletAccount['type']): string {
  return wallets.find((w) => w.type === type)?.id ?? WALLET_IDS[type];
}

/** Nama tempat bawaan bila shift dibuka tanpa nama lokasi atau acara. Dianggap lokasi tetap. */
export const DEFAULT_PLACE = 'Toko';

/** Nama pencatat bila belum ada kasir yang membuka shift. */
export const DEFAULT_ACTOR = 'Pengguna';

/** Siapa yang mencatat: kasir di shift yang sedang buka, atau nama bawaan. */
export function actorName(state: Pick<KmhAppState, 'shifts'>): string {
  return state.shifts.find((s) => s.status === 'open')?.cashierName?.trim() || DEFAULT_ACTOR;
}

/** Pilihan dompet "uang pribadi pemilik": belanja dibayar dari kantong sendiri, dicatat sebagai setoran modal. */
export const PERSONAL_WALLET = '__uang_pribadi__';
export const PERSONAL_WALLET_LABEL = 'Uang Pribadi (dicatat sebagai setoran modal)';
