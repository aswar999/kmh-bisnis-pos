/**
 * Logika pembukuan PeKa sebagai fungsi murni: menerima state lama dan isian, mengembalikan
 * state baru. Tanpa React, tanpa penyimpanan, tanpa jam atau id acak di dalamnya, sehingga
 * bisa diuji dan nanti dikirim antar HP sebagai catatan per tindakan.
 *
 * KmhStoreContext hanya membungkus fungsi-fungsi ini dengan commitState.
 */
export interface OpCtx {
  /** Waktu kejadian (ISO). */
  nowIso: string;
  /** Pembuat id unik, mis. makeUid. */
  makeId: (prefix: string) => string;
}

/** Hasil tindakan yang bisa ditolak, beserta pesan untuk pengguna. */
export interface OpResult {
  ok: boolean;
  message: string;
}
