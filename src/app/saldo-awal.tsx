import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';

import { A11yButton, A11yCard, A11yField, A11yText, useAccessibleTheme } from '../components/A11yPrimitives';
import { TabScreen } from '../components/TabScreen';
import { useKmhStore } from '../context/KmhStoreContext';
import { confirmAction, notify } from '../services/a11yFeedback';
import { isIntermediateMaterial } from '../utils/bom';
import { parseDayInput } from '../utils/eventShare';
import { formatRp, formatWaktuSingkat, parseDecimalInput } from '../utils/formatters';
import { openingTotals, OpeningPayload } from '../utils/openingBalances';
import { baseUnitName, convertQtyText, defaultPurchaseUnit, toBaseQty } from '../utils/units';
import { UnitQtyField } from '../components/UnitQtyField';

type StepKey = 'intro' | 'uang' | 'stok' | 'alat' | 'piutang' | 'utang' | 'ringkasan';
const FULL: StepKey[] = ['intro', 'uang', 'stok', 'alat', 'piutang', 'utang', 'ringkasan'];
/** Versi singkat untuk yang baru mulai: uang yang disiapkan dan alat yang sudah dibeli. */
const SHORT: StepKey[] = ['intro', 'uang', 'alat', 'ringkasan'];
const txt = (v: number | undefined) => (v ? String(v) : '');

interface Row {
  key: string;
  id?: string;
  name: string;
  amount: string;
  extra: string;
  paid?: number;
}

let seq = 0;
const newRow = (r: Partial<Row> = {}): Row => ({ key: `r${++seq}`, name: '', amount: '', extra: '', ...r });

/**
 * Saldo Awal: untuk usaha yang sudah berjalan sebelum memakai PeKa. Satu topik per langkah,
 * lalu ringkasan harta, utang, dan modal awal sebelum disimpan.
 */
