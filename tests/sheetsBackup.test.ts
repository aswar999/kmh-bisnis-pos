import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDemoState, DEMO_SCENARIOS } from '../src/data/demoScenarios';
import { DEFAULT_GOOGLE_SHEETS_CONFIG } from '../src/data/seedData';
import { GoogleSheetsDirectConfig, KmhAppState } from '../src/types/models';
import {
  assembleBackupJson,
  syncPullFromGoogleSheetsV4,
  syncPushToGoogleSheetsV4,
} from '../src/services/googleSheetsDirectSync';

const NOW = Date.UTC(2026, 11, 5, 3, 0, 0);
const config: GoogleSheetsDirectConfig = { ...DEFAULT_GOOGLE_SHEETS_CONFIG, accessToken: 'tes', spreadsheetId: 'ID' };

/** Server Google Sheets palsu di memori: cukup untuk Kirim dan Tarik Data. */
class FakeSheets {
  tabs = new Map<string, unknown[][]>();
  failNextWrite = false;
  /** Tunda kiriman tulis berikutnya sampai fungsi ini dipanggil. */
  holdWrites = false;
  private held: (() => void)[] = [];
  log: string[] = [];

  release() {
    const h = this.held;
    this.held = [];
    h.forEach((f) => f());
  }

  fetch = async (url: string, init?: RequestInit): Promise<Response> => {
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    if (url.includes('?fields=')) {
      return json({ sheets: [...REQUIRED].map((title) => ({ properties: { title } })) });
    }
    if (url.endsWith('values:batchUpdate')) {
      this.log.push('tulis');
      if (this.holdWrites) await new Promise<void>((r) => this.held.push(r));
      if (this.failNextWrite) {
        this.failNextWrite = false;
        return new Response('gagal', { status: 500 });
      }
      for (const d of body.data as { range: string; values: unknown[][] }[]) {
        const tab = d.range.split('!')[0];
        const rows = [...(this.tabs.get(tab) || [])];
        d.values.forEach((v, i) => (rows[i] = v));
        this.tabs.set(tab, rows);
      }
      return json({});
    }
    if (url.endsWith('values:batchClear')) {
      this.log.push('bersihkan');
      for (const r of body.ranges as string[]) {
        const [tab, a1] = r.split('!');
        const from = a1 ? Number(a1.match(/^A(\d+)/)?.[1] || 1) : 1;
        this.tabs.set(tab, (this.tabs.get(tab) || []).slice(0, from - 1));
      }
      return json({});
    }
    if (url.includes('/values/Backup_State_JSON')) {
      const rows = (this.tabs.get('Backup_State_JSON') || []).map((r) => r.slice(0, 6).map((c) => String(c)));
      return json(rows.length ? { values: rows } : {});
    }
    throw new Error(`permintaan tak dikenal: ${url}`);
  };
}

const REQUIRED = [
  'Ringkasan_KMH',
  'Transaksi_Penjualan',
  'Item_Terjual',
  'Buku_Arus_Kas',
  'Supply_Chain_Bahan',
  'Daftar_Resep_SOP',
  'Katalog_Menu',
  'Backup_State_JSON',
];

function json(v: unknown) {
  return new Response(JSON.stringify(v), { status: 200, headers: { 'Content-Type': 'application/json' } });
}

function withFake(fn: (s: FakeSheets) => Promise<void>) {
  return async () => {
    const fake = new FakeSheets();
    const real = globalThis.fetch;
    globalThis.fetch = fake.fetch as typeof fetch;
    try {
      await fn(fake);
    } finally {
      globalThis.fetch = real;
    }
  };
}

const big = createDemoState(DEMO_SCENARIOS[0].id, NOW);
const small: KmhAppState = { ...big, businessName: 'Usaha Kecil', sales: big.sales.slice(0, 2), cashLedger: big.cashLedger.slice(0, 2) };

test(
  'kirim yang gagal di tengah jalan tidak mengosongkan cadangan lama',
  withFake(async (fake) => {
    assert.equal((await syncPushToGoogleSheetsV4(big, config)).ok, true);
    fake.failNextWrite = true;
    const res = await syncPushToGoogleSheetsV4(small, config);
    assert.equal(res.ok, false);
    const pulled = await syncPullFromGoogleSheetsV4(config);
    assert.equal(pulled.ok, true);
    assert.equal(pulled.state?.businessName, big.businessName);
    assert.equal(pulled.state?.sales.length, big.sales.length);
  })
);

test(
  'kirim yang lebih kecil membersihkan sisa baris lama, dan tarik memakai kiriman terbaru',
  withFake(async (fake) => {
    await syncPushToGoogleSheetsV4(big, config);
    const bigRows = fake.tabs.get('Transaksi_Penjualan')!.length;
    await syncPushToGoogleSheetsV4(small, config);
    assert.deepEqual(fake.log.slice(-2), ['tulis', 'bersihkan']);
    assert.ok(fake.tabs.get('Transaksi_Penjualan')!.length < bigRows);
    const pulled = await syncPullFromGoogleSheetsV4(config);
    assert.equal(pulled.state?.businessName, 'Usaha Kecil');
  })
);

test('potongan sisa kiriman lama diabaikan, dan cadangan yang tidak utuh ditolak', () => {
  const header = ['Chunk_Index', 'Payload_JSON', 'Jumlah_Potongan', '2', 'Panjang_JSON', '10'];
  const ok = assembleBackupJson([header, ['0', '{"a":'], ['1', '12345'], ['2', 'SISA LAMA']]);
  assert.deepEqual(ok, { ok: true, json: '{"a":12345' });
  const missing = assembleBackupJson([header, ['0', '{"a":']]);
  assert.equal(missing.ok, false);
  const wrongLength = assembleBackupJson([header, ['0', '{"a":'], ['1', '1']]);
  assert.equal(wrongLength.ok, false);
  // Cadangan lama tanpa jumlah potongan tetap bisa ditarik
  assert.deepEqual(assembleBackupJson([['Chunk_Index', 'Payload_JSON'], ['1', 'b'], ['0', 'a']]), { ok: true, json: 'ab' });
  assert.equal(assembleBackupJson([]).ok, false);
});

test(
  'kiriman berdekatan diantre dan digabung, bukan tumpang tindih',
  withFake(async (fake) => {
    fake.holdWrites = true;
    const first = syncPushToGoogleSheetsV4(big, config);
    const second = syncPushToGoogleSheetsV4({ ...small, businessName: 'Kedua' }, config);
    const third = syncPushToGoogleSheetsV4({ ...small, businessName: 'Ketiga' }, config);
    await new Promise((r) => setTimeout(r, 10));
    // Hanya kiriman pertama yang sedang menulis
    assert.equal(fake.log.filter((l) => l === 'tulis').length, 1);
    fake.holdWrites = false;
    fake.release();
    const results = await Promise.all([first, second, third]);
    assert.ok(results.every((r) => r.ok));
    // Kedua dan ketiga digabung menjadi satu kiriman berisi data paling baru
    assert.equal(fake.log.filter((l) => l === 'tulis').length, 2);
    const pulled = await syncPullFromGoogleSheetsV4(config);
    assert.equal(pulled.state?.businessName, 'Ketiga');
  })
);
