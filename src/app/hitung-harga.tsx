import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { ScrollView } from 'react-native';

import { A11yButton, A11yCard, A11yChoice, A11yField, A11yText, useAccessibleTheme } from '../components/A11yPrimitives';
import { TabScreen } from '../components/TabScreen';
import { useKmhStore } from '../context/KmhStoreContext';
import { notify } from '../services/a11yFeedback';
import { formatRp, parseDecimalInput } from '../utils/formatters';
import { computeOverhead } from '../utils/overhead';
import { computePriceGuide } from '../utils/priceGuide';

const STEPS = 6;

/**
 * Hitung Harga Jual: panduan langkah demi langkah untuk yang belum pernah menghitung harga.
 * Satu pertanyaan per langkah, bahasa sehari-hari, hasilnya bisa langsung disimpan sebagai produk.
 */
export default function HitungHargaScreen() {
  const router = useRouter();
  const { state, saveMenuItem } = useKmhStore();
  const { palette } = useAccessibleTheme();
  const overhead = useMemo(() => computeOverhead(state), [state]);

  const [step, setStep] = useState(1);
  const [kind, setKind] = useState<'masak' | 'jual_ulang' | 'jasa'>('masak');
  const [name, setName] = useState('');
  const [minutes, setMinutes] = useState('');
  const [payMode, setPayMode] = useState<'per_jam' | 'bagi_hasil'>('per_jam');
  const [hourlyPay, setHourlyPay] = useState('');
  const [sharePct, setSharePct] = useState('');
  const [unit, setUnit] = useState('potong');
  const [batchCost, setBatchCost] = useState('');
  const [batchYield, setBatchYield] = useState('');
  const [packaging, setPackaging] = useState('');
  const [monthlyCosts, setMonthlyCosts] = useState('');
  const [monthlyUnits, setMonthlyUnits] = useState('');
  const [profitMode, setProfitMode] = useState<'rupiah' | 'persen'>('rupiah');
  const [profitValue, setProfitValue] = useState('');
  const [market, setMarket] = useState('');
  const [chosen, setChosen] = useState<'suggested' | 'thin' | 'safe'>('suggested');

  const unitWord = unit.trim() || 'satuan';
  const isJasa = kind === 'jasa';
  const laborPerUnit = isJasa && payMode === 'per_jam' ? (parseDecimalInput(hourlyPay) * parseDecimalInput(minutes)) / 60 : 0;
  const result = computePriceGuide(
    {
      kind,
      laborPerUnit,
      sharePercent: isJasa && payMode === 'bagi_hasil' ? parseDecimalInput(sharePct) : 0,
      batchCost: parseDecimalInput(batchCost),
      batchYield: isJasa ? 1 : parseDecimalInput(batchYield),
      packagingPerUnit: parseDecimalInput(packaging),
      monthlyCosts: parseDecimalInput(monthlyCosts),
      monthlyUnits: parseDecimalInput(monthlyUnits),
      profitMode,
      profitValue: parseDecimalInput(profitValue),
      marketPrice: parseDecimalInput(market),
    },
    unitWord
  );

  const next = (check?: () => string | null) => {
    const err = check?.();
    if (err) {
      notify(err, 'error');
      return;
    }
    setStep((s) => Math.min(STEPS, s + 1));
  };
  const back = () => setStep((s) => Math.max(1, s - 1));

  const fillMonthlyFromRecords = () => {
    if (overhead.totalMonthly <= 0) {
      notify('Belum ada biaya bulanan tercatat. Isi perkiraan sendiri.', 'warning');
      return;
    }
    setMonthlyCosts(String(Math.round(overhead.totalMonthly)));
    notify(`Diisi dari catatan: ${formatRp(Math.round(overhead.totalMonthly))} sebulan`, 'success');
  };

  const save = () => {
    if (!result) return;
    const price = result[chosen];
    if (!name.trim()) {
      notify('Isi dulu nama yang dijual di langkah pertama', 'error');
      setStep(1);
      return;
    }
    saveMenuItem({
      name,
      unitId: state.units[0]?.id || '',
      kind: kind === 'jasa' ? 'jasa_layanan' : kind === 'jual_ulang' ? 'barang_jadi' : 'racikan_resep',
      sellingPrice: price,
      unitLabel: unitWord,
      finishedStock: 0,
      operatorSharePercent: isJasa && payMode === 'bagi_hasil' ? parseDecimalInput(sharePct) : 0,
      durationMinutes: isJasa ? parseDecimalInput(minutes) || undefined : undefined,
      manualHpp: Math.round(result.materialPerUnit),
      ingredients: [],
    });
    notify(`${name.trim()} disimpan ke Produk dengan harga ${formatRp(price)}`, 'success', 'saved');
    router.back();
  };

  const nav = (canNext: boolean, check?: () => string | null) => (
    <>
      {canNext ? <A11yButton label="Lanjut" onPress={() => next(check)} style={{ marginBottom: 8 }} /> : null}
      {step > 1 ? <A11yButton variant="outline" label="Kembali" onPress={back} /> : null}
    </>
  );

  return (
    <TabScreen>
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 64 }} keyboardShouldPersistTaps="handled">
        <A11yText variant="caption" color={palette.textSecondary} style={{ marginBottom: 8 }}>
          Langkah {step} dari {STEPS}
        </A11yText>

        {step === 1 ? (
          <>
            <A11yText variant="section" isHeader style={{ marginBottom: 8 }}>
              Apa yang mau dijual?
            </A11yText>
            <A11yText style={{ marginBottom: 12 }}>
              Panduan ini menghitung modal dan harga jual dengan beberapa pertanyaan sederhana. Tidak perlu paham
              pembukuan. Angka boleh perkiraan dulu.
            </A11yText>
            <A11yChoice<'masak' | 'jual_ulang' | 'jasa'>
              label="Apa yang Anda jual?"
              value={kind}
              onChange={(v) => {
                setKind(v);
                setUnit(v === 'jasa' ? 'sesi' : v === 'jual_ulang' ? 'pcs' : 'potong');
              }}
              options={[
                { value: 'masak', label: 'Makanan atau minuman yang dibuat sendiri', description: 'Misal gorengan, kopi, kue.' },
                { value: 'jual_ulang', label: 'Barang yang dibeli jadi lalu dijual lagi', description: 'Misal beli satu pak isi 10, dijual satuan.' },
                { value: 'jasa', label: 'Jasa', description: 'Misal pijat, potong rambut, servis, cuci.' },
              ]}
            />
            <A11yField
              label="Nama barang atau jasa"
              placeholder={isJasa ? 'Misal: Pijat 60 menit' : kind === 'jual_ulang' ? 'Misal: Air mineral botol' : 'Misal: Tahu isi'}
              value={name}
              onChangeText={setName}
            />
            <A11yField label="Dijual per apa?" placeholder="Misal: potong, porsi, gelas, bungkus, sesi" value={unit} onChangeText={setUnit} />
            {nav(true, () => (name.trim() ? null : 'Isi nama barang atau jasa dulu'))}
          </>
        ) : null}

        {step === 2 && !isJasa ? (
          <>
            <A11yText variant="section" isHeader style={{ marginBottom: 8 }}>
              {kind === 'jual_ulang' ? 'Harga beli' : 'Belanja bahan'}
            </A11yText>
            <A11yText style={{ marginBottom: 12 }}>
              {kind === 'jual_ulang'
                ? `Berapa harga beli satu pak, dus, atau ikat, dan isinya berapa ${unitWord}?`
                : `Pikirkan sekali masak atau sekali buat. Berapa uang belanja bahannya, dan jadi berapa ${unitWord}?`}
            </A11yText>
            <A11yField
              label={kind === 'jual_ulang' ? 'Harga beli satu pak (rupiah)' : 'Belanja bahan sekali buat (rupiah)'}
              placeholder={kind === 'jual_ulang' ? 'Misal: 45000' : 'Misal: 60000'}
              keyboardType="number-pad"
              value={batchCost}
              onChangeText={setBatchCost}
            />
            <A11yField
              label={kind === 'jual_ulang' ? `Isinya berapa ${unitWord}?` : `Jadi berapa ${unitWord}?`}
              placeholder={kind === 'jual_ulang' ? 'Misal: 24' : 'Misal: 50'}
              keyboardType="number-pad"
              value={batchYield}
              onChangeText={setBatchYield}
            />
            <A11yField
              label={`Kemasan per ${unitWord} (rupiah)`}
              helperText="Plastik, kertas, cup, sedotan. Isi 0 bila tidak ada."
              keyboardType="number-pad"
              value={packaging}
              onChangeText={setPackaging}
            />
            {nav(true, () =>
              parseDecimalInput(batchCost) > 0 && parseDecimalInput(batchYield) > 0
                ? null
                : kind === 'jual_ulang'
                  ? `Isi harga beli dan isinya berapa ${unitWord}`
                  : `Isi belanja bahan dan jadi berapa ${unitWord}`
            )}
          </>
        ) : null}

        {step === 2 && isJasa ? (
          <>
            <A11yText variant="section" isHeader style={{ marginBottom: 8 }}>
              Waktu, bahan, dan tenaga
            </A11yText>
            <A11yText style={{ marginBottom: 12 }}>
              Modal jasa terutama tenaga dan waktu. Hitung untuk satu {unitWord}.
            </A11yText>
            <A11yField label={`Lama mengerjakan satu ${unitWord} (menit)`} placeholder="Misal: 60" keyboardType="number-pad" value={minutes} onChangeText={setMinutes} />
            <A11yField
              label={`Bahan habis pakai per ${unitWord} (rupiah)`}
              helperText="Misal minyak pijat, sabun, sarung tangan. Isi 0 bila tidak ada."
              keyboardType="number-pad"
              value={batchCost}
              onChangeText={setBatchCost}
            />
            <A11yChoice<'per_jam' | 'bagi_hasil'>
              label="Petugas dibayar dengan cara apa?"
              value={payMode}
              onChange={setPayMode}
              options={[
                { value: 'per_jam', label: 'Upah per jam, atau saya kerjakan sendiri', description: 'Isi upah per jam yang pantas, termasuk bila Anda sendiri yang mengerjakan.' },
                { value: 'bagi_hasil', label: 'Bagi hasil, persen dari harga', description: 'Misal terapis mendapat 60 persen dari harga pijat.' },
              ]}
            />
            {payMode === 'per_jam' ? (
              <A11yField
                label="Upah per jam (rupiah)"
                helperText="Bisa dilihat di Hitung Gaji Karyawan. Gaji harian dibagi jam kerja sehari."
                keyboardType="number-pad"
                value={hourlyPay}
                onChangeText={setHourlyPay}
              />
            ) : (
              <A11yField label="Bagi hasil petugas (persen)" keyboardType="number-pad" value={sharePct} onChangeText={setSharePct} />
            )}
            {nav(true, () => {
              if (parseDecimalInput(minutes) <= 0) return `Isi lama mengerjakan satu ${unitWord}`;
              if (payMode === 'per_jam' && parseDecimalInput(hourlyPay) <= 0) return 'Isi upah per jam';
              if (payMode === 'bagi_hasil' && parseDecimalInput(sharePct) <= 0) return 'Isi persen bagi hasil';
              return null;
            })}
          </>
        ) : null}

        {step === 3 ? (
          <>
            <A11yText variant="section" isHeader style={{ marginBottom: 8 }}>
              Biaya lain sebulan
            </A11yText>
            <A11yText style={{ marginBottom: 12 }}>
              Biaya yang tidak menempel ke satu {unitWord} tetapi tetap harus dibayar dari penjualan: sewa tempat, listrik,
              gas, gaji karyawan, dan gaji Anda sendiri. Banyak usaha baru lupa menghitungnya.
            </A11yText>
            {overhead.totalMonthly > 0 ? (
              <A11yButton variant="secondary" label="Isi dari Catatan Usaha" onPress={fillMonthlyFromRecords} style={{ marginBottom: 12 }} />
            ) : null}
            <A11yField label="Biaya lain sebulan (rupiah)" placeholder="Misal: 1500000" keyboardType="number-pad" value={monthlyCosts} onChangeText={setMonthlyCosts} />
            <A11yField label={`Perkiraan laku berapa ${unitWord} sebulan?`} placeholder="Misal: 1500" keyboardType="number-pad" value={monthlyUnits} onChangeText={setMonthlyUnits} />
            {nav(true, () =>
              parseDecimalInput(monthlyCosts) > 0 && parseDecimalInput(monthlyUnits) <= 0
                ? `Isi perkiraan laku berapa ${unitWord} sebulan, supaya biaya lain bisa dibagi`
                : null
            )}
          </>
        ) : null}

        {step === 4 ? (
          <>
            <A11yText variant="section" isHeader style={{ marginBottom: 8 }}>
              Ingin untung berapa?
            </A11yText>
            <A11yChoice<'rupiah' | 'persen'>
              label="Cara menulis untung"
              value={profitMode}
              onChange={setProfitMode}
              options={[
                { value: 'rupiah', label: `Rupiah per ${unitWord}`, description: `Misal: untung Rp1.000 setiap ${unitWord}.` },
                {
                  value: 'persen',
                  label: 'Persen dari harga jual',
                  description: 'Misal 30 persen: dari setiap Rp10.000 yang dibayar pembeli, Rp3.000 untung.',
                },
              ]}
            />
            <A11yField
              label={profitMode === 'rupiah' ? `Untung per ${unitWord} (rupiah)` : 'Untung (persen dari harga jual)'}
              keyboardType="number-pad"
              value={profitValue}
              onChangeText={setProfitValue}
            />
            {nav(true, () => (parseDecimalInput(profitValue) > 0 ? null : 'Isi untung yang diinginkan'))}
          </>
        ) : null}

        {step === 5 ? (
          <>
            <A11yText variant="section" isHeader style={{ marginBottom: 8 }}>
              Harga di tempat lain
            </A11yText>
            <A11yText style={{ marginBottom: 12 }}>
              Berapa harga {name || 'barang serupa'} di penjual lain dekat Anda? Kosongkan bila belum tahu.
            </A11yText>
            <A11yField label="Harga di tempat lain (rupiah)" keyboardType="number-pad" value={market} onChangeText={setMarket} />
            {nav(true)}
          </>
        ) : null}

        {step === 6 ? (
          <>
            <A11yText variant="section" isHeader style={{ marginBottom: 8 }}>
              Harga untuk {name || unitWord}
            </A11yText>
            {result ? (
              <>
                <A11yCard style={{ borderColor: palette.primary, borderWidth: 2 }}>
                  {result.lines.map((t) => (
                    <A11yText key={t} style={{ marginBottom: 4 }}>
                      {t}
                    </A11yText>
                  ))}
                </A11yCard>
                {result.warnings.map((w) => (
                  <A11yCard key={w} style={{ backgroundColor: palette.bgElevated }}>
                    <A11yText>{w}</A11yText>
                  </A11yCard>
                ))}
                <A11yChoice<'suggested' | 'thin' | 'safe'>
                  label="Harga yang dipakai"
                  value={chosen}
                  onChange={setChosen}
                  options={[
                    { value: 'suggested', label: `Harga saran ${formatRp(result.suggested)}` },
                    { value: 'thin', label: `Harga tipis ${formatRp(result.thin)}` },
                    { value: 'safe', label: `Harga aman ${formatRp(result.safe)}` },
                  ]}
                />
                <A11yButton label="Simpan ke Produk" onPress={save} style={{ marginBottom: 8 }} />
                <A11yText variant="caption" color={palette.textSecondary} style={{ marginBottom: 12 }}>
                  Modal bahan disimpan sebagai perkiraan. Bila nanti mengisi resep di halaman Produk, modal ikut berubah
                  otomatis saat harga bahan naik atau turun.
                </A11yText>
              </>
            ) : (
              <A11yText>Data belum lengkap. Kembali ke langkah belanja bahan.</A11yText>
            )}
            {nav(false)}
          </>
        ) : null}
      </ScrollView>
    </TabScreen>
  );
}
