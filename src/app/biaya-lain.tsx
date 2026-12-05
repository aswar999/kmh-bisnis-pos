import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';

import { A11yButton, A11yCard, A11yChoice, A11yField, A11yText, useAccessibleTheme } from '../components/A11yPrimitives';
import { TabScreen } from '../components/TabScreen';
import { useKmhStore } from '../context/KmhStoreContext';
import { notify } from '../services/a11yFeedback';
import { formatRp, formatRpLisan } from '../utils/formatters';
import { AllocationMethod, checkMonthlyAnswer, computeOverhead, ItemCost } from '../utils/overhead';

const STEPS = 4;

const parseRp = (raw: string): number | undefined => {
  const digits = raw.replace(/\D/g, '');
  return digits ? parseInt(digits, 10) : undefined;
};

/**
 * Halaman Hitung Biaya Lain: mengajari sekaligus menghitung biaya lain (overhead) usaha.
 * Angka diambil dari catatan; pengguna hanya menjawab yang belum tercatat, dan jawabannya diperiksa.
 */
export default function BiayaLainScreen() {
  const router = useRouter();
  const { state, updateOverheadSettings } = useKmhStore();
  const { palette } = useAccessibleTheme();
  const settings = state.overheadSettings || {};
  const [step, setStep] = useState(settings.reviewedAt ? 4 : 1);
  const result = useMemo(() => computeOverhead(state), [state]);

  // Jawaban sementara di layar
  const ex = settings.extraMonthly || {};
  const asText = (v?: number) => (v === undefined ? '' : String(v));
  const [sewa, setSewa] = useState(asText(ex.sewa));
  const [utilitas, setUtilitas] = useState(asText(ex.utilitas));
  const [gaji, setGaji] = useState(asText(ex.gaji));
  const [lainnya, setLainnya] = useState(asText(ex.lainnya));
  const [upah, setUpah] = useState(asText(settings.ownerWageMonthly));
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});

  const askSewa = result.missing.includes('sewa') || ex.sewa !== undefined;
  const askUtilitas = result.missing.includes('utilitas') || ex.utilitas !== undefined;

  const saveCosts = (): boolean => {
    const answers: [string, string, string, boolean][] = [
      ['sewa', sewa, 'Sewa tempat', askSewa],
      ['utilitas', utilitas, 'Listrik, air, dan internet', askUtilitas],
      ['gaji', gaji, 'Gaji karyawan', !result.salaryRecorded],
      ['lainnya', lainnya, 'Biaya rutin lain', true],
    ];
    const next: Record<string, string | undefined> = {};
    const extraMonthly: Record<string, number> = {};
    answers.forEach(([key, raw, label, asked]) => {
      if (!asked) return;
      const v = parseRp(raw);
      // Sewa dan listrik wajib dijawab (boleh 0 bila memang tidak ada)
      if (v === undefined && (key === 'sewa' || key === 'utilitas')) {
        next[key] = `Isi ${label.toLowerCase()} per bulan. Ketik 0 bila memang tidak ada.`;
        return;
      }
      const err = checkMonthlyAnswer(v ?? 0, label, result.revenueMonthly);
      if (err) next[key] = err;
      else extraMonthly[key] = v ?? 0;
    });
    setErrors(next);
    const firstErr = Object.values(next).find(Boolean);
    if (firstErr) {
      notify(firstErr, 'error');
      return false;
    }
    updateOverheadSettings({ extraMonthly });
    return true;
  };

  const saveWage = (): boolean => {
    const v = parseRp(upah) ?? 0;
    const err = checkMonthlyAnswer(v, 'Upah pemilik', result.revenueMonthly);
    setErrors(err ? { upah: err } : {});
    if (err) {
      notify(err, 'error');
      return false;
    }
    updateOverheadSettings({ ownerWageMonthly: v, reviewedAt: new Date().toISOString() });
    return true;
  };

  const go = (n: number) => {
    setStep(n);
    setErrors({});
  };

  return (
    <TabScreen>
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 64 }} keyboardShouldPersistTaps="handled">
        <A11yText variant="caption" color={palette.textSecondary} style={{ marginBottom: 8 }}>
          Langkah {step} dari {STEPS}
        </A11yText>

        {step === 1 ? (
          <>
            <A11yText variant="section" isHeader style={{ marginBottom: 8 }}>
              Apa itu biaya lain?
            </A11yText>
            <A11yText style={{ marginBottom: 10 }}>
              Modal sebuah produk bukan hanya bahannya. Ada biaya yang tidak menempel ke satu produk tapi tetap harus
              dibayar dari penjualan: sewa, listrik, gaji, dan alat yang makin aus.
            </A11yText>
            <A11yCard style={{ backgroundColor: palette.bgElevated }}>
              <A11yText bold style={{ marginBottom: 4 }}>
                Contoh segelas kopi seharga Rp18.000
              </A11yText>
              <A11yText>Modal bahan (kopi, susu, cup): Rp6.000</A11yText>
              <A11yText>Biaya lain (bagian sewa, listrik, gaji, mesin): Rp2.500</A11yText>
              <A11yText bold>Modal penuh: Rp8.500, untung bersih Rp9.500</A11yText>
            </A11yCard>
            <A11yText style={{ marginBottom: 14 }}>
              Banyak usaha hanya menghitung bahan, lalu heran kenapa uangnya tidak bertambah. PeKa menghitung biaya lain
              dari catatan Anda. Anda cukup melengkapi yang belum tercatat.
            </A11yText>
            <A11yButton label="Mulai Menghitung" onPress={() => go(2)} />
          </>
        ) : null}

        {step === 2 ? (
          <>
            <A11yText variant="section" isHeader style={{ marginBottom: 8 }}>
              Biaya bulanan usaha
            </A11yText>
            <A11yText bold style={{ marginBottom: 6 }}>
              Dari catatan 30 hari terakhir
            </A11yText>
            {result.sources.filter((s) => s.from !== 'jawaban').length === 0 ? (
              <A11yText style={{ marginBottom: 10 }}>Belum ada biaya yang tercatat.</A11yText>
            ) : (
              result.sources
                .filter((s) => s.from !== 'jawaban')
                .map((s) => (
                  <View key={s.key} accessible style={{ paddingVertical: 6, borderBottomWidth: 1, borderColor: palette.border }}>
                    <A11yText>
                      {s.label}: {formatRp(s.amount)}
                    </A11yText>
                    <A11yText variant="caption" color={palette.textSecondary}>
                      {s.from === 'aset' ? 'Dihitung dari daftar alat dan umur pakainya' : 'Dari catatan uang keluar'}
                    </A11yText>
                  </View>
                ))
            )}
            <A11yText variant="caption" color={palette.textSecondary} style={{ marginTop: 8, marginBottom: 12 }}>
              Belanja bahan tidak dihitung di sini karena sudah masuk modal bahan. Bagi hasil petugas juga tidak, karena
              sudah dihitung di setiap transaksi.
            </A11yText>

            <A11yText bold style={{ marginBottom: 6 }}>
              Lengkapi yang belum tercatat
            </A11yText>
            {askSewa ? (
              <A11yField
                label="Sewa tempat per bulan (Rp)"
                helperText="Belum ada catatan sewa 30 hari terakhir. Ketik 0 bila tempatnya milik sendiri."
                keyboardType="numeric"
                value={sewa}
                error={errors.sewa}
                onChangeText={(v) => {
                  setSewa(v);
                  setErrors((e) => ({ ...e, sewa: undefined }));
                }}
              />
            ) : null}
            {askUtilitas ? (
              <A11yField
                label="Listrik, air, dan internet per bulan (Rp)"
                helperText="Belum ada catatannya 30 hari terakhir."
                keyboardType="numeric"
                value={utilitas}
                error={errors.utilitas}
                onChangeText={(v) => {
                  setUtilitas(v);
                  setErrors((e) => ({ ...e, utilitas: undefined }));
                }}
              />
            ) : null}
            {!result.salaryRecorded ? (
            <A11yField
              label="Gaji karyawan per bulan (Rp)"
              helperText="Belum ada catatan gaji 30 hari terakhir. Kosongkan bila tidak punya karyawan."
              keyboardType="numeric"
              value={gaji}
              error={errors.gaji}
              onChangeText={(v) => {
                setGaji(v);
                setErrors((e) => ({ ...e, gaji: undefined }));
              }}
            />
            ) : null}
            <A11yField
              label="Biaya rutin lain per bulan (Rp)"
              helperText="Mis. iuran kebersihan, retribusi, perawatan alat, iklan. Kosongkan bila tidak ada."
              keyboardType="numeric"
              value={lainnya}
              error={errors.lainnya}
              onChangeText={(v) => {
                setLainnya(v);
                setErrors((e) => ({ ...e, lainnya: undefined }));
              }}
            />
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <A11yButton variant="outline" label="Kembali" onPress={() => go(1)} style={{ flex: 1 }} />
              <A11yButton label="Lanjut" onPress={() => saveCosts() && go(3)} style={{ flex: 1 }} />
            </View>
          </>
        ) : null}

        {step === 3 ? (
          <>
            <A11yText variant="section" isHeader style={{ marginBottom: 8 }}>
              Upah untuk diri Anda sendiri
            </A11yText>
            <A11yText style={{ marginBottom: 10 }}>
              Tenaga Anda juga ada harganya. Kalau tidak dihitung, usaha bisa terlihat untung padahal sebenarnya hanya
              membayar Anda di bawah upah yang wajar. Isi berapa yang pantas Anda terima per bulan bila Anda digaji orang
              lain untuk pekerjaan ini.
            </A11yText>
            <A11yField
              label="Upah pemilik per bulan (Rp)"
              helperText="Sebagai patokan, lihat upah minimum di daerah Anda. Ketik 0 bila tidak ingin dihitung."
              keyboardType="numeric"
              value={upah}
              error={errors.upah}
              onChangeText={(v) => {
                setUpah(v);
                setErrors({});
              }}
            />
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <A11yButton variant="outline" label="Kembali" onPress={() => go(2)} style={{ flex: 1 }} />
              <A11yButton label="Lihat Hasil" onPress={() => saveWage() && go(4)} style={{ flex: 1 }} />
            </View>
          </>
        ) : null}

        {step === 4 ? <Hasil result={result} onEdit={() => go(2)} onMethod={(m) => updateOverheadSettings({ method: m })} onDone={() => router.back()} /> : null}
      </ScrollView>
    </TabScreen>
  );
}

