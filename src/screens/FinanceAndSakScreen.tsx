import React, { useMemo, useState } from 'react';
import { Modal, ScrollView, StyleSheet, View } from 'react-native';
import * as Print from 'expo-print';
import { ReportPeriod, useKmhStore } from '../context/KmhStoreContext';
import {
  A11ySheetBackdrop,
  A11yButton,
  A11yCard,
  A11yField,
  A11yText,
  useAccessibleTheme,
} from '../components/A11yPrimitives';
import { CashCategory, CashFlowActivity } from '../types/models';
import {
  formatRp,
  formatRpLisan,
  formatWaktuSingkat,
  labelKategoriKas,
} from '../utils/formatters';
import { announceShort } from '../services/a11yFeedback';

const EXPENSE_CATEGORIES: { id: CashCategory; act: CashFlowActivity; label: string }[] = [
  { id: 'sewa_dan_bazar', act: 'operasi', label: 'Sewa Tempat & Operasional' },
  { id: 'transport_logistik', act: 'operasi', label: 'Transportasi & Logistik Stan' },
  { id: 'bagi_hasil_anggota', act: 'operasi', label: 'Pencairan Bagi Hasil Petugas' },
  { id: 'listrik_internet_air', act: 'operasi', label: 'Listrik, Air & Internet' },
  { id: 'kemasan_umum', act: 'operasi', label: 'Kemasan & Perlengkapan Umum' },
  { id: 'pembelian_alat_aset', act: 'investasi', label: 'Beli Alat Usaha (Investasi Aset)' },
  { id: 'lainnya', act: 'operasi', label: 'Pengeluaran Lainnya' },
];

const INCOME_CATEGORIES: { id: CashCategory; act: CashFlowActivity; label: string }[] = [
  { id: 'modal_dan_hibah', act: 'pendanaan', label: 'Setoran Modal / Hibah Sponsor UMKM' },
  { id: 'lainnya', act: 'operasi', label: 'Pemasukan Non-Kasir Lainnya' },
];

type PeriodKey = 'hari_ini' | 'tujuh_hari' | 'bulan_ini' | 'bulan_lalu' | 'tahun_ini' | 'semua';

const PERIOD_OPTIONS: { id: PeriodKey; label: string }[] = [
  { id: 'hari_ini', label: 'Hari Ini' },
  { id: 'tujuh_hari', label: '7 Hari' },
  { id: 'bulan_ini', label: 'Bulan Ini' },
  { id: 'bulan_lalu', label: 'Bulan Lalu' },
  { id: 'tahun_ini', label: 'Tahun Ini' },
  { id: 'semua', label: 'Semua' },
];

/** Laba Rugi & Arus Kas harus per periode; Neraca tetap posisi hari ini. */
function resolvePeriod(key: PeriodKey): ReportPeriod | undefined {
  const now = new Date();
  const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  switch (key) {
    case 'hari_ini':
      return { from: startOfDay.toISOString() };
    case 'tujuh_hari':
      return { from: new Date(startOfDay.getTime() - 6 * 86400000).toISOString() };
    case 'bulan_ini':
      return { from: new Date(now.getFullYear(), now.getMonth(), 1).toISOString() };
    case 'bulan_lalu':
      return {
        from: new Date(now.getFullYear(), now.getMonth() - 1, 1).toISOString(),
        to: new Date(now.getFullYear(), now.getMonth(), 1).toISOString(),
      };
    case 'tahun_ini':
      return { from: new Date(now.getFullYear(), 0, 1).toISOString() };
    default:
      return undefined;
  }
}

