import {
  GoogleSheetsDirectConfig,
  KmhAppState,
} from '../types/models';
import { computeRecipeHpp, resolveMenuItemHppAndRecommendation } from '../utils/formatters';

const SHEETS_BASE = 'https://sheets.googleapis.com/v4/spreadsheets';

export const TOKEN_EXPIRED_MESSAGE =
  'Login Google sudah kedaluwarsa. Tekan Login dengan Akun Google lagi, lalu kirim ulang. Data di HP tetap aman.';

/** Token dianggap habis 1 menit sebelum waktu kedaluwarsanya. */
export function isGoogleTokenExpired(config: GoogleSheetsDirectConfig, now = Date.now()): boolean {
  if (!config.accessTokenExpiresAt) return false; // token tempel manual: tidak diketahui
  return new Date(config.accessTokenExpiresAt).getTime() - 60_000 <= now;
}
const DRIVE_BASE = 'https://www.googleapis.com/drive/v3/files';

const REQUIRED_TABS = [
  'Ringkasan_KMH',
  'Transaksi_Penjualan',
  'Item_Terjual',
  'Buku_Arus_Kas',
  'Supply_Chain_Bahan',
  'Daftar_Resep_SOP',
  'Katalog_Menu',
  'Backup_State_JSON',
];

async function fetchWithRetry(
  url: string,
  options: RequestInit,
  retries = 2
): Promise<Response> {
  let attempt = 0;
  while (true) {
    const res = await fetch(url, options);
    if (res.status !== 429 || attempt >= retries) {
      return res;
    }
    attempt++;
    // Exponential backoff jika terkena batas 60 request/menit Google Sheets API v4
    await new Promise((r) => setTimeout(r, 1000 * Math.pow(2, attempt)));
  }
}

export function extractSpreadsheetId(input: string): string {
  const trimmed = input.trim();
  const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  return match ? match[1] : trimmed;
}

/**
 * Mengecek izin pengguna pada file Google Drive (Editor vs Viewer) secara langsung
 * lewat Google Drive REST API v3 agar hak akses mengikuti pengaturan berbagi Google Drive KMH.
 */
export async function checkDrivePermissionRole(
  accessToken: string,
  spreadsheetId: string
): Promise<{
  ok: boolean;
  canEdit: boolean;
  name?: string;
  webViewLink?: string;
  message: string;
}> {
  try {
    const res = await fetchWithRetry(
      `${DRIVE_BASE}/${encodeURIComponent(
        spreadsheetId
      )}?fields=id,name,webViewLink,capabilities(canEdit)`,
      {
        headers: { Authorization: `Bearer ${accessToken.trim()}` },
      }
    );
    if (!res.ok) {
      return {
        ok: false,
        canEdit: false,
        message: `Gagal memeriksa akses file di Google Drive (HTTP ${res.status}). Pastikan token login Google masih berlaku.`,
      };
    }
    const data = (await res.json()) as {
      name?: string;
      webViewLink?: string;
      capabilities?: { canEdit?: boolean };
    };
    const canEdit = Boolean(data.capabilities?.canEdit);
    return {
      ok: true,
      canEdit,
      name: data.name,
      webViewLink: data.webViewLink,
      message: canEdit
        ? `Terhubung ke "${data.name}" sebagai Editor (bisa baca & simpan transaksi).`
        : `Terhubung ke "${data.name}" sebagai Pengamat/Viewer (mode baca Daftar Resep & Laporan).`,
    };
  } catch (err) {
    return {
      ok: false,
      canEdit: false,
      message: `Koneksi ke Google Drive gagal: ${String(err)}`,
    };
  }
}

/**
 * Membuat file Google Spreadsheet baru langsung di Google Drive akun KMH
 * menggunakan 1 panggilan langsung ke Google Sheets REST API v4 (tanpa Google Apps Script).
 */
export async function createKmhSpreadsheetDirect(
  accessToken: string,
  title = 'Database Kasir, Supply Chain & Keuangan KMH'
): Promise<{
  ok: boolean;
  spreadsheetId?: string;
  spreadsheetUrl?: string;
  message: string;
}> {
  if (!accessToken.trim()) {
    return { ok: false, message: 'Token Login Google belum tersedia.' };
  }

  try {
    const res = await fetchWithRetry(SHEETS_BASE, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken.trim()}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        properties: { title, locale: 'id_ID' },
        sheets: REQUIRED_TABS.map((tabName) => ({
          properties: { title: tabName },
        })),
      }),
    });

    if (!res.ok) {
      const errTxt = await res.text();
      return {
        ok: false,
        message: `Gagal membuat Spreadsheet di Google Drive (HTTP ${res.status}): ${errTxt.slice(0, 120)}`,
      };
    }

    const created = (await res.json()) as {
      spreadsheetId: string;
      spreadsheetUrl: string;
    };

    return {
      ok: true,
      spreadsheetId: created.spreadsheetId,
      spreadsheetUrl: created.spreadsheetUrl,
      message: 'Spreadsheet baru berhasil dibuat langsung di Google Drive KMH!',
    };
  } catch (err) {
    return { ok: false, message: `Kesalahan jaringan saat membuat Spreadsheet: ${String(err)}` };
  }
}