function Hasil({
  result,
  onEdit,
  onMethod,
  onDone,
}: {
  result: ReturnType<typeof computeOverhead>;
  onEdit: () => void;
  onMethod: (m: AllocationMethod) => void;
  onDone: () => void;
}) {
  const { palette } = useAccessibleTheme();
  const per10k = Math.round(result.overheadRate * 10_000);
  const losing = result.items.filter((i) => i.netProfit !== null && i.netProfit < 0);

  return (
    <>
      <A11yText variant="section" isHeader style={{ marginBottom: 8 }}>
        Hasil perhitungan
      </A11yText>

      {result.warnings.map((w) => (
        <A11yCard key={w} style={{ backgroundColor: palette.warnBg, borderColor: palette.warnBorder }}>
          <A11yText color={palette.warnText}>Perhatian: {w}</A11yText>
        </A11yCard>
      ))}

      <A11yCard>
        <A11yText bold>Biaya lain sebulan: {formatRp(result.totalMonthly)}</A11yText>
        <A11yText>
          Omzet sebulan: {formatRp(result.revenueMonthly)}
          {result.provisional ? ' (perkiraan dari catatan yang ada)' : ''}
        </A11yText>
        {result.revenueMonthly > 0 ? (
          <A11yText style={{ marginTop: 6 }}>
            Dari setiap Rp10.000 penjualan, {formatRp(per10k)} habis untuk biaya lain.
          </A11yText>
        ) : null}
      </A11yCard>

      {result.breakEvenRevenueMonthly ? (
        <A11yCard style={{ backgroundColor: palette.bgElevated }}>
          <A11yText variant="subheading" isHeader>
            Titik impas
          </A11yText>
          <A11yText>
            Supaya semua biaya tertutup, omzet perlu {formatRp(result.breakEvenRevenueMonthly)} sebulan
            {result.breakEvenUnitsPerDay ? `, atau sekitar ${result.breakEvenUnitsPerDay} porsi sehari` : ''}
            {result.sources.some((s) => s.key === 'upah-pemilik') ? ', sudah termasuk upah pemilik' : ''}.
          </A11yText>
          <A11yText style={{ marginTop: 4 }}>
            {result.revenueMonthly >= result.breakEvenRevenueMonthly
              ? `Omzet Anda ${formatRp(result.revenueMonthly)}, sudah di atas titik impas.`
              : `Omzet Anda ${formatRp(result.revenueMonthly)}, masih di bawah titik impas. Kurang ${formatRp(result.breakEvenRevenueMonthly - result.revenueMonthly)} sebulan.`}
          </A11yText>
        </A11yCard>
      ) : null}

      <A11yChoice<AllocationMethod>
        label="Cara membagi biaya lain ke tiap produk"
        value={result.method}
        onChange={onMethod}
        options={[
          { value: 'otomatis', label: 'Otomatis (disarankan)', description: 'Produk sesuai harga jual. Jasa yang lamanya diisi sesuai lama pengerjaan.' },
          { value: 'harga', label: 'Sesuai harga jual', description: 'Produk mahal menanggung lebih banyak, persentasenya sama.' },
          { value: 'rata', label: 'Rata per porsi', description: 'Semua produk menanggung rupiah yang sama. Cocok bila harga produk mirip.' },
        ]}
      />

      <A11yText variant="subheading" isHeader style={{ marginTop: 6, marginBottom: 6 }}>
        Modal penuh tiap produk
      </A11yText>
      {losing.length ? (
        <A11yText color={palette.dangerText} style={{ marginBottom: 8 }}>
          {losing.length} produk dijual di bawah modal penuhnya.
        </A11yText>
      ) : null}
      {result.items.map((i) => (
        <ItemRow key={i.itemId} item={i} />
      ))}

      <A11yText variant="caption" color={palette.textSecondary} style={{ marginTop: 10, marginBottom: 12 }}>
        Angka ini untuk menentukan harga. Laporan untung rugi tetap mencatat sewa, listrik, dan gaji sebagai beban,
        jadi tidak ada biaya yang terhitung dua kali.
      </A11yText>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <A11yButton variant="outline" label="Ubah Jawaban" onPress={onEdit} style={{ flex: 1 }} />
        <A11yButton label="Selesai" onPress={onDone} style={{ flex: 1 }} />
      </View>
    </>
  );
}