export const FinanceAndSakScreen: React.FC = () => {
  const {
    state,
    walletBalances,
    computeSakReport,
    addManualCashEntry,
    transferBetweenWallets,
    settleCustomerReceivable,
    settleSupplierPayable,
  } = useKmhStore();
  const { palette } = useAccessibleTheme();

  const [subTab, setSubTab] = useState<
    'laba_rugi' | 'arus_kas' | 'buku_kas' | 'utang_piutang'
  >('laba_rugi');
  const [unitFilter, setUnitFilter] = useState<string>('all');
  const [periodKey, setPeriodKey] = useState<PeriodKey>('bulan_ini');
  const period = useMemo(() => resolvePeriod(periodKey), [periodKey]);
  const periodLabel = PERIOD_OPTIONS.find((p) => p.id === periodKey)?.label || '';

  // Modal Catat Uang Masuk / Keluar
  const [cashModalDir, setCashModalDir] = useState<'in' | 'out' | null>(null);
  const [cashCategory, setCashCategory] = useState<CashCategory>('sewa_dan_bazar');
  const [cashActivity, setCashActivity] = useState<CashFlowActivity>('operasi');
  const [cashUnitId, setCashUnitId] = useState<string>('all');
  const [cashWalletId, setCashWalletId] = useState<string>('wal-tunai');
  const [cashAmountInput, setCashAmountInput] = useState<string>('');
  const [cashDescInput, setCashDescInput] = useState<string>('');
  // Masa manfaat alat (bulan) untuk penyusutan; 0 = tidak disusutkan
  const [assetLifeMonths, setAssetLifeMonths] = useState<number>(48);

  // Modal Transfer Antar Dompet
  const [transferOpen, setTransferOpen] = useState(false);
  const [fromWallet, setFromWallet] = useState('wal-bank');
  const [toWallet, setToWallet] = useState('wal-tunai');
  const [transferAmountInput, setTransferAmountInput] = useState('100000');
  const [transferNoteInput, setTransferNoteInput] = useState('');

  const report = useMemo(
    () => computeSakReport(unitFilter, period),
    [computeSakReport, unitFilter, period]
  );

  const unpaidPoSales = useMemo(
    () => state.sales.filter((s) => !s.voidedAt && s.remainingDebt > 0),
    [state.sales]
  );

  const unpaidPayables = useMemo(
    () => state.payables.filter((p) => p.status === 'belum_lunas'),
    [state.payables]
  );

  const operatorSharesEarned = useMemo(() => {
    const map = new Map<string, number>();
    state.sales.forEach((s) => {
      if (s.voidedAt) return;
      s.lines.forEach((ln) => {
        if (ln.operatorName && ln.operatorShareAmount > 0) {
          map.set(ln.operatorName, (map.get(ln.operatorName) || 0) + ln.operatorShareAmount);
        }
      });
    });
    return Array.from(map.entries());
  }, [state.sales]);

  const openCashEntryModal = (dir: 'in' | 'out') => {
    setCashModalDir(dir);
    if (dir === 'out') {
      setCashCategory('sewa_dan_bazar');
      setCashActivity('operasi');
    } else {
      setCashCategory('modal_dan_hibah');
      setCashActivity('pendanaan');
    }
    setCashAmountInput('');
    setCashDescInput('');
  };

  const handleSaveCashEntry = () => {
    if (!cashModalDir) return;
    const amt = parseInt(cashAmountInput.replace(/\D/g, '') || '0', 10);
    if (amt <= 0) {
      announceShort('Nominal rupiah wajib lebih dari nol');
      return;
    }
    addManualCashEntry({
      direction: cashModalDir,
      activity: cashActivity,
      category: cashCategory,
      unitId: cashUnitId,
      walletId: cashWalletId,
      amount: amt,
      description: cashDescInput.trim() || labelKategoriKas(cashCategory),
      recordedBy: 'Bendahara',
      usefulLifeMonths: cashCategory === 'pembelian_alat_aset' ? assetLifeMonths : undefined,
    });
    setCashModalDir(null);
    announceShort(
      cashModalDir === 'in' ? 'Uang masuk berhasil dicatat' : 'Uang keluar berhasil dicatat'
    );
  };

  const handlePrintFinancialReport = async () => {
    const unitTitle =
      unitFilter === 'all'
        ? 'Gabungan Seluruh Unit'
        : state.units.find((u) => u.id === unitFilter)?.name || unitFilter;
    const html = `<!doctype html>
      <html lang="id">
        <head>
          <meta charset="utf-8" />
          <style>
            body { font-family: Arial, sans-serif; padding: 24px; color: #111; }
            h1 { font-size: 20px; margin-bottom: 4px; }
            h2 { font-size: 16px; margin-top: 20px; border-bottom: 2px solid #991B1B; padding-bottom: 4px; }
            table { width: 100%; border-collapse: collapse; margin-top: 8px; }
            td, th { border: 1px solid #ccc; padding: 8px; text-align: left; }
            .num { text-align: right; font-weight: bold; }
          </style>
        </head>
        <body>
          <h1>Laporan Keuangan UMKM (Standar SAK EMKM) — ${state.businessName}</h1>
          <p>Lingkup Unit: <strong>${unitTitle}</strong> | Periode: <strong>${periodLabel}</strong> | Dicetak: ${new Date().toLocaleString('id-ID')}</p>
          <h2>1. Laporan Laba Rugi</h2>
          <table>
            <tr><td>Pendapatan Usaha Bersih (Omzet)</td><td class="num">${formatRp(report.netRevenue)}</td></tr>
            <tr><td>Dikurangi: Total HPP &amp; Bahan Susut (Waste)</td><td class="num">(${formatRp(report.totalCogsHpp)})</td></tr>
            <tr><td><strong>Laba Kotor (Gross Profit)</strong></td><td class="num">${formatRp(report.grossProfit)}</td></tr>
            <tr><td>Dikurangi: Bagi Hasil Petugas / Mitra</td><td class="num">(${formatRp(report.operatorShareExpense)})</td></tr>
            <tr><td>Dikurangi: Beban Operasional</td><td class="num">(${formatRp(report.operatingExpenses)})</td></tr>
            <tr><td>Dikurangi: Beban Penyusutan Peralatan</td><td class="num">(${formatRp(report.depreciationExpense)})</td></tr>
            <tr><td><strong>LABA / RUGI BERSIH USAHA</strong></td><td class="num">${formatRp(report.netProfit)}</td></tr>
          </table>
          <h2>2. Laporan Posisi Keuangan (Neraca Sederhana)</h2>
          <table>
            <tr><td>Total Saldo Kas &amp; Bank</td><td class="num">${formatRp(report.totalCashAndBank)}</td></tr>
            <tr><td>Piutang Pelanggan (Pre-Order Belum Lunas)</td><td class="num">${formatRp(report.totalReceivablesPo)}</td></tr>
            <tr><td>Nilai Persediaan Bahan &amp; Barang Jadi</td><td class="num">${formatRp(report.totalInventoryValue)}</td></tr>
            <tr><td>Nilai Buku Peralatan Usaha (setelah penyusutan)</td><td class="num">${formatRp(report.equipmentAssetValue)}</td></tr>
            <tr><td><strong>TOTAL ASET</strong></td><td class="num">${formatRp(report.totalAssets)}</td></tr>
            <tr><td>Utang Supplier / Konsinyasi Anggota</td><td class="num">${formatRp(report.totalPayablesSupplier)}</td></tr>
            <tr><td>Utang Bagi Hasil Petugas</td><td class="num">${formatRp(report.totalOperatorSharePayable)}</td></tr>
            <tr><td><strong>EKUITAS / MODAL BERSIH</strong></td><td class="num">${formatRp(report.netEquity)}</td></tr>
          </table>
        </body>
      </html>`;
    await Print.printAsync({ html });
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.bgPage }}
      contentContainerStyle={{ padding: 14, paddingBottom: 48 }}
      keyboardShouldPersistTaps="handled"
    >
      <A11yText variant="title" isHeader style={{ marginBottom: 8 }}>
        Pencatatan Keuangan UMKM & Laporan SAK EMKM
      </A11yText>

      <View style={styles.wrapRow} accessibilityRole="tablist">
        {[
          { id: 'laba_rugi', label: 'Laba Rugi & Neraca' },
          { id: 'arus_kas', label: 'Arus Kas & Dompet' },
          { id: 'buku_kas', label: 'Uang Masuk/Keluar' },
          { id: 'utang_piutang', label: 'Piutang PO & Bagi Hasil' },
        ].map((t) => (
          <A11yButton
            key={t.id}
            compact
            variant="secondary"
            selected={subTab === t.id}
            label={t.label}
            onPress={() => setSubTab(t.id as typeof subTab)}
            style={{ marginRight: 8, marginBottom: 8 }}
          />
        ))}
      </View>

      {subTab === 'laba_rugi' || subTab === 'arus_kas' ? (
        <>
          <A11yText variant="body" bold style={{ marginBottom: 6 }}>
            Periode Laporan:
          </A11yText>
          <View style={styles.wrapRow}>
            {PERIOD_OPTIONS.map((p) => (
              <A11yButton
                key={p.id}
                compact
                variant="outline"
                selected={periodKey === p.id}
                label={p.label}
                accessibilityLabel={`Periode ${p.label}`}
                onPress={() => {
                  setPeriodKey(p.id);
                  announceShort(`Periode ${p.label}`);
                }}
                style={{ marginRight: 8, marginBottom: 8 }}
              />
            ))}
          </View>
        </>
      ) : null}

      {subTab === 'laba_rugi' ? (
        <>
          <A11yText variant="body" bold style={{ marginBottom: 6 }}>
            Filter Unit Usaha:
          </A11yText>
          <View style={styles.wrapRow}>
            {[
              { id: 'all', label: 'Semua Unit' },
              ...state.units.map((u) => ({ id: u.id, label: u.name })),
            ].map((u) => (
              <A11yButton
                key={u.id}
                compact
                variant="outline"
                selected={unitFilter === u.id}
                label={u.label}
                onPress={() => setUnitFilter(u.id)}
                style={{ marginRight: 8, marginBottom: 8 }}
              />
            ))}
          </View>

          {/* KARTU UTAMA LABA RUGI */}
          <A11yCard
            style={{
              backgroundColor:
                report.netProfit >= 0 ? palette.successBg : palette.dangerBg,
              borderColor:
                report.netProfit >= 0 ? palette.successBorder : palette.dangerBorder,
            }}
          >
            <A11yText
              variant="caption"
              bold
              color={report.netProfit >= 0 ? palette.successText : palette.dangerText}
            >
              RINGKASAN LABA BERSIH USAHA
            </A11yText>
            <A11yText
              variant="title"
              color={report.netProfit >= 0 ? palette.successText : palette.dangerText}
              accessibilityLabel={`Laba bersih usaha ${formatRpLisan(report.netProfit)}`}
            >
              {formatRp(report.netProfit)}
            </A11yText>
            {report.hasEstimatedOrUnsetHpp ? (
              <A11yText variant="caption" color={palette.warnText} style={{ marginTop: 4 }}>
                Catatan: Sebagian menu terjual masih memakai HPP Rp 0 (belum diisi). Isi komposisi bahan atau modal per item di tab Menu & Resep agar laba lebih akurat.
              </A11yText>
            ) : null}
          </A11yCard>

          <A11yCard>
            <A11yText variant="section" isHeader style={{ marginBottom: 8 }}>
              1. Rincian Laporan Laba Rugi (SAK EMKM)
            </A11yText>
            <LedgerRow label="Pendapatan Kotor" value={formatRp(report.grossRevenue)} />
            <LedgerRow label="Potongan Diskon" value={`- ${formatRp(report.totalDiscounts)}`} />
            <LedgerRow
              label="Pendapatan Usaha Bersih (Omzet)"
              value={formatRp(report.netRevenue)}
              bold
            />
            <LedgerRow
              label="HPP Produk/Layanan Terjual"
              value={`- ${formatRp(report.soldItemsHpp)}`}
            />
            <LedgerRow
              label={
                report.wasteMaterialCost >= 0
                  ? 'Selisih Stok Opname (Rusak / Susut)'
                  : 'Selisih Stok Opname (Kelebihan Stok)'
              }
              value={
                report.wasteMaterialCost >= 0
                  ? `- ${formatRp(report.wasteMaterialCost)}`
                  : `+ ${formatRp(-report.wasteMaterialCost)}`
              }
            />
            <LedgerRow
              label="Laba Kotor (Gross Profit)"
              value={formatRp(report.grossProfit)}
              bold
            />
            <LedgerRow
              label="Hak Bagi Hasil Petugas / Mitra"
              value={`- ${formatRp(report.operatorShareExpense)}`}
            />
            <LedgerRow
              label="Beban Operasional (Sewa, Transport, Listrik)"
              value={`- ${formatRp(report.operatingExpenses)}`}
            />
            <LedgerRow
              label="Beban Penyusutan Peralatan"
              value={`- ${formatRp(report.depreciationExpense)}`}
            />
            <LedgerRow
              label="Laba / Rugi Bersih Usaha"
              value={formatRp(report.netProfit)}
              bold
            />
            {report.sharedOperatingExpenses > 0 ? (
              <A11yText variant="caption" color={palette.textSecondary} style={{ marginTop: 6 }}>
                Belum termasuk biaya bersama semua unit {formatRp(report.sharedOperatingExpenses)}{' '}
                (lihat filter Semua Unit).
              </A11yText>
            ) : null}
          </A11yCard>

          <A11yCard>
            <A11yText variant="section" isHeader style={{ marginBottom: 4 }}>
              2. Laporan Posisi Keuangan (Neraca UMKM)
            </A11yText>
            <A11yText variant="caption" color={palette.textSecondary} style={{ marginBottom: 8 }}>
              Posisi per hari ini, gabungan semua unit (tidak terpengaruh filter periode & unit).
            </A11yText>
            <LedgerRow
              label="Saldo Kas Tunai, QRIS & Bank Usaha"
              value={formatRp(report.totalCashAndBank)}
            />
            <LedgerRow
              label="Piutang Pelanggan (PO Belum Lunas)"
              value={formatRp(report.totalReceivablesPo)}
            />
            <LedgerRow
              label="Nilai Persediaan Bahan & Barang Gudang"
              value={formatRp(report.totalInventoryValue)}
            />
            <LedgerRow
              label="Nilai Buku Peralatan Usaha (setelah penyusutan)"
              value={formatRp(report.equipmentAssetValue)}
            />
            <LedgerRow label="TOTAL ASET USAHA" value={formatRp(report.totalAssets)} bold />
            <LedgerRow
              label="Utang Supplier & Konsinyasi Belum Lunas"
              value={formatRp(report.totalPayablesSupplier)}
            />
            <LedgerRow
              label="Utang Bagi Hasil Petugas Belum Dicairkan"
              value={formatRp(report.totalOperatorSharePayable)}
            />
            <LedgerRow label="TOTAL KEWAJIBAN" value={formatRp(report.totalLiabilities)} bold />
            <LedgerRow label="EKUITAS / MODAL BERSIH" value={formatRp(report.netEquity)} bold />
          </A11yCard>

          <A11yButton
            variant="primary"
            label="Cetak / Simpan PDF Laporan Keuangan"
            onPress={handlePrintFinancialReport}
          />
        </>
      ) : null}

      {subTab === 'arus_kas' ? (
        <>
          <A11yCard>
            <View style={styles.rowBetween}>
              <A11yText variant="section" isHeader>
                Saldo Dompet Usaha Terpisah
              </A11yText>
              <A11yButton
                compact
                variant="outline"
                label="Pindah Saldo"
                onPress={() => setTransferOpen(true)}
              />
            </View>
            <A11yText variant="caption" color={palette.textSecondary} style={{ marginBottom: 8 }}>
              Sesuai standar SAK EMKM, kas usaha dipisahkan tegas dari rekening pribadi.
            </A11yText>
            {state.wallets.map((w) => (
              <LedgerRow
                key={w.id}
                label={w.name}
                value={formatRp(walletBalances[w.id] || 0)}
                bold
              />
            ))}
          </A11yCard>

          <A11yCard>
            <A11yText variant="section" isHeader style={{ marginBottom: 8 }}>
              Laporan Arus Kas (3 Aktivitas Riil)
            </A11yText>
            <LedgerRow
              label="Kas Masuk Aktivitas Operasi (Jualan & Pelunasan)"
              value={`+ ${formatRp(report.cashInOperating)}`}
            />
            <LedgerRow
              label="Kas Keluar Aktivitas Operasi (Belanja Bahan & Biaya)"
              value={`- ${formatRp(report.cashOutOperating)}`}
            />
            <LedgerRow
              label="Arus Kas Bersih Aktivitas Operasi"
              value={formatRp(report.netCashOperating)}
              bold
            />
            <LedgerRow
              label="Kas Keluar Aktivitas Investasi (Beli Alat)"
              value={`- ${formatRp(report.cashOutInvesting)}`}
            />
            <LedgerRow
              label="Kas Masuk Aktivitas Pendanaan (Modal / Hibah)"
              value={`+ ${formatRp(report.cashInFinancing)}`}
            />
            <LedgerRow
              label="Kas Keluar Aktivitas Pendanaan (Prive / Bayar Pinjaman)"
              value={`- ${formatRp(report.cashOutFinancing)}`}
            />
            <LedgerRow
              label="Kenaikan / Penurunan Kas Bersih"
              value={formatRp(
                report.netCashOperating -
                  report.cashOutInvesting +
                  report.cashInFinancing -
                  report.cashOutFinancing
              )}
              bold
            />
          </A11yCard>
        </>
      ) : null}

      {subTab === 'buku_kas' ? (
        <>
          <View style={styles.rowBetween}>
            <A11yButton
              variant="danger"
              label="+ Catat Uang Keluar"
              onPress={() => openCashEntryModal('out')}
              style={{ flex: 1, marginRight: 8, marginBottom: 12 }}
            />
            <A11yButton
              variant="success"
              label="+ Catat Uang Masuk"
              onPress={() => openCashEntryModal('in')}
              style={{ flex: 1, marginBottom: 12 }}
            />
          </View>

          {state.cashLedger.map((entry) => (
            <A11yCard key={entry.id}>
              <View style={styles.rowBetween}>
                <A11yText variant="subheading" style={{ flex: 1, marginRight: 8 }}>
                  {entry.description}
                </A11yText>
                <A11yText
                  variant="subheading"
                  bold
                  color={entry.direction === 'in' ? palette.successText : palette.dangerText}
                >
                  {entry.direction === 'in' ? '+' : '-'} {formatRp(entry.amount)}
                </A11yText>
              </View>
              <A11yText variant="caption" color={palette.textSecondary}>
                {formatWaktuSingkat(entry.createdAt)} • {labelKategoriKas(entry.category)} • Dompet:{' '}
                {state.wallets.find((w) => w.id === entry.walletId)?.name || entry.walletId}
              </A11yText>
            </A11yCard>
          ))}
        </>
      ) : null}

      {subTab === 'utang_piutang' ? (
        <>
          <A11yText variant="section" isHeader style={{ marginBottom: 8 }}>
            1. Piutang Pre-Order / Kasbon Pelanggan ({unpaidPoSales.length})
          </A11yText>
          {unpaidPoSales.length === 0 ? (
            <A11yCard>
              <A11yText>Semua pesanan Pre-Order sudah lunas.</A11yText>
            </A11yCard>
          ) : (
            unpaidPoSales.map((s) => (
              <A11yCard key={s.id}>
                <A11yText variant="subheading">
                  {s.customerName || 'Pelanggan PO'} ({s.invoiceNumber})
                </A11yText>
                <A11yText variant="body" bold color={palette.warnText}>
                  Sisa Belum Dibayar: {formatRp(s.remainingDebt)} (dari total {formatRp(s.totalAmount)})
                </A11yText>
                {s.notes ? (
                  <A11yText variant="caption" color={palette.textSecondary}>
                    Catatan: {s.notes}
                  </A11yText>
                ) : null}
                <View style={[styles.wrapRow, { marginTop: 8 }]}>
                  <A11yButton
                    compact
                    variant="primary"
                    label="Terima Pelunasan Tunai"
                    onPress={() => {
                      settleCustomerReceivable(s.id, s.remainingDebt, 'wal-tunai');
                      announceShort('Piutang dicatat lunas ke laci tunai');
                    }}
                    style={{ marginRight: 8, marginBottom: 6 }}
                  />
                  <A11yButton
                    compact
                    variant="secondary"
                    label="Terima Pelunasan Bank/QRIS"
                    onPress={() => {
                      settleCustomerReceivable(s.id, s.remainingDebt, 'wal-bank');
                      announceShort('Piutang dicatat lunas ke rekening bank usaha');
                    }}
                    style={{ marginBottom: 6 }}
                  />
                </View>
              </A11yCard>
            ))
          )}

          <A11yText variant="section" isHeader style={{ marginTop: 10, marginBottom: 8 }}>
            2. Utang Supplier & Konsinyasi Anggota ({unpaidPayables.length})
          </A11yText>
          {unpaidPayables.length === 0 ? (
            <A11yCard>
              <A11yText>Tidak ada utang supplier/konsinyasi yang tertunda.</A11yText>
            </A11yCard>
          ) : (
            unpaidPayables.map((p) => {
              const rem = Math.max(0, p.totalAmount - p.paidAmount);
              return (
                <A11yCard key={p.id}>
                  <A11yText variant="subheading">{p.creditorName}</A11yText>
                  <A11yText variant="body" bold color={palette.dangerText}>
                    Sisa Utang: {formatRp(rem)}
                  </A11yText>
                  <A11yText variant="caption" color={palette.textSecondary}>
                    {p.description}
                  </A11yText>
                  <A11yButton
                    compact
                    variant="primary"
                    label="Lunasi dari Bank Usaha"
                    onPress={() => {
                      settleSupplierPayable(p.id, rem, 'wal-bank');
                      announceShort('Utang berhasil dilunasi');
                    }}
                    style={{ marginTop: 8 }}
                  />
                </A11yCard>
              );
            })
          )}

          <A11yText variant="section" isHeader style={{ marginTop: 10, marginBottom: 8 }}>
            3. Rekap Akumulasi Bagi Hasil Petugas
          </A11yText>
          <A11yCard>
            {operatorSharesEarned.length === 0 ? (
              <A11yText>Belum ada akumulasi bagi hasil tercatat.</A11yText>
            ) : (
              operatorSharesEarned.map(([name, amt]) => (
                <LedgerRow key={name} label={name} value={formatRp(amt)} bold />
              ))
            )}
          </A11yCard>
        </>
      ) : null}

      {/* MODAL CATAT UANG MASUK / KELUAR */}
      <Modal
        visible={Boolean(cashModalDir)}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setCashModalDir(null)}
      >
        <A11ySheetBackdrop>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            accessibilityViewIsModal={true}
            style={[
              styles.modalSheet,
              { backgroundColor: palette.bgSurface, borderColor: palette.borderStrong },
            ]}
          >
            <A11yText variant="section" isHeader style={{ marginBottom: 10 }}>
              {cashModalDir === 'out' ? 'Catat Pengeluaran (Uang Keluar)' : 'Catat Pemasukan Non-Kasir'}
            </A11yText>

            <A11yText variant="body" bold style={{ marginBottom: 6 }}>
              Kategori Transaksi:
            </A11yText>
            {(cashModalDir === 'out' ? EXPENSE_CATEGORIES : INCOME_CATEGORIES).map((c) => (
              <A11yButton
                key={c.id + c.label}
                compact
                variant="secondary"
                selected={cashCategory === c.id}
                label={c.label}
                onPress={() => {
                  setCashCategory(c.id);
                  setCashActivity(c.act);
                }}
                style={{ marginBottom: 6 }}
              />
            ))}

            <A11yText variant="body" bold style={{ marginTop: 8, marginBottom: 6 }}>
              Dompet Kas:
            </A11yText>
            <View style={styles.wrapRow}>
              {state.wallets.map((w) => (
                <A11yButton
                  key={w.id}
                  compact
                  variant="outline"
                  selected={cashWalletId === w.id}
                  label={w.name}
                  onPress={() => setCashWalletId(w.id)}
                  style={{ marginRight: 6, marginBottom: 6 }}
                />
              ))}
            </View>

            <A11yText variant="body" bold style={{ marginTop: 6, marginBottom: 6 }}>
              Unit Usaha Terkait:
            </A11yText>
            <View style={styles.wrapRow}>
              {[
                { id: 'all', label: 'Umum / Semua Unit' },
                ...state.units.map((u) => ({ id: u.id, label: u.code })),
              ].map((u) => (
                <A11yButton
                  key={u.id}
                  compact
                  variant="outline"
                  selected={cashUnitId === u.id}
                  label={u.label}
                  onPress={() => setCashUnitId(u.id)}
                  style={{ marginRight: 6, marginBottom: 6 }}
                />
              ))}
            </View>

            {cashCategory === 'pembelian_alat_aset' ? (
              <>
                <A11yText variant="body" bold style={{ marginTop: 6, marginBottom: 4 }}>
                  Perkiraan umur pakai alat:
                </A11yText>
                <A11yText variant="caption" color={palette.textSecondary} style={{ marginBottom: 6 }}>
                  Harga alat tidak langsung jadi biaya, tapi dibagi rata selama umur pakainya
                  (penyusutan), sesuai SAK EMKM.
                </A11yText>
                <View style={styles.wrapRow}>
                  {[
                    { months: 12, label: '1 Tahun' },
                    { months: 24, label: '2 Tahun' },
                    { months: 48, label: '4 Tahun' },
                    { months: 96, label: '8 Tahun' },
                    { months: 0, label: 'Tidak Disusutkan' },
                  ].map((o) => (
                    <A11yButton
                      key={o.months}
                      compact
                      variant="outline"
                      selected={assetLifeMonths === o.months}
                      label={o.label}
                      accessibilityLabel={o.months === 0 ? 'Tidak disusutkan, mis. tanah' : `Umur pakai ${o.label}`}
                      onPress={() => setAssetLifeMonths(o.months)}
                      style={{ marginRight: 6, marginBottom: 6 }}
                    />
                  ))}
                </View>
              </>
            ) : null}

            <A11yField
              label="Nominal Rupiah"
              keyboardType="numeric"
              placeholder="Contoh: 50000"
              value={cashAmountInput}
              onChangeText={setCashAmountInput}
            />
            <A11yField
              label="Keterangan Transaksi"
              placeholder="Contoh: Bensin antar barang"
              value={cashDescInput}
              onChangeText={setCashDescInput}
            />

            <View style={[styles.rowBetween, { marginBottom: 24 }]}>
              <A11yButton
                variant="outline"
                label="Batal"
                onPress={() => setCashModalDir(null)}
                style={{ flex: 1, marginRight: 8 }}
              />
              <A11yButton
                variant="primary"
                label="Simpan Buku Kas"
                onPress={handleSaveCashEntry}
                style={{ flex: 1 }}
              />
            </View>
          </ScrollView>
        </A11ySheetBackdrop>
      </Modal>

      {/* MODAL TRANSFER ANTAR DOMPET */}
      <Modal
        visible={transferOpen}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setTransferOpen(false)}
      >
        <A11ySheetBackdrop>
          <View
            accessibilityViewIsModal={true}
            style={[
              styles.modalSheet,
              { backgroundColor: palette.bgSurface, borderColor: palette.borderStrong },
            ]}
          >
            <A11yText variant="section" isHeader style={{ marginBottom: 8 }}>
              Pindah Saldo Antar Dompet Kas
            </A11yText>
            <A11yText variant="caption" color={palette.textSecondary} style={{ marginBottom: 8 }}>
              Tidak dihitung sebagai omzet maupun beban biaya di Laporan Laba Rugi.
            </A11yText>
            <A11yText variant="body" bold style={{ marginBottom: 4 }}>
              Dari Dompet:
            </A11yText>
            <View style={styles.wrapRow}>
              {state.wallets.map((w) => (
                <A11yButton
                  key={w.id}
                  compact
                  variant="secondary"
                  selected={fromWallet === w.id}
                  label={w.name}
                  onPress={() => setFromWallet(w.id)}
                  style={{ marginRight: 6, marginBottom: 6 }}
                />
              ))}
            </View>

            <A11yText variant="body" bold style={{ marginBottom: 4 }}>
              Ke Dompet Tujuan:
            </A11yText>
            <View style={styles.wrapRow}>
              {state.wallets.map((w) => (
                <A11yButton
                  key={w.id}
                  compact
                  variant="secondary"
                  selected={toWallet === w.id}
                  label={w.name}
                  onPress={() => setToWallet(w.id)}
                  style={{ marginRight: 6, marginBottom: 6 }}
                />
              ))}
            </View>

            <A11yField
              label="Nominal Dipindahkan (Rp)"
              keyboardType="numeric"
              value={transferAmountInput}
              onChangeText={setTransferAmountInput}
            />
            <A11yField
              label="Keterangan"
              placeholder="Misal: Pencairan QRIS ke Bank / Tarik uang kembalian"
              value={transferNoteInput}
              onChangeText={setTransferNoteInput}
            />
            <View style={styles.rowBetween}>
              <A11yButton
                variant="outline"
                label="Batal"
                onPress={() => setTransferOpen(false)}
                style={{ flex: 1, marginRight: 8 }}
              />
              <A11yButton
                variant="primary"
                label="Pindahkan"
                onPress={() => {
                  const amt = parseInt(transferAmountInput.replace(/\D/g, '') || '0', 10);
                  transferBetweenWallets(fromWallet, toWallet, amt, transferNoteInput);
                  setTransferOpen(false);
                  announceShort('Saldo dompet berhasil dipindahkan');
                }}
                style={{ flex: 1 }}
              />
            </View>
          </View>
        </A11ySheetBackdrop>
      </Modal>
    </ScrollView>
  );
};

const LedgerRow: React.FC<{ label: string; value: string; bold?: boolean }> = ({
  label,
  value,
  bold = false,
}) => {
  const { palette } = useAccessibleTheme();
  return (
    <View
      accessible={true}
      accessibilityLabel={`${label}: ${value}`}
      style={[styles.ledgerRow, { borderBottomColor: palette.border }]}
    >
      <A11yText bold={bold} style={{ flex: 1, paddingRight: 8 }}>
        {label}
      </A11yText>
      <A11yText bold={bold}>{value}</A11yText>
    </View>
  );
};

const styles = StyleSheet.create({
  wrapRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  ledgerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 8,
    borderBottomWidth: 1,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.65)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    maxHeight: '88%',
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    borderTopWidth: 2,
    padding: 18,
  },
});
