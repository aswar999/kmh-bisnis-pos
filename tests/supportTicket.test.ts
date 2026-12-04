import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDiagnostics,
  NewTicketInput,
  ReportContext,
  scrubPersonalData,
  SupportApiError,
  unwrapEnvelope,
  validateNewTicket,
} from '../src/utils/supportTicket';

const context: ReportContext = {
  appVersion: '1.1.0',
  buildVersion: '3',
  device: 'samsung SM-A525F',
  os: 'Android API 34',
  screen: 'Kasir',
  screenReader: true,
  reportedAt: '2026-12-02T07:00:00.000Z',
};

const base: NewTicketInput = {
  title: 'Aplikasi tertutup',
  category: 'aplikasi_macet',
  priority: 'high',
  description: 'Setelah tekan Bayar aplikasi tertutup.',
  oath: true,
};

test('balasan sukses membuka isi data', () => {
  assert.deepEqual(unwrapEnvelope(200, { ok: true, data: { id: 12 } }, 'gagal'), { id: 12 });
});

test('balasan gagal menjadi SupportApiError dengan pesan dan kolom dari server', () => {
  assert.throws(
    () => unwrapEnvelope(422, { ok: false, error: 'validation', message: 'Judul wajib diisi.', field: 'title' }, 'gagal'),
    (e: unknown) =>
      e instanceof SupportApiError && e.message === 'Judul wajib diisi.' && e.field === 'title' && e.status === 422
  );
});

test('balasan tanpa isi JSON memakai pesan cadangan', () => {
  assert.throws(
    () => unwrapEnvelope(502, null, 'Tidak bisa terhubung'),
    (e: unknown) => e instanceof SupportApiError && e.message === 'Tidak bisa terhubung'
  );
  assert.throws(
    () => unwrapEnvelope(401, null, 'x'),
    (e: unknown) => e instanceof SupportApiError && e.code === 'unauthorized'
  );
});

test('nomor HP dan email dibuang dari catatan error', () => {
  assert.equal(scrubPersonalData('gagal kirim ke 081234567890'), 'gagal kirim ke [nomor]');
  assert.equal(scrubPersonalData('user budi@contoh.id error'), 'user [email] error');
  assert.equal(scrubPersonalData('+6281234567890'), '[nomor]');
});

test('info teknis menyertakan error hanya bila diizinkan, maksimal 5', () => {
  const errors = Array.from({ length: 8 }, (_, i) => ({
    message: `Error ${i} untuk 081234567890`,
    stack: 'at Kasir',
    fatal: i === 0,
    at: context.reportedAt,
    screen: 'Kasir',
  }));
  const withErrors = buildDiagnostics(context, errors, true);
  assert.equal(withErrors.errors.length, 5);
  assert.equal(withErrors.errors[0].message, 'Error 0 untuk [nomor]');
  assert.equal(withErrors.screen_reader, true);
  assert.equal(buildDiagnostics(context, errors, false).errors.length, 0);
});

test('tiket baru diperiksa sebelum dikirim', () => {
  assert.equal(validateNewTicket(base), null);
  assert.equal(validateNewTicket({ ...base, category: '' })?.field, 'category');
  assert.equal(validateNewTicket({ ...base, title: '  ' })?.field, 'title');
  assert.equal(validateNewTicket({ ...base, description: 'pendek' })?.field, 'description');
  assert.equal(validateNewTicket({ ...base, oath: false })?.field, 'oath');
});