async function ensureTabsExist(accessToken: string, spreadsheetId: string): Promise<void> {
  const metaRes = await fetchWithRetry(
    `${SHEETS_BASE}/${encodeURIComponent(spreadsheetId)}?fields=sheets.properties.title`,
    {
      headers: { Authorization: `Bearer ${accessToken.trim()}` },
    }
  );
  if (!metaRes.ok) return;
  const meta = (await metaRes.json()) as {
    sheets?: { properties?: { title?: string } }[];
  };
  const existing = new Set((meta.sheets || []).map((s) => s.properties?.title || ''));
  const missing = REQUIRED_TABS.filter((t) => !existing.has(t));
  if (missing.length === 0) return;

  await fetchWithRetry(`${SHEETS_BASE}/${encodeURIComponent(spreadsheetId)}:batchUpdate`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken.trim()}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      requests: missing.map((title) => ({
        addSheet: { properties: { title } },
      })),
    }),
  });
}

/**
 * Sinkronisasi Cepat (Push BatchUpdate ~0,2–0,4 detik) langsung ke Google Sheets REST API v4.
 * Seluruh 7 tabel pembukuan + snapshot JSON utuh dikirim dalam SATU panggilan `values:batchUpdate`!
 */
export async function syncPushToGoogleSheetsV4(
  state: KmhAppState,
  config: GoogleSheetsDirectConfig
): Promise<{ ok: boolean; message: string; syncedAt?: string; tokenExpired?: boolean }> {
  const token = config.accessToken.trim();
  const spreadsheetId = extractSpreadsheetId(config.spreadsheetId);

  if (!token || !spreadsheetId) {
    return {
      ok: false,
      message: 'Silakan isi Token Login Google dan pilih/buat Spreadsheet Google Drive terlebih dahulu.',
    };
  }

  if (isGoogleTokenExpired(config)) {
    return { ok: false, tokenExpired: true, message: TOKEN_EXPIRED_MESSAGE };
  }

  try {
    await ensureTabsExist(token, spreadsheetId);

    const syncedAt = new Date().toISOString();

    const salesRows = [
      [
        'No Nota',
        'Waktu',
        'Event / Lokasi',
        'Kasir',
        'Metode Bayar',
        'Status',
        'Subtotal (Rp)',
        'Diskon (Rp)',
        'Total Tagihan (Rp)',
        'Total HPP Terhitung (Rp)',
        'Ada Item Tanpa HPP?',
        'Bagi Hasil Operator (Rp)',
        'Dibayar (Rp)',
        'Kembalian (Rp)',
        'Sisa Piutang PO (Rp)',
        'Pelanggan',
        'Catatan',
        'Dibatalkan',
      ],
      ...state.sales.map((s) => [
        s.invoiceNumber,
        s.createdAt,
        s.eventName,
        s.cashierName,
        s.paymentMethod,
        s.paymentStatus,
        s.subtotal,
        s.discountAmount,
        s.totalAmount,
        s.totalHpp,
        s.hasUnsetHppItems ? 'Ya (Sebagian Estimasi)' : 'Lengkap',
        s.totalOperatorShare,
        s.amountPaid,
        s.changeAmount,
        s.remainingDebt,
        s.customerName || '-',
        s.notes || '-',
        s.voidedAt ? `BATAL: ${s.voidReason || '-'}` : '-',
      ]),
    ];

    const lineRows: (string | number)[][] = [
      [
        'No Nota',
        'Waktu',
        'Unit Usaha',
        'Kode SKU',
        'Nama Produk/Jasa',
        'Jumlah',
        'Satuan',
        'Harga Jual (Rp)',
        'Subtotal (Rp)',
        'HPP Baris (Rp)',
        'Petugas / Terapis / Barista',
        'Bagi Hasil (Rp)',
      ],
    ];
    state.sales.forEach((s) => {
      if (s.voidedAt) return; // nota batal tidak dihitung sebagai barang terjual
      s.lines.forEach((ln) => {
        lineRows.push([
          s.invoiceNumber,
          s.createdAt,
          ln.unitId,
          ln.sku,
          ln.name,
          ln.quantity,
          ln.unitLabel,
          ln.unitPrice,
          ln.subtotal,
          ln.totalHpp,
          ln.operatorName || '-',
          ln.operatorShareAmount,
        ]);
      });
    });

    const ledgerRows = [
      [
        'ID',
        'Waktu',
        'Arus',
        'Aktivitas SAK EMKM',
        'Kategori',
        'Unit Usaha',
        'Dompet Kas',
        'Nominal (Rp)',
        'Keterangan',
        'Dicatat Oleh',
      ],
      ...state.cashLedger.map((c) => [
        c.id,
        c.createdAt,
        c.direction === 'in' ? 'UANG MASUK' : 'UANG KELUAR',
        c.activity.toUpperCase(),
        c.category,
        c.unitId,
        c.walletId,
        c.amount,
        c.description,
        c.recordedBy,
      ]),
    ];

    const materialRows = [
      [
        'Kode',
        'Nama Bahan / Kemasan',
        'Unit Usaha',
        'Satuan Beli',
        'Harga Beli Terakhir (Rp)',
        'Harga Modal per Satuan Pakai (Rp)',
        'Stok Basecamp',
        'Stok Stan Bazar',
        'Total Stok',
        'Batas Aman (Reorder Point)',
        'Satuan Pakai',
        'Catatan FIFO',
      ],
      ...state.materials.map((m) => [
        m.code,
        m.name,
        m.unitId,
        m.purchaseUnit,
        m.lastPurchasePackPrice,
        m.costPerRecipeUnit,
        m.stockBasecamp,
        m.stockBooth,
        m.stockBasecamp + m.stockBooth,
        m.minStockAlert,
        m.recipeUnit,
        m.fifoBatchInfo || '-',
      ]),
    ];

    const recipeRows = [
      [
        'ID Resep',
        'Judul Resep / SOP',
        'Unit Usaha',
        'Hasil Porsi',
        'Durasi (Menit)',
        'HPP Otomatis per Porsi (Rp)',
        'Ringkasan Bahan',
        'Panduan Inklusif',
      ],
      ...state.recipes.map((r) => {
        const hpp = computeRecipeHpp(r, state.materials).hppPerPortion;
        const summary = r.ingredients
          .map((i) => `${i.amount} ${i.recipeUnit} ${i.rawMaterialName}`)
          .join('; ');
        return [
          r.id,
          r.title,
          r.unitId,
          r.yieldPortions,
          r.prepMinutes,
          hpp,
          summary,
          r.inclusiveTips,
        ];
      }),
    ];

    const catalogRows = [
      [
        'SKU',
        'Nama Menu / Jasa',
        'Unit Usaha',
        'Jenis',
        'Harga Jual (Rp)',
        'Mode HPP',
        'HPP Aktif (Rp)',
        'Saran Harga Ideal (Rp)',
        'Stok Barang Jadi',
        'Bagi Hasil (%)',
      ],
      ...state.catalog.map((item) => {
        const info = resolveMenuItemHppAndRecommendation(item, state.recipes, state.materials);
        return [
          item.sku,
          item.name,
          item.unitId,
          item.kind,
          item.sellingPrice,
          item.hppMode,
          info.effectiveHpp,
          info.recommendedIdealPrice || '-',
          item.kind === 'barang_jadi' ? item.finishedStock : 'Resep/Jasa',
          item.operatorSharePercent,
        ];
      }),
    ];

    // Pecah JSON state ke potongan maks 40.000 karakter per sel (batas per sel Google Sheets = 50.000 karakter)
    const cleanState: KmhAppState = {
      ...state,
      sales: state.sales.map((s) => ({ ...s, syncedToSheets: true })),
      cashLedger: state.cashLedger.map((c) => ({ ...c, syncedToSheets: true })),
    };
    const fullJson = JSON.stringify(cleanState);
    const chunkSize = 40_000;
    const jsonChunks: string[][] = [['Chunk_Index', 'Payload_JSON']];
    for (let i = 0, idx = 0; i < fullJson.length; i += chunkSize, idx++) {
      jsonChunks.push([String(idx), fullJson.slice(i, i + chunkSize)]);
    }

    const activeSales = state.sales.filter((s) => !s.voidedAt);
    const totalOmzet = activeSales.reduce((acc, s) => acc + s.totalAmount, 0);
    const summaryRows = [
      [`${state.businessName || 'PeKa'} — RINGKASAN SINKRONISASI`, ''],
      ['Terakhir Disinkronkan', syncedAt],
      ['Jumlah Transaksi Kasir', activeSales.length],
      ['Jumlah Nota Dibatalkan', state.sales.length - activeSales.length],
      ['Total Omzet Tercatat (Rp)', totalOmzet],
      ['Jumlah Bahan Supply Chain', state.materials.length],
      ['Jumlah Daftar Resep & SOP', state.recipes.length],
    ];

    // Kosongkan isi lama dulu, supaya baris/potongan JSON lama tidak tertinggal
    // saat data sekarang lebih sedikit dari kiriman sebelumnya.
    const clearRes = await fetchWithRetry(
      `${SHEETS_BASE}/${encodeURIComponent(spreadsheetId)}/values:batchClear`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ ranges: REQUIRED_TABS }),
      }
    );
    if (clearRes.status === 401) {
      return { ok: false, tokenExpired: true, message: TOKEN_EXPIRED_MESSAGE };
    }

    const batchRes = await fetchWithRetry(
      `${SHEETS_BASE}/${encodeURIComponent(spreadsheetId)}/values:batchUpdate`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          valueInputOption: 'RAW',
          data: [
            { range: 'Ringkasan_KMH!A1', values: summaryRows },
            { range: 'Transaksi_Penjualan!A1', values: salesRows },
            { range: 'Item_Terjual!A1', values: lineRows },
            { range: 'Buku_Arus_Kas!A1', values: ledgerRows },
            { range: 'Supply_Chain_Bahan!A1', values: materialRows },
            { range: 'Daftar_Resep_SOP!A1', values: recipeRows },
            { range: 'Katalog_Menu!A1', values: catalogRows },
            { range: 'Backup_State_JSON!A1', values: jsonChunks },
          ],
        }),
      }
    );

    if (batchRes.status === 401) {
      return { ok: false, tokenExpired: true, message: TOKEN_EXPIRED_MESSAGE };
    }
    if (!batchRes.ok) {
      const errBody = await batchRes.text();
      return {
        ok: false,
        message: `Sinkronisasi ditolak Google Sheets API (HTTP ${batchRes.status}): ${errBody.slice(0, 120)}`,
      };
    }

    return {
      ok: true,
      syncedAt,
      message: 'Berhasil mengirim seluruh data ke Google Spreadsheet.',
    };
  } catch (err) {
    return {
      ok: false,
      message: `Gagal terhubung ke Google Sheets API (data lokal HP tetap aman): ${String(err)}`,
    };
  }
}