function ItemRow({ item }: { item: ItemCost }) {
  const { palette } = useAccessibleTheme();
  const rugi = item.netProfit !== null && item.netProfit < 0;
  const basisText = item.basis === 'durasi' ? 'sesuai lama pengerjaan' : item.basis === 'rata' ? 'rata per porsi' : 'sesuai harga jual';
  const spoken =
    item.fullCost === null
      ? `${item.name}, harga ${formatRpLisan(item.price)}. Modal bahan belum diisi, jadi modal penuh belum bisa dihitung. Biaya lain ${formatRpLisan(item.overheadPerUnit)}.`
      : `${item.name}, harga ${formatRpLisan(item.price)}. Modal penuh ${formatRpLisan(item.fullCost)}. ${
          rugi ? `Rugi ${formatRpLisan(-(item.netProfit as number))}` : `Untung bersih ${formatRpLisan(item.netProfit as number)}`
        } per ${item.unitLabel}.${item.suggestedPrice ? ` Saran harga ${formatRpLisan(item.suggestedPrice)}.` : ''}`;
  return (
    <View
      accessible
      accessibilityLabel={spoken}
      style={{
        borderWidth: rugi ? 2 : 1,
        borderColor: rugi ? palette.dangerBorder : palette.border,
        borderRadius: 4,
        padding: 12,
        marginBottom: 8,
        backgroundColor: palette.bgSurface,
      }}
    >
      <A11yText bold>
        {item.name} ({formatRp(item.price)})
      </A11yText>
      <A11yText variant="caption">Modal bahan: {item.materialCost === null ? 'belum diisi' : formatRp(item.materialCost)}</A11yText>
      <A11yText variant="caption">
        Biaya lain: {formatRp(item.overheadPerUnit)} ({basisText})
      </A11yText>
      {item.shareAmount > 0 ? <A11yText variant="caption">Bagi hasil petugas: {formatRp(item.shareAmount)}</A11yText> : null}
      {item.fullCost !== null ? (
        <A11yText bold color={rugi ? palette.dangerText : palette.successText}>
          Modal penuh {formatRp(item.fullCost)}, {rugi ? `rugi ${formatRp(-(item.netProfit as number))}` : `untung bersih ${formatRp(item.netProfit as number)}`}
        </A11yText>
      ) : null}
      {item.suggestedPrice && (rugi || (item.netProfit ?? 0) < item.price * 0.1) ? (
        <A11yText variant="caption" color={palette.textSecondary}>
          Saran harga supaya untung bersih sekitar 20 persen: {formatRp(item.suggestedPrice)}
        </A11yText>
      ) : null}
    </View>
  );
}
