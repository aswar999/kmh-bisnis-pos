/**
 * Tipe data & aturan Tiket Bantuan (konsep sama dengan infiApp).
 * Server: perantara di tools/peka-support-relay (GitHub Issues di repo private).
 * File ini murni (tanpa React Native) supaya bisa dites otomatis.
 */

export type TicketStatus = 'open' | 'closed';

export interface TicketSummary {
  id: number;
  title: string;
  category: string;
  category_label: string;
  priority: string;
  priority_label: string;
  status: TicketStatus;
  status_label: string;
  has_new_reply?: boolean;
  created_at: string | null;
  updated_at: string | null;
}

export interface TicketReply {
  id: number;
  author: string;
  is_staff: boolean;
  message: string;
  created_at: string | null;
}

export interface TicketDetail extends TicketSummary {
  description: string;
  item_name: string;
  rating: number | null;
  rating_feedback: string;
  can_reply: boolean;
  can_rate: boolean;
  replies: TicketReply[];
}

export interface TicketOptions {
  incident: boolean;
  categories: { value: string; label: string; items: { id: number; name: string }[] }[];
  priorities: { value: string; label: string }[];
  oath: string;
}

export interface ErrorRecord {
  message: string;
  stack?: string;
  fatal: boolean;
  at: string;
  screen: string;
}

export interface ReportContext {
  appVersion: string;
  buildVersion: string;
  device: string;
  os: string;
  screen: string;
  screenReader: boolean;
  reportedAt: string;
}

export interface TicketDiagnostics {
  app_version: string;
  build: string;
  device: string;
  os: string;
  screen: string;
  screen_reader: boolean;
  reported_at: string;
  errors: ErrorRecord[];
}

export interface NewTicketInput {
  title: string;
  category: string;
  item_id?: number;
  item_name?: string;
  priority: string;
  description: string;
  oath: boolean;
  contact?: string;
  diagnostics?: TicketDiagnostics;
}

export const LIMITS = {
  title: 255,
  descriptionMin: 10,
  description: 15000,
  reply: 5000,
  feedback: 2000,
  contact: 100,
  errors: 5,
  stack: 1500,
};

/** Kesalahan dari server laporan: pesan sudah dalam bahasa pengguna. */
export class SupportApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public field?: string
  ) {
    super(message);
  }
}

/** Membuka bungkus balasan { ok, data } / { ok: false, error, message, field }. */
export function unwrapEnvelope<T>(status: number, json: unknown, fallbackMessage: string): T {
  const body = (json && typeof json === 'object' ? json : null) as
    | { ok?: boolean; data?: unknown; error?: string; message?: string; field?: string }
    | null;
  if (status >= 200 && status < 300 && body?.ok) {
    return body.data as T;
  }
  throw new SupportApiError(
    status,
    body?.error || (status === 401 ? 'unauthorized' : 'unknown'),
    body?.message || fallbackMessage,
    body?.field
  );
}

// Pola yang mirip data pribadi dibuang dari catatan error otomatis.
const PHONE_RE = /(\+?62|0)8\d{7,12}/g;
const EMAIL_RE = /[\w.+-]+@[\w-]+\.[\w.-]+/g;

export function scrubPersonalData(text: string): string {
  return text.replace(EMAIL_RE, '[email]').replace(PHONE_RE, '[nomor]');
}

/** Info teknis yang ikut dikirim. Tidak memuat data usaha. */
export function buildDiagnostics(
  context: ReportContext,
  errors: ErrorRecord[],
  includeErrors: boolean
): TicketDiagnostics {
  return {
    app_version: context.appVersion,
    build: context.buildVersion,
    device: context.device,
    os: context.os,
    screen: context.screen,
    screen_reader: context.screenReader,
    reported_at: context.reportedAt,
    errors: includeErrors
      ? errors.slice(0, LIMITS.errors).map((e) => ({
          message: scrubPersonalData(e.message).slice(0, 300),
          stack: e.stack ? scrubPersonalData(e.stack).slice(0, LIMITS.stack) : undefined,
          fatal: e.fatal,
          at: e.at,
          screen: e.screen,
        }))
      : [],
  };
}

/** Ringkasan info teknis untuk diperiksa pengguna sebelum mengirim. */
export function describeDiagnostics(d: TicketDiagnostics): string {
  return [
    `Layar: ${d.screen}`,
    `Versi aplikasi: ${d.app_version} (build ${d.build})`,
    `Perangkat: ${d.device}, ${d.os}`,
    `Pembaca layar aktif: ${d.screen_reader ? 'ya' : 'tidak'}`,
    `Catatan error terlampir: ${d.errors.length}`,
  ].join('\n');
}

/** Pemeriksaan sebelum kirim; pesan & kolom sama gayanya dengan balasan server. */
export function validateNewTicket(input: NewTicketInput): { field: string; message: string } | null {
  if (!input.category) return { field: 'category', message: 'Pilih kategori masalah.' };
  if (!input.title.trim()) return { field: 'title', message: 'Judul wajib diisi.' };
  if (input.title.trim().length > LIMITS.title) return { field: 'title', message: 'Judul terlalu panjang.' };
  if (input.description.trim().length < LIMITS.descriptionMin) {
    return { field: 'description', message: 'Penjelasan paling sedikit 10 karakter.' };
  }
  if (input.description.trim().length > LIMITS.description) {
    return { field: 'description', message: 'Penjelasan terlalu panjang.' };
  }
  if (!input.oath) return { field: 'oath', message: 'Centang pernyataan dulu.' };
  return null;
}

/** Pilihan cadangan bila server belum mengirim daftar kategori. */
export const FALLBACK_OPTIONS: TicketOptions = {
  incident: false,
  categories: [
    { value: 'aplikasi_macet', label: 'Aplikasi macet atau tertutup', items: [] },
    { value: 'hitungan_salah', label: 'Hitungan atau laporan salah', items: [] },
    { value: 'tampilan_talkback', label: 'Tampilan, keyboard, atau TalkBack', items: [] },
    { value: 'printer', label: 'Printer atau nota', items: [] },
    { value: 'saran', label: 'Saran atau permintaan fitur', items: [] },
    { value: 'lainnya', label: 'Lainnya', items: [] },
  ],
  priorities: [
    { value: 'low', label: 'Rendah' },
    { value: 'medium', label: 'Sedang' },
    { value: 'high', label: 'Tinggi, usaha terganggu' },
  ],
  oath: 'Saya menyatakan laporan ini benar dan tidak berisi data pribadi orang lain.',
};