/**
 * Menarik data terbaru langsung dari Google Sheets REST API v4 (`values:get`)
 * sehingga semua anggota melihat Daftar Resep, Stok, dan Laporan terbaru.
 */
export async function syncPullFromGoogleSheetsV4(
  config: GoogleSheetsDirectConfig
): Promise<{ ok: boolean; state?: KmhAppState; message: string; tokenExpired?: boolean }> {
  const token = config.accessToken.trim();
  const spreadsheetId = extractSpreadsheetId(config.spreadsheetId);

  if (!token || !spreadsheetId) {
    return {
      ok: false,
      message: 'Token Google atau ID Spreadsheet belum diisi.',
    };
  }

  if (isGoogleTokenExpired(config)) {
    return { ok: false, tokenExpired: true, message: TOKEN_EXPIRED_MESSAGE };
  }

  try {
    const res = await fetchWithRetry(
      `${SHEETS_BASE}/${encodeURIComponent(spreadsheetId)}/values/Backup_State_JSON!A2:B`,
      {
        headers: { Authorization: `Bearer ${token}` },
      }
    );
    if (res.status === 401) {
      return { ok: false, tokenExpired: true, message: TOKEN_EXPIRED_MESSAGE };
    }
    if (!res.ok) {
      return {
        ok: false,
        message: `Gagal menarik data dari Spreadsheet (HTTP ${res.status}).`,
      };
    }
    const body = (await res.json()) as { values?: string[][] };
    const rows = body.values || [];
    if (rows.length === 0) {
      return {
        ok: false,
        message: 'Spreadsheet masih kosong. Silakan lakukan Kirim/Push pertama dari HP Pengurus.',
      };
    }
    const joined = rows
      .sort((a, b) => Number(a[0] || 0) - Number(b[0] || 0))
      .map((r) => r[1] || '')
      .join('');

    const parsed = JSON.parse(joined) as KmhAppState;
    if (!parsed || !Array.isArray(parsed.sales) || !Array.isArray(parsed.cashLedger)) {
      return { ok: false, message: 'Data di Spreadsheet tidak lengkap atau rusak. Data di HP tidak diubah.' };
    }
    return {
      ok: true,
      state: parsed,
      message: 'Berhasil memperbarui data menu, stok, dan keuangan dari Google Spreadsheet.',
    };
  } catch (err) {
    return {
      ok: false,
      message: `Gagal membaca data dari Google Sheets: ${String(err)}`,
    };
  }
}