export default function SaldoAwalScreen() {
  const router = useRouter();
  const { state, saveOpeningBalances } = useKmhStore();
  const { palette } = useAccessibleTheme();
  const ob = state.openingBalances;
  const params = useLocalSearchParams<{ mode?: string }>();
  const [short, setShort] = useState(params.mode === 'singkat');
  const order = short ? SHORT : FULL;
  const STEPS = order.length;

  const [step, setStep] = useState(1);
  const key = order[step - 1];
  const [dateText, setDateText] = useState(() => {
    if (!ob) return '';
    const d = new Date(ob.date);
    return `${String(d.getDate()).padStart(2, '0')}-${String(d.getMonth() + 1).padStart(2, '0')}-${d.getFullYear()}`;
  });
  const [wallets, setWallets] = useState<Record<string, string>>(() =>
    Object.fromEntries(state.wallets.map((w) => [w.id, txt(w.openingBalance)]))
  );
  const stockMaterials = state.materials.filter((m) => !isIntermediateMaterial(m));
  const goodsItems = state.catalog.filter((c) => c.kind === 'barang_jadi');
  const [mats, setMats] = useState<Record<string, { qty: string; price: string; unit: string }>>(() =>
    Object.fromEntries(
      stockMaterials.map((m) => [
        m.id,
        { qty: txt(Math.round((m.stockBasecamp + m.stockBooth) * 100) / 100), price: txt(m.lastPurchasePackPrice), unit: baseUnitName(m) },
      ])
    )
  );
  const [goods, setGoods] = useState<Record<string, { qty: string; cost: string }>>(() =>
    Object.fromEntries(goodsItems.map((c) => [c.id, { qty: txt(c.finishedStock), cost: txt(c.manualHpp) }]))
  );
  const [assets, setAssets] = useState<Row[]>(() =>
    (state.fixedAssets || []).filter((a) => a.opening).map((a) => newRow({ id: a.id, name: a.name, amount: String(a.cost), extra: String(a.usefulLifeMonths) }))
  );
  const [receivables, setReceivables] = useState<Row[]>(() =>
    (state.openingReceivables || []).map((r) => newRow({ id: r.id, name: r.customerName, amount: String(r.totalAmount), paid: r.paidAmount }))
  );
  const [payables, setPayables] = useState<Row[]>(() =>
    state.payables.filter((p) => p.opening).map((p) => newRow({ id: p.id, name: p.creditorName, amount: String(p.totalAmount), paid: p.paidAmount }))
  );
  const [loan, setLoan] = useState(txt(ob?.loan));
  const [deposits, setDeposits] = useState<Row[]>(() =>
    (state.openingDeposits || []).map((d) => newRow({ id: d.id, name: d.customerName, amount: String(d.totalAmount), paid: d.usedAmount }))
  );

  const payload = useMemo((): OpeningPayload => {
    const date = (dateText.trim() && parseDayInput(dateText)) || new Date().toISOString();
    return {
      date,
      wallets: Object.fromEntries(Object.entries(wallets).map(([k, v]) => [k, parseDecimalInput(v)])),
      materials: Object.entries(mats).map(([id, v]) => {
        const m = state.materials.find((x) => x.id === id);
        return { id, qty: m ? toBaseQty(m, parseDecimalInput(v.qty), v.unit) : parseDecimalInput(v.qty), packPrice: parseDecimalInput(v.price) };
      }),
      goods: Object.entries(goods).map(([id, v]) => ({ id, qty: parseDecimalInput(v.qty), unitCost: parseDecimalInput(v.cost) })),
      assets: assets.map((a) => ({ id: a.id, name: a.name, value: parseDecimalInput(a.amount), lifeMonths: parseDecimalInput(a.extra) || 36 })),
      receivables: receivables.map((r) => ({ id: r.id, name: r.name, amount: parseDecimalInput(r.amount), paid: r.paid })),
      payables: payables.map((r) => ({ id: r.id, name: r.name, amount: parseDecimalInput(r.amount), paid: r.paid })),
      loan: parseDecimalInput(loan),
      deposits: deposits.map((r) => ({ id: r.id, name: r.name, amount: parseDecimalInput(r.amount), used: r.paid })),
    };
  }, [dateText, wallets, mats, goods, assets, receivables, payables, loan, deposits, state.materials]);
  const totals = openingTotals(state, payload);

  const go = (n: number) => setStep(Math.min(STEPS, Math.max(1, n)));
  const nav = (check?: () => string | null) => (
    <View style={{ marginTop: 8 }}>
      {step < STEPS ? (
        <A11yButton
          label="Lanjut"
          onPress={() => {
            const err = check?.();
            if (err) {
              notify(err, 'error');
              return;
            }
            go(step + 1);
          }}
          style={{ marginBottom: 8 }}
        />
      ) : null}
      {step > 1 ? <A11yButton variant="outline" label="Kembali" onPress={() => go(step - 1)} /> : null}
    </View>
  );

  /** Tombol di atas langkah yang masih kosong, supaya tidak perlu menggeser melewati kolom kosong. */
  const skip = (empty: boolean, label = 'Tidak ada, lanjut') =>
    empty ? <A11yButton variant="secondary" label={label} onPress={() => go(step + 1)} style={{ marginBottom: 12 }} /> : null;

  const rowsEditor = (
    rows: Row[],
    setRows: (fn: (prev: Row[]) => Row[]) => void,
    labels: { name: string; amount: string; extra?: string; extraHelp?: string; add: string; noun: string; paidNote?: string }
  ) => (
    <>
      {rows.map((r, i) => (
        <A11yCard key={r.key}>
          <A11yField
            label={`${labels.name} ${i + 1}`}
            value={r.name}
            onChangeText={(v) => setRows((prev) => prev.map((x) => (x.key === r.key ? { ...x, name: v } : x)))}
          />
          <A11yField
            label={`${labels.amount}${r.name ? ` ${r.name}` : ''}`}
            keyboardType="number-pad"
            value={r.amount}
            onChangeText={(v) => setRows((prev) => prev.map((x) => (x.key === r.key ? { ...x, amount: v } : x)))}
          />
          {labels.extra ? (
            <A11yField
              label={`${labels.extra}${r.name ? ` ${r.name}` : ''}`}
              helperText={labels.extraHelp}
              keyboardType="number-pad"
              value={r.extra}
              onChangeText={(v) => setRows((prev) => prev.map((x) => (x.key === r.key ? { ...x, extra: v } : x)))}
            />
          ) : null}
          {r.paid ? (
            <A11yText variant="caption" color={palette.textSecondary}>
              {labels.paidNote || 'Sudah dibayar'} {formatRp(r.paid)} lewat PeKa.
            </A11yText>
          ) : null}
          <A11yButton
            compact
            variant="outline"
            label={`Hapus ${r.name || `${labels.noun} ${i + 1}`}`}
            onPress={() => setRows((prev) => prev.filter((x) => x.key !== r.key))}
          />
        </A11yCard>
      ))}
      <A11yButton variant="secondary" label={labels.add} onPress={() => setRows((prev) => [...prev, newRow({ extra: labels.extra ? '36' : '' })])} />
    </>
  );

  const save = async () => {
    const ok = await confirmAction(
      'Simpan saldo awal?',
      `Harta awal ${formatRp(totals.cash + totals.inventory + totals.assets + totals.receivables)}, utang awal ${formatRp(totals.payables + totals.loan + totals.deposits)}, modal awal ${formatRp(totals.equity)}. Saldo awal bisa diubah lagi nanti dari Pengaturan.`,
      'Simpan',
      false
    );
    if (!ok) return;
    saveOpeningBalances(payload);
    notify(`Saldo awal disimpan. Modal awal ${formatRp(totals.equity)}`, 'success', 'saved');
    router.back();
  };

  return (
    <TabScreen>
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 64 }} keyboardShouldPersistTaps="handled">
        <A11yText variant="caption" color={palette.textSecondary} style={{ marginBottom: 8 }}>
          Langkah {step} dari {STEPS}
        </A11yText>

        {key === 'intro' ? (
          <>
            <A11yText variant="section" isHeader style={{ marginBottom: 8 }}>
              {short ? 'Modal awal usaha Anda' : 'Usaha yang sudah berjalan'}
            </A11yText>
            {short ? (
              <A11yText style={{ marginBottom: 12 }}>
                Sebelum mulai berjualan, catat dulu modal yang Anda siapkan: uang untuk usaha dan alat yang sudah dibeli,
                misalnya gerobak atau kompor. Hanya dua pertanyaan. Ini bukan penjualan dan bukan biaya, jadi tidak
                mengubah laba, tetapi membuat laporan modal Anda benar sejak awal.
              </A11yText>
            ) : (
              <>
                <A11yText style={{ marginBottom: 10 }}>
                  Bila usaha Anda sudah berjalan sebelum memakai PeKa, catat dulu apa yang dimiliki dan apa yang masih
                  menjadi utang pada hari mulai. Ini disebut saldo awal. Saldo awal bukan penjualan dan bukan biaya, jadi
                  tidak mengubah laba.
                </A11yText>
                <A11yText style={{ marginBottom: 12 }}>
                  Sesudah ini ada enam langkah: uang, stok, alat, piutang pelanggan, utang dan uang muka pelanggan, lalu
                  ringkasan.
                  Angka boleh perkiraan, dan bisa diubah lagi nanti. Langkah yang tidak ada isinya bisa dilewati.
                </A11yText>
              </>
            )}
            {ob ? (
              <A11yCard style={{ backgroundColor: palette.bgElevated }}>
                <A11yText>Saldo awal terakhir disimpan {formatWaktuSingkat(ob.savedAt)}, modal awal {formatRp(ob.equity)}.</A11yText>
              </A11yCard>
            ) : null}
            <A11yField
              label="Tanggal mulai memakai PeKa (boleh kosong)"
              placeholder="Misal: 01-12-2026"
              helperText="Kosongkan bila mulai hari ini."
              value={dateText}
              onChangeText={setDateText}
            />
            {nav(() => (dateText.trim() && !parseDayInput(dateText) ? 'Tanggal belum sesuai. Tulis seperti 01-12-2026.' : null))}
            <A11yButton variant="outline" label="Isi Nanti" accessibilityHint="Kembali tanpa menyimpan. Saldo awal bisa diisi dari Pengaturan." onPress={() => router.back()} style={{ marginTop: 8 }} />
          </>
        ) : null}

        {key === 'uang' ? (
          <>
            <A11yText variant="section" isHeader style={{ marginBottom: 8 }}>
              {short ? 'Berapa uang yang Anda siapkan untuk usaha?' : 'Uang usaha saat mulai'}
            </A11yText>
            <A11yText style={{ marginBottom: 12 }}>
              {short
                ? 'Tulis di tempat uang itu disimpan: tunai di tangan, saldo QRIS, atau rekening bank. Uang untuk kebutuhan pribadi tidak dihitung.'
                : 'Hitung uang usaha di tiap tempat. Uang pribadi tidak dihitung.'}
            </A11yText>
            {skip(Object.values(wallets).every((v) => !parseDecimalInput(v)))}
            {state.wallets.map((w) => (
              <A11yField
                key={w.id}
                label={`Uang di ${w.name} (rupiah)`}
                keyboardType="number-pad"
                value={wallets[w.id] ?? ''}
                onChangeText={(v) => setWallets((prev) => ({ ...prev, [w.id]: v }))}
              />
            ))}
            {nav()}
          </>
        ) : null}

        {key === 'stok' ? (
          <>
            <A11yText variant="section" isHeader style={{ marginBottom: 8 }}>
              Stok saat mulai
            </A11yText>
            {stockMaterials.length + goodsItems.length === 0 ? (
              <A11yText style={{ marginBottom: 12 }}>
                Belum ada bahan atau barang. Tambahkan dulu di tab Stok dan Produk, lalu kembali ke sini lewat Pengaturan,
                Saldo Awal. Langkah ini boleh dilewati.
              </A11yText>
            ) : (
              <A11yText style={{ marginBottom: 12 }}>Hitung stok yang ada, lalu isi harga belinya terakhir.</A11yText>
            )}
            {skip(true, 'Lewati Langkah Ini')}
            {stockMaterials.map((m) => (
              <A11yCard key={m.id}>
                <A11yText bold>{m.name}</A11yText>
                <UnitQtyField
                  material={m}
                  label={`Stok ${m.name}`}
                  value={mats[m.id]?.qty ?? ''}
                  onChangeText={(v) => setMats((prev) => ({ ...prev, [m.id]: { ...prev[m.id], qty: v } }))}
                  unit={mats[m.id]?.unit || baseUnitName(m)}
                  onUnitChange={(u) =>
                    setMats((prev) => {
                      const cur = prev[m.id];
                      return { ...prev, [m.id]: { ...cur, unit: u, qty: convertQtyText(m, cur.qty, cur.unit, u, parseDecimalInput) } };
                    })
                  }
                />
                <A11yField
                  label={`Harga beli per ${defaultPurchaseUnit(m)} (rupiah)`}
                  keyboardType="number-pad"
                  value={mats[m.id]?.price ?? ''}
                  onChangeText={(v) => setMats((prev) => ({ ...prev, [m.id]: { ...prev[m.id], price: v } }))}
                />
              </A11yCard>
            ))}
            {goodsItems.map((c) => (
              <A11yCard key={c.id}>
                <A11yText bold>{c.name}</A11yText>
                <A11yField
                  label={`Stok ${c.name} (${c.unitLabel})`}
                  keyboardType="number-pad"
                  value={goods[c.id]?.qty ?? ''}
                  onChangeText={(v) => setGoods((prev) => ({ ...prev, [c.id]: { ...prev[c.id], qty: v } }))}
                />
                <A11yField
                  label={`Modal per ${c.unitLabel} (rupiah)`}
                  keyboardType="number-pad"
                  value={goods[c.id]?.cost ?? ''}
                  onChangeText={(v) => setGoods((prev) => ({ ...prev, [c.id]: { ...prev[c.id], cost: v } }))}
                />
              </A11yCard>
            ))}
            {nav()}
          </>
        ) : null}

        {key === 'alat' ? (
          <>
            <A11yText variant="section" isHeader style={{ marginBottom: 8 }}>
              {short ? 'Alat apa yang sudah Anda beli?' : 'Alat usaha yang sudah dimiliki'}
            </A11yText>
            {skip(assets.length === 0)}
            <A11yText style={{ marginBottom: 12 }}>
              Misalnya mesin, etalase, gerobak, atau motor untuk usaha. Isi kira-kira harga jualnya sekarang bila dijual
              bekas, dan berapa bulan lagi alat itu masih bisa dipakai. PeKa membagi nilainya per bulan sebagai
              penyusutan.
            </A11yText>
            {rowsEditor(assets, setAssets, {
              name: 'Nama alat',
              amount: 'Nilai sekarang (rupiah)',
              extra: 'Masih bisa dipakai berapa bulan',
              extraHelp: 'Misal 36 untuk tiga tahun. Isi 0 untuk tanah, yang tidak disusutkan.',
              add: 'Tambah Alat',
              noun: 'alat',
            })}
            {nav()}
          </>
        ) : null}

        {key === 'piutang' ? (
          <>
            <A11yText variant="section" isHeader style={{ marginBottom: 8 }}>
              Pelanggan yang masih berutang
            </A11yText>
            <A11yText style={{ marginBottom: 12 }}>
              Pelanggan atau warung yang belum melunasi pembelian sebelum memakai PeKa. Pelunasannya nanti dicatat di
              Keuangan, Utang, Piutang, dan Bagi Hasil.
            </A11yText>
            {skip(receivables.length === 0)}
            {rowsEditor(receivables, setReceivables, { name: 'Nama pelanggan', amount: 'Sisa utang', add: 'Tambah Pelanggan', noun: 'pelanggan' })}
            {nav()}
          </>
        ) : null}

        {key === 'utang' ? (
          <>
            <A11yText variant="section" isHeader style={{ marginBottom: 8 }}>
              Utang usaha dan pinjaman
            </A11yText>
            <A11yText style={{ marginBottom: 12 }}>
              Utang ke pemasok yang belum dibayar, dan sisa pokok pinjaman seperti KUR atau koperasi.
            </A11yText>
            {skip(payables.length === 0 && deposits.length === 0 && !parseDecimalInput(loan))}
            {rowsEditor(payables, setPayables, { name: 'Nama pemasok', amount: 'Sisa utang', add: 'Tambah Utang Pemasok', noun: 'utang' })}
            <A11yField
              label="Sisa pokok pinjaman (rupiah)"
              helperText="Tanpa bunga. Lihat di jadwal cicilan dari pemberi pinjaman. Isi 0 bila tidak ada."
              keyboardType="number-pad"
              value={loan}
              onChangeText={setLoan}
            />
            <A11yText variant="subheading" isHeader style={{ marginTop: 16, marginBottom: 8 }}>
              Uang muka dari pelanggan
            </A11yText>
            <A11yText style={{ marginBottom: 12 }}>
              Uang muka yang sudah diterima untuk pesanan atau layanan yang belum diberikan, misalnya uang muka rias
              pengantin. Uangnya sudah ikut dihitung di langkah uang. Selama belum diberikan, uang ini masih milik
              pelanggan.
            </A11yText>
            {rowsEditor(deposits, setDeposits, {
              name: 'Nama pelanggan',
              amount: 'Uang muka yang diterima',
              add: 'Tambah Uang Muka Pelanggan',
              noun: 'uang muka',
              paidNote: 'Sudah dipakai',
            })}
            {nav()}
          </>
        ) : null}

        {key === 'ringkasan' ? (
          <>
            <A11yText variant="section" isHeader style={{ marginBottom: 8 }}>
              Ringkasan saldo awal
            </A11yText>
            <A11yCard style={{ borderColor: palette.primary, borderWidth: 2 }}>
              <A11yText bold>Harta awal</A11yText>
              <A11yText>Uang: {formatRp(totals.cash)}</A11yText>
              <A11yText>Stok: {formatRp(totals.inventory)}</A11yText>
              <A11yText>Alat: {formatRp(totals.assets)}</A11yText>
              <A11yText>Piutang pelanggan: {formatRp(totals.receivables)}</A11yText>
              <A11yText bold style={{ marginTop: 8 }}>
                Utang awal
              </A11yText>
              <A11yText>Utang pemasok: {formatRp(totals.payables)}</A11yText>
              <A11yText>Sisa pinjaman: {formatRp(totals.loan)}</A11yText>
              {totals.deposits > 0 ? <A11yText>Uang muka pelanggan: {formatRp(totals.deposits)}</A11yText> : null}
              <A11yText bold style={{ marginTop: 8 }}>
                Modal awal: {formatRp(totals.equity)}
              </A11yText>
              <A11yText variant="caption" color={palette.textSecondary}>
                Modal awal adalah harta awal dikurangi utang awal, yaitu bagian usaha yang benar-benar milik Anda.
                {totals.equity < 0 ? ' Modal awal minus berarti utang lebih besar dari harta. Periksa lagi angkanya bila ini tidak sesuai.' : ''}
              </A11yText>
            </A11yCard>
            <A11yButton label="Simpan Saldo Awal" onPress={save} style={{ marginBottom: 8 }} />
            {short ? (
              <A11yButton
                variant="secondary"
                label="Isi Versi Lengkap"
                accessibilityHint="Menambah stok, piutang pelanggan, utang, dan pinjaman"
                onPress={() => {
                  setShort(false);
                  setStep(FULL.indexOf('stok') + 1);
                }}
                style={{ marginBottom: 8 }}
              />
            ) : null}
            {nav()}
          </>
        ) : null}
      </ScrollView>
    </TabScreen>
  );
}
