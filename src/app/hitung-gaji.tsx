import { useMemo, useState } from 'react';
import { ScrollView } from 'react-native';

import { A11yButton, A11yCard, A11yChoice, A11yField, A11yText, useAccessibleTheme } from '../components/A11yPrimitives';
import { TabScreen } from '../components/TabScreen';
import { useKmhStore } from '../context/KmhStoreContext';
import { BPS_DATA_PERIOD, PROVINCE_WAGE_DATA } from '../data/bpsWageData';
import { notify } from '../services/a11yFeedback';
import { formatRpLisan, parseDecimalInput } from '../utils/formatters';
import { computeSakReportFor } from '../utils/report';
import { computeOverhead, WINDOW_DAYS } from '../utils/overhead';
import { computeWageGuide, findProvince } from '../utils/wageGuide';

/**
 * Hitung Gaji Karyawan: saran gaji untuk usaha kecil, dengan batas bawah dari angka BPS provinsi.
 */
export default function HitungGajiScreen() {
  const { state, walletBalances, updateBusinessLocation, updateOverheadSettings } = useKmhStore();
  const saved = state.businessLocation;
  const { palette } = useAccessibleTheme();
  const [provSearch, setProvSearch] = useState('');
  const [provinceId, setProvinceId] = useState(saved?.provinceId || '');
  const [area, setArea] = useState<'kota' | 'desa'>(saved?.area || 'kota');
  const [pickingProvince, setPickingProvince] = useState(!saved);
  const salaryRecorded = useMemo(() => computeOverhead(state).salaryRecorded, [state]);

  const chooseProvince = (id: string) => {
    setProvinceId(id);
    setPickingProvince(false);
    updateBusinessLocation({ provinceId: id, area });
    notify(`${findProvince(id)?.name || 'Provinsi'} dipilih dan disimpan untuk lain kali`, 'success');
  };
  const chooseArea = (a: 'kota' | 'desa') => {
    setArea(a);
    if (provinceId) updateBusinessLocation({ provinceId, area: a });
  };
  const applyOption = (title: string, monthlyWithThr: number) => {
    if (salaryRecorded) {
      notify(
        'Gaji karyawan sudah tercatat di Buku Kas, jadi modal penuh sudah menghitungnya dari catatan. Catat gaji berikutnya sesuai kesepakatan baru.',
        'warning'
      );
      return;
    }
    updateOverheadSettings({ extraMonthly: { gaji: monthlyWithThr } });
    notify(`${title} dipakai. Biaya Lain sekarang menghitung gaji ${formatRpLisan(monthlyWithThr)} sebulan, termasuk cadangan THR.`, 'success', 'saved');
  };
  const [days, setDays] = useState('26');
  const [hours, setHours] = useState('8');
  const [revenue, setRevenue] = useState('');
  const [goods, setGoods] = useState('');
  const [other, setOther] = useState('');
  const [units, setUnits] = useState('');

  const provinces = PROVINCE_WAGE_DATA.filter((p) => p.name.toLowerCase().includes(provSearch.trim().toLowerCase()));
  const result = useMemo(
    () =>
      provinceId
        ? computeWageGuide({
            provinceId,
            area,
            daysPerMonth: parseDecimalInput(days) || 26,
            hoursPerDay: parseDecimalInput(hours) || 8,
            dailyRevenue: parseDecimalInput(revenue),
            dailyGoodsCost: parseDecimalInput(goods),
            dailyOtherCosts: parseDecimalInput(other),
            dailyUnits: parseDecimalInput(units),
          })
        : null,
    [provinceId, area, days, hours, revenue, goods, other, units]
  );

  const fillFromRecords = () => {
    const from = new Date(Date.now() - WINDOW_DAYS * 86400000).toISOString();
    const r = computeSakReportFor(state, walletBalances, 'all', { from });
    if (r.netRevenue <= 0) {
      notify('Belum ada penjualan dalam 30 hari terakhir. Isi perkiraan sendiri.', 'warning');
      return;
    }
    const workDays = parseDecimalInput(days) || 26;
    setRevenue(String(Math.round(r.netRevenue / workDays)));
    setGoods(String(Math.round(r.totalCogsHpp / workDays)));
    setOther(String(Math.round(r.operatingExpenses / workDays)));
    notify(`Diisi dari catatan 30 hari: penjualan sekitar ${formatRpLisan(Math.round(r.netRevenue / workDays))} per hari kerja`, 'success');
  };

  return (
    <TabScreen>
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 64 }} keyboardShouldPersistTaps="handled">
        <A11yText variant="section" isHeader style={{ marginBottom: 8 }}>
          Berapa gaji karyawan yang pantas?
        </A11yText>
        <A11yText style={{ marginBottom: 12 }}>
          Usaha mikro dan kecil tidak wajib membayar UMR. Gaji disepakati bersama, tetapi ada batas bawah menurut aturan
          pemerintah. PeKa menghitung batas itu dari angka BPS provinsi Anda, lalu memberi tiga pilihan cara membayar
          yang sanggup ditanggung usaha.
        </A11yText>

        {pickingProvince ? (
          <>
            <A11yField label="Cari provinsi" placeholder="Misal: Jawa Timur" value={provSearch} onChangeText={setProvSearch} />
            <A11yChoice<string>
              label="Provinsi tempat usaha"
              value={provinceId}
              onChange={chooseProvince}
              options={provinces.map((p) => ({ value: p.id, label: p.name }))}
            />
          </>
        ) : (
          <A11yButton
            variant="secondary"
            label={`Provinsi: ${findProvince(provinceId)?.name || '-'}. Ganti`}
            accessibilityHint="Membuka daftar provinsi"
            onPress={() => setPickingProvince(true)}
            style={{ marginBottom: 12 }}
          />
        )}
        <A11yChoice<'kota' | 'desa'>
          label="Daerah"
          value={area}
          onChange={chooseArea}
          horizontal
          options={[
            { value: 'kota', label: 'Kota' },
            { value: 'desa', label: 'Desa' },
          ]}
        />
        <A11yField label="Hari kerja sebulan" keyboardType="number-pad" value={days} onChangeText={setDays} />
        <A11yField label="Jam kerja sehari" keyboardType="decimal-pad" value={hours} onChangeText={setHours} />

        <A11yText variant="subheading" isHeader style={{ marginTop: 8, marginBottom: 8 }}>
          Kemampuan usaha per hari
        </A11yText>
        <A11yButton variant="secondary" label="Isi dari Catatan 30 Hari" onPress={fillFromRecords} style={{ marginBottom: 12 }} />
        <A11yField label="Penjualan per hari biasa" helperText="Boleh perkiraan bila usaha baru." keyboardType="number-pad" value={revenue} onChangeText={setRevenue} />
        <A11yField label="Modal bahan dan barang per hari" keyboardType="number-pad" value={goods} onChangeText={setGoods} />
        <A11yField label="Biaya lain per hari, tanpa gaji" helperText="Sewa, listrik, gas, dibagi per hari." keyboardType="number-pad" value={other} onChangeText={setOther} />
        <A11yField label="Barang terjual per hari (boleh kosong)" helperText="Untuk menghitung bonus per barang." keyboardType="number-pad" value={units} onChangeText={setUnits} />

        {result ? (
          <>
            <A11yCard style={{ borderColor: palette.primary, borderWidth: 2 }}>
              <A11yText variant="subheading" isHeader style={{ marginBottom: 6 }}>
                Hasil hitungan
              </A11yText>
              {result.lines.map((t) => (
                <A11yText key={t} style={{ marginBottom: 4 }}>
                  {t}
                </A11yText>
              ))}
            </A11yCard>
            {result.options.map((o) => (
              <A11yCard key={o.id}>
                <A11yText variant="subheading" isHeader>
                  {o.title}
                </A11yText>
                <A11yText bold>{o.summary}</A11yText>
                <A11yText style={{ marginBottom: 8 }}>{o.detail}</A11yText>
                <A11yButton
                  compact
                  variant="outline"
                  label={`Pakai ${o.title.toLowerCase()}`}
                  accessibilityHint={`Biaya Lain menghitung gaji ${formatRpLisan(o.monthlyWithThr)} sebulan, termasuk cadangan THR`}
                  onPress={() => applyOption(o.title, o.monthlyWithThr)}
                />
              </A11yCard>
            ))}
            {result.warnings.map((w) => (
              <A11yCard key={w} style={{ backgroundColor: palette.bgElevated }}>
                <A11yText>{w}</A11yText>
              </A11yCard>
            ))}
            <A11yText variant="caption" color={palette.textSecondary}>
              Sumber angka: BPS, {BPS_DATA_PERIOD}. Aturan: PP 36 Tahun 2021 Pasal 36. Ini saran hitungan, bukan nasihat
              hukum. Kesepakatan gaji sebaiknya ditulis dan ditandatangani kedua pihak.
            </A11yText>
          </>
        ) : (
          <A11yText variant="caption" color={palette.textSecondary}>
            Pilih provinsi untuk melihat hasilnya.
          </A11yText>
        )}
      </ScrollView>
    </TabScreen>
  );
}
