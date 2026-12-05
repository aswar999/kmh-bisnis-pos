import { useIsFocused, useRouter } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import * as Print from 'expo-print';
import { ReportPeriod, useKmhStore } from '../context/KmhStoreContext';
import {
  A11ySheetBackdrop,
  A11yButton,
  A11yCard,
  A11yChoice,
  A11yField,
  A11ySwitchRow,
  A11yText,
  useAccessibleTheme, A11yGroup } from '../components/A11yPrimitives';
import { CashCategory, CashFlowActivity, CashLedgerEntry, SaleTransaction } from '../types/models';
import { actionProps, ItemAction, OptionsButton, useActionSheet, useDuplicateHidden } from '../components/actions';
import { isDelivered } from '../utils/ledgerOps';
import { listPlaces, parseDayInput, profitByPlace } from '../utils/eventShare';
import { dueDateFromToday } from '../utils/orders';
import { checkEquity } from '../utils/openingBalances';
import type { ReportLineKey } from '../utils/report';
import { computeSakReportFor, isExpenseCategory } from '../utils/report';
import { productSales, ProductSort } from '../utils/productSales';
import { ReportDetailSheet } from '../components/ReportDetailSheet';
import { ShowMoreButton, usePaged } from '../components/ShowMore';
import { addPhoto, PhotoViewer, ReceiptPhotosField } from '../components/ReceiptPhotos';
import { getThemePalette } from '../theme/themeTokens';
import {
  formatAngka,
  formatRp,
  formatRpLisan,
  formatWaktuSingkat,
  labelKategoriKas,
} from '../utils/formatters';
import { announceShort, confirmWalletShortfall, notify } from '../services/a11yFeedback';
import { actorName, PERSONAL_WALLET, PERSONAL_WALLET_LABEL, walletIdOfType } from '../utils/defaults';

const EXPENSE_CATEGORIES: { id: CashCategory; act: CashFlowActivity; label: string }[] = [
  { id: 'belanja_harian', act: 'operasi', label: 'Belanja Bahan Harian (pasar, tanpa catat stok)' },
  { id: 'sewa_dan_bazar', act: 'operasi', label: 'Sewa Tempat' },
  { id: 'listrik_internet_air', act: 'operasi', label: 'Listrik, Air, dan Internet' },
  { id: 'gaji_karyawan', act: 'operasi', label: 'Gaji Karyawan' },
  { id: 'transport_logistik', act: 'operasi', label: 'Transport dan Pengiriman' },
  { id: 'bagi_hasil_anggota', act: 'operasi', label: 'Pencairan Bagi Hasil Petugas' },
  { id: 'kemasan_umum', act: 'operasi', label: 'Kemasan dan Perlengkapan Umum' },
  { id: 'perbaikan_alat', act: 'operasi', label: 'Perbaikan dan Perawatan Alat' },
  { id: 'pembelian_alat_aset', act: 'investasi', label: 'Beli Alat Usaha (dicatat sebagai aset)' },
  { id: 'lainnya', act: 'operasi', label: 'Pengeluaran Lainnya' },
  { id: 'cicilan_pinjaman', act: 'pendanaan', label: 'Bayar Cicilan Pinjaman' },
  { id: 'prive_pemilik', act: 'pendanaan', label: 'Ambil Uang untuk Pribadi (Prive)' },
];

/** Biaya yang bisa rutin atau sekali bayar (renovasi, perbaikan besar, pasang spanduk). */
const MAYBE_ONE_OFF: CashCategory[] = ['perbaikan_alat', 'lainnya', 'kemasan_umum', 'transport_logistik'];

/** Biaya yang biasa dibayar di muka untuk beberapa bulan. */
const PREPAYABLE: CashCategory[] = ['sewa_dan_bazar', 'listrik_internet_air', 'lainnya'];

const INCOME_CATEGORIES: { id: CashCategory; act: CashFlowActivity; label: string }[] = [
  { id: 'modal_dan_hibah', act: 'pendanaan', label: 'Setoran Modal Pemilik' },
  { id: 'hibah_bantuan', act: 'pendanaan', label: 'Hibah atau Bantuan (tidak dikembalikan)' },
  { id: 'pinjaman_masuk', act: 'pendanaan', label: 'Terima Pinjaman (KUR, koperasi, keluarga)' },
  { id: 'lainnya', act: 'operasi', label: 'Pemasukan Non-Kasir Lainnya' },
];

const CATEGORY_HELP: Partial<Record<CashCategory, string>> = {
  belanja_harian:
    'Untuk bahan yang langsung habis dipakai dan tidak dicatat stoknya, misalnya belanja pasar tiap pagi. Langsung mengurangi laba hari itu. Bila stok bahannya dicatat di tab Stok, catat belanjanya di sana supaya stok bertambah.',
  perbaikan_alat:
    'Servis atau ganti suku cadang alat yang sudah ada, misalnya kabel sealer putus atau servis mesin kopi. Mengurangi laba hari itu. Bila membeli alat baru yang awet lebih dari setahun, pilih Beli Alat Usaha.',
  prive_pemilik: 'Uang usaha yang dipakai untuk keperluan pribadi tidak mengurangi laba, tapi mengurangi modal usaha.',
  modal_dan_hibah: 'Uang pribadi pemilik yang dimasukkan ke usaha. Menambah modal, bukan laba.',
  hibah_bantuan:
    'Bantuan yang tidak perlu dikembalikan, misalnya bantuan pemerintah, CSR, atau hadiah lomba. Dicatat sebagai pendapatan di luar usaha, terpisah dari laba jualan, dan tidak ikut dihitung di Hitung Biaya Lain. Bila bantuannya bersyarat, baca Hibah di Glosarium.',
  pinjaman_masuk:
    'Uang yang wajib dikembalikan dicatat sebagai utang, bukan modal dan bukan pendapatan. Tulis nama pemberi pinjaman di keterangan.',
  cicilan_pinjaman:
    'Pisahkan pokok dan bunga. Pokok mengurangi utang pinjaman. Bunga adalah beban dan mengurangi laba. Lihat rinciannya di jadwal cicilan dari pemberi pinjaman.',
};

type PeriodKey = 'hari_ini' | 'tujuh_hari' | 'tiga_puluh_hari' | 'bulan_ini' | 'bulan_lalu' | 'tahun_ini' | 'semua';

const PERIOD_OPTIONS: { id: PeriodKey; label: string }[] = [
  { id: 'hari_ini', label: 'Hari Ini' },
  { id: 'tujuh_hari', label: '7 Hari' },
  { id: 'tiga_puluh_hari', label: '30 Hari' },
  { id: 'bulan_ini', label: 'Bulan Ini' },
  { id: 'bulan_lalu', label: 'Bulan Lalu' },
  { id: 'tahun_ini', label: 'Tahun Ini' },
  { id: 'semua', label: 'Semua' },
];

/**
 * Bulan berjalan yang belum selesai: biaya bulanan (gaji, sewa) bisa sudah tercatat penuh
 * sementara penjualannya baru beberapa hari. Hasil: jumlah hari berjalan, atau null bila bukan itu.
 */
export function partialMonthDays(key: PeriodKey, now = new Date()): number | null {
  if (key !== 'bulan_ini') return null;
  const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  return now.getDate() < lastDay ? now.getDate() : null;
}

/** Laba Rugi & Arus Kas harus per periode; Neraca tetap posisi hari ini. */
function resolvePeriod(key: PeriodKey): ReportPeriod | undefined {
  const now = new Date();
  const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  switch (key) {
    case 'hari_ini':
      return { from: startOfDay.toISOString() };
    case 'tujuh_hari':
      return { from: new Date(startOfDay.getTime() - 6 * 86400000).toISOString() };
    case 'tiga_puluh_hari':
      return { from: new Date(startOfDay.getTime() - 29 * 86400000).toISOString() };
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

const sameName = (a?: string, b?: string) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();

export const FinanceAndSakScreen: React.FC = () => {
  const {
    state: liveState,
    walletBalances: liveBalances,
    addManualCashEntry,
    transferBetweenWallets,
    settleCustomerReceivable,
    settleOpeningReceivable,
    spendOpeningDeposit,
    setEntryAttachments,
    settleSupplierPayable,
    markSaleDelivered,
  } = useKmhStore();
  // Tab Keuangan tetap terpasang di belakang Kasir. Saat tidak sedang dibuka, laporan tidak dihitung ulang
  // setiap transaksi; begitu dibuka lagi, angkanya langsung diperbarui.
  const focused = useIsFocused();
  const [frozen, setFrozen] = useState({ state: liveState, balances: liveBalances });
  if (focused && (frozen.state !== liveState || frozen.balances !== liveBalances)) {
    setFrozen({ state: liveState, balances: liveBalances });
  }
  const state = focused ? liveState : frozen.state;
  const walletBalances = focused ? liveBalances : frozen.balances;
  // Urut menurut tanggal kejadian, supaya catatan yang diisi mundur tampil di tempatnya.
  const ledgerSorted = useMemo(() => [...state.cashLedger].sort((a, b) => b.createdAt.localeCompare(a.createdAt)), [state.cashLedger]);
  const ledgerPage = usePaged(ledgerSorted);
  const actionSheet = useActionSheet();
  const [detail, setDetail] = useState<{ key: ReportLineKey; title: string } | null>(null);
  const openDetail = (key: ReportLineKey, title: string) => setDetail({ key, title });
  const dupHidden = useDuplicateHidden();
  const router = useRouter();
  const { palette } = useAccessibleTheme();

  const [subTab, setSubTab] = useState<
    'laba_rugi' | 'arus_kas' | 'buku_kas' | 'utang_piutang'
  >('laba_rugi');
  const [unitFilter, setUnitFilter] = useState<string>('all');
  const [periodKey, setPeriodKey] = useState<PeriodKey>('bulan_ini');
  const period = useMemo(() => resolvePeriod(periodKey), [periodKey]);
  const periodLabel = PERIOD_OPTIONS.find((p) => p.id === periodKey)?.label || '';
  const [productSort, setProductSort] = useState<ProductSort>('penjualan');
  const [showAllProducts, setShowAllProducts] = useState(false);
  const partialDays = partialMonthDays(periodKey);

  // Modal Catat Uang Masuk / Keluar
  const [cashModalDir, setCashModalDir] = useState<'in' | 'out' | null>(null);
  const [cashCategory, setCashCategory] = useState<CashCategory>('lainnya');
  /** Jenis uang keluar harus dipilih sendiri: tanpa pilihan bawaan, supaya bensin tidak tercatat sebagai sewa. */
  const [catChosen, setCatChosen] = useState(false);
  const [catErr, setCatErr] = useState('');
  const [cashActivity, setCashActivity] = useState<CashFlowActivity>('operasi');
  const [cashUnitId, setCashUnitId] = useState<string>('all');
  const [cashWalletId, setCashWalletId] = useState<string>(() => walletIdOfType(state.wallets, 'tunai'));
  const [cashAmountInput, setCashAmountInput] = useState<string>('');
  const [amountErr, setAmountErr] = useState('');
  const [cashDescInput, setCashDescInput] = useState<string>('');
  const [cashPhotos, setCashPhotos] = useState<string[]>([]);
  const [viewPhotos, setViewPhotos] = useState<string[] | null>(null);
  // Masa manfaat alat (bulan) untuk penyusutan; 0 = tidak disusutkan
  const [assetLifeMonths, setAssetLifeMonths] = useState<number>(48);
  const [coversMonths, setCoversMonths] = useState<number>(1);
  const [oneOff, setOneOff] = useState(false);
  /** Biaya untuk acara tertentu (bazar, pernikahan): dipakai di Bagi Hasil Acara. */
  const [cashEventName, setCashEventName] = useState('');
  /** Tanggal kejadian: hari ini, kemarin, atau diketik. */
  const [cashDateChoice, setCashDateChoice] = useState<'0' | '1' | 'lain'>('0');
  const [cashDateText, setCashDateText] = useState('');
  /** Biaya belum dibayar: dicatat sebagai utang ke penjualnya. */
  const [cashUnpaid, setCashUnpaid] = useState(false);
  const [cashCreditor, setCashCreditor] = useState('');
  const eventNames = useMemo(() => listPlaces(state).slice(0, 8).map((p) => p.name), [state]);
  const byPlace = useMemo(() => profitByPlace(state, period), [state, period]);
  const soldProducts = useMemo(() => productSales(state, period, unitFilter, productSort), [state, period, unitFilter, productSort]);
  const isOneOff = cashModalDir === 'out' && oneOff && MAYBE_ONE_OFF.includes(cashCategory);
  const [interestInput, setInterestInput] = useState<string>('');

  // Modal Transfer Antar Dompet
  const [transferOpen, setTransferOpen] = useState(false);
  const [fromWallet, setFromWallet] = useState(() => walletIdOfType(state.wallets, 'bank'));
  const [toWallet, setToWallet] = useState(() => walletIdOfType(state.wallets, 'tunai'));
  const [transferAmountInput, setTransferAmountInput] = useState('');
  const [transferNoteInput, setTransferNoteInput] = useState('');

  const report = useMemo(
    () => computeSakReportFor(state, walletBalances, unitFilter, period),
    [state, walletBalances, unitFilter, period]
  );

  const unpaidPoSales = useMemo(
    () => state.sales.filter((s) => !s.voidedAt && isDelivered(s) && s.remainingDebt > 0),
    [state.sales]
  );
  const openingDebts = useMemo(() => (state.openingReceivables || []).filter((r) => r.totalAmount > r.paidAmount), [state.openingReceivables]);
  const equity = useMemo(() => checkEquity(state, walletBalances), [state, walletBalances]);
  const openingDeposits = useMemo(() => (state.openingDeposits || []).filter((d) => d.totalAmount > d.usedAmount), [state.openingDeposits]);
  const openOrders = useMemo(() => state.sales.filter((s) => !s.voidedAt && !isDelivered(s)), [state.sales]);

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

  /** Pilihan pada catatan Buku Kas: lihat atau tambah foto bukti. */
  const entryActions = (entry: CashLedgerEntry): ItemAction[] => [
    ...(entry.attachments?.length
      ? [{ key: 'lihat', label: `Lihat foto bukti (${entry.attachments.length})`, onPress: () => setViewPhotos(entry.attachments || []) }]
      : []),
    {
      key: 'kamera',
      label: 'Tambah foto bukti dari kamera',
      onPress: async () => {
        const uri = await addPhoto('kamera');
        if (uri) setEntryAttachments(entry.id, [...(entry.attachments || []), uri]);
      },
    },
    {
      key: 'galeri',
      label: 'Tambah foto bukti dari galeri',
      onPress: async () => {
        const uri = await addPhoto('galeri');
        if (uri) setEntryAttachments(entry.id, [...(entry.attachments || []), uri]);
      },
    },
  ];

  const openCashEntryModal = (dir: 'in' | 'out') => {
    setCashModalDir(dir);
    setCatErr('');
    if (dir === 'out') {
      setCashCategory('lainnya');
      setCashActivity('operasi');
      setCatChosen(false);
    } else {
      setCatChosen(true);
      setCashCategory('modal_dan_hibah');
      setCashActivity('pendanaan');
    }
    setCashAmountInput('');
    setInterestInput('');
    setCashEventName(state.shifts.find((s) => s.status === 'open')?.eventName || '');
    setOneOff(false);
    setCoversMonths(1);
    setCashDescInput('');
    setCashPhotos([]);
    setCashDateChoice('0');
    setCashDateText('');
    setCashUnpaid(false);
    setCashCreditor('');
  };

  const canBeUnpaid = cashModalDir === 'out' && cashActivity === 'operasi' && cashCategory !== 'pembelian_alat_aset' && isExpenseCategory(cashCategory);
  const unpaidOn = canBeUnpaid && cashUnpaid;

  const handleSaveCashEntry = async () => {
    if (!cashModalDir) return;
    if (cashModalDir === 'out' && !catChosen) {
      setCatErr('Pilih dulu untuk apa uang ini dikeluarkan');
      notify('Pilih dulu untuk apa uang ini dikeluarkan', 'error');
      return;
    }
    const amt = parseInt(cashAmountInput.replace(/\D/g, '') || '0', 10);
    // Tanggal kejadian: kosong = sekarang. Tidak boleh setelah hari ini.
    let occurredAt: string | undefined;
    if (cashDateChoice === '1') occurredAt = dueDateFromToday(-1);
    if (cashDateChoice === 'lain') {
      occurredAt = parseDayInput(cashDateText);
      if (!occurredAt) {
        notify('Tanggal kejadian belum sesuai. Tulis seperti 03-12-2026.', 'error');
        return;
      }
      if (occurredAt.slice(0, 10) > dueDateFromToday(0).slice(0, 10)) {
        notify('Tanggal kejadian tidak boleh setelah hari ini', 'error');
        return;
      }
    }
    if (unpaidOn && !cashCreditor.trim()) {
      notify('Isi nama penjual atau bengkel yang belum dibayar', 'error');
      return;
    }
    if (cashCategory === 'cicilan_pinjaman') {
      const interest = parseInt(interestInput.replace(/\D/g, '') || '0', 10);
      if (amt <= 0 && interest <= 0) {
        setAmountErr('Isi pokok, bunga, atau keduanya');
        notify('Isi pokok, bunga, atau keduanya', 'error');
        return;
      }
      if (amt > report.loanPayable) {
        const msg = `Pokok melebihi sisa pinjaman ${formatRpLisan(report.loanPayable)}. Catat dulu pinjamannya lewat Uang Masuk, Terima Pinjaman.`;
        setAmountErr(msg);
        notify(msg, 'error');
        return;
      }
      const desc = cashDescInput.trim() || 'Cicilan pinjaman';
      const base = { direction: 'out' as const, unitId: cashUnitId, walletId: cashWalletId === PERSONAL_WALLET ? walletIdOfType(state.wallets, 'tunai') : cashWalletId, recordedBy: actorName(state), occurredAt };
      if (amt > 0) addManualCashEntry({ ...base, activity: 'pendanaan', category: 'cicilan_pinjaman', amount: amt, description: `${desc} (pokok)` });
      if (interest > 0) addManualCashEntry({ ...base, activity: 'operasi', category: 'bunga_pinjaman', amount: interest, description: `${desc} (bunga)` });
      setCashModalDir(null);
      notify(`Cicilan dicatat: pokok ${formatRpLisan(amt)}, bunga ${formatRpLisan(interest)}`, 'success', 'saved');
      return;
    }
    if (amt <= 0) {
      setAmountErr('Nominal rupiah wajib lebih dari nol');
      notify('Nominal rupiah wajib lebih dari nol', 'error');
      return;
    }
    // Uang pribadi: dicatat sebagai setoran modal ke laci tunai, lalu biaya dibayar dari sana.
    const personal = cashModalDir === 'out' && cashActivity === 'operasi' && !unpaidOn && cashWalletId === PERSONAL_WALLET;
    // Pilihan uang pribadi yang tertinggal di jenis lain (mis. uang masuk) memakai laci tunai.
    const payWalletId = cashWalletId === PERSONAL_WALLET ? walletIdOfType(state.wallets, 'tunai') : cashWalletId;
    if (personal) {
      addManualCashEntry({
        direction: 'in',
        activity: 'pendanaan',
        category: 'modal_dan_hibah',
        unitId: 'all',
        walletId: payWalletId,
        amount: amt,
        description: `Uang pribadi untuk ${cashDescInput.trim() || labelKategoriKas(cashCategory)}`,
        recordedBy: actorName(state),
        occurredAt,
      });
    }
    // Biaya yang belum dibayar tidak mengurangi dompet, jadi tidak perlu diperiksa.
    if (cashModalDir === 'out' && !unpaidOn && !personal) {
      const w = state.wallets.find((x) => x.id === cashWalletId);
      if (w && !(await confirmWalletShortfall(w.name, walletBalances[w.id] || 0, amt))) return;
    }
    addManualCashEntry({
      direction: cashModalDir,
      activity: cashActivity,
      category: cashCategory,
      unitId: cashUnitId,
      walletId: payWalletId,
      amount: amt,
      description: cashDescInput.trim() || labelKategoriKas(cashCategory),
      recordedBy: actorName(state),
      usefulLifeMonths: cashCategory === 'pembelian_alat_aset' ? assetLifeMonths : undefined,
      coversMonths: cashModalDir === 'out' && !isOneOff && PREPAYABLE.includes(cashCategory) && coversMonths > 1 ? coversMonths : undefined,
      oneOff: isOneOff || undefined,
      eventName: cashModalDir === 'out' && cashActivity === 'operasi' && cashEventName ? cashEventName : undefined,
      attachments: cashPhotos.length ? cashPhotos : undefined,
      occurredAt,
      unpaid: unpaidOn ? { creditorName: cashCreditor } : undefined,
    });
    setCashPhotos([]);
    setCoversMonths(1);
    setOneOff(false);
    setCashModalDir(null);
    notify(
      unpaidOn
        ? `Biaya dicatat sebagai utang ke ${cashCreditor.trim()}. Lunasi nanti di daftar Utang Belum Dibayar.`
        : cashModalDir === 'in'
        ? 'Uang masuk berhasil dicatat'
        : 'Uang keluar berhasil dicatat',
      'success',
      'saved'
    );
  };

  /** Pelunasan piutang: ditanya dulu karena mencatat uang masuk. */
  const receivableActions = (sale: SaleTransaction): ItemAction[] => [
    {
      key: 'tunai',
      label: 'Terima pelunasan tunai',
      confirm: `Catat ${formatRp(sale.remainingDebt)} dari ${sale.customerName || sale.invoiceNumber} masuk ke laci tunai?`,
      onPress: () => {
        settleCustomerReceivable(sale.id, sale.remainingDebt, walletIdOfType(state.wallets, 'tunai'));
        notify('Piutang dicatat lunas ke laci tunai', 'success', 'paid');
      },
    },
    {
      key: 'bank',
      label: 'Terima lewat bank atau QRIS',
      confirm: `Catat ${formatRp(sale.remainingDebt)} dari ${sale.customerName || sale.invoiceNumber} masuk ke rekening bank usaha?`,
      onPress: () => {
        settleCustomerReceivable(sale.id, sale.remainingDebt, walletIdOfType(state.wallets, 'bank'));
        notify('Piutang dicatat lunas ke rekening bank usaha', 'success', 'paid');
      },
    },
    // Uang muka dari sebelum memakai PeKa: yang namanya sama dengan pelanggan nota ini didahulukan.
    ...[...openingDeposits]
      .sort((a, b) => Number(sameName(b.customerName, sale.customerName)) - Number(sameName(a.customerName, sale.customerName)))
      .map((d): ItemAction => {
        const use = Math.min(sale.remainingDebt, d.totalAmount - d.usedAmount);
        return {
          key: `titipan-${d.id}`,
          label: `Potong dari uang muka lama ${d.customerName}`,
          confirm: `Potong ${formatRp(use)} dari uang muka ${d.customerName} yang diterima sebelum memakai PeKa? Tidak ada uang masuk baru.`,
          onPress: () => {
            spendOpeningDeposit(d.id, sale.id);
            notify(
              use >= sale.remainingDebt
                ? `Nota ${sale.invoiceNumber} lunas dari uang muka ${d.customerName}`
                : `${formatRpLisan(use)} dipotong dari uang muka ${d.customerName}. Sisa tagihan ${formatRpLisan(sale.remainingDebt - use)}`,
              'success',
              'paid'
            );
          },
        };
      }),
  ];

  /** Lunasi utang dari dompet mana pun: satu tindakan per dompet. */
  const payableActions = (id: string, name: string, amount: number): ItemAction[] =>
    state.wallets.map((w) => ({
      key: `lunasi-${w.id}`,
      label: `Lunasi dari ${w.name}`,
      confirm: `Catat pembayaran ${formatRp(amount)} ke ${name} dari ${w.name}?`,
      onPress: () => {
        settleSupplierPayable(id, amount, w.id);
        notify(`Utang ke ${name} dilunasi dari ${w.name}`, 'success', 'saved');
      },
    }));

  const handlePrintFinancialReport = async () => {
    const unitTitle =
      unitFilter === 'all'
        ? 'Gabungan Seluruh Unit'
        : state.units.find((u) => u.id === unitFilter)?.name || unitFilter;
    // Laporan cetak selalu memakai tema terang, apa pun tema layar.
    const ink = getThemePalette('kmh_light');
    const html = `<!doctype html>
      <html lang="id">
        <head>
          <meta charset="utf-8" />
          <style>
            body { font-family: Arial, sans-serif; padding: 24px; color: ${ink.textPrimary}; }
            h1 { font-size: 20px; margin-bottom: 4px; }
            h2 { font-size: 16px; margin-top: 20px; border-bottom: 2px solid ${ink.primary}; padding-bottom: 4px; }
            table { width: 100%; border-collapse: collapse; margin-top: 8px; }
            td, th { border: 1px solid ${ink.border}; padding: 8px; text-align: left; }
            .num { text-align: right; font-weight: bold; }
          </style>
        </head>
        <body>
          <h1>Laporan Keuangan Usaha (sesuai SAK EMKM) — ${state.businessName}</h1>
          <p>Lingkup Unit: <strong>${unitTitle}</strong> | Periode: <strong>${periodLabel}</strong> | Dicetak: ${new Date().toLocaleString('id-ID')}</p>
          <h2>1. Laporan Laba Rugi</h2>
          <table>
            <tr><td>Pendapatan Usaha Bersih (Omzet)</td><td class="num">${formatRp(report.netRevenue)}</td></tr>
            <tr><td>Dikurangi: Modal Barang Terjual (HPP) dan Bahan Susut</td><td class="num">(${formatRp(report.totalCogsHpp)})</td></tr>
            <tr><td><strong>Laba Kotor</strong></td><td class="num">${formatRp(report.grossProfit)}</td></tr>
            <tr><td>Ditambah: Pendapatan Lain</td><td class="num">${formatRp(report.otherIncome)}</td></tr>
            <tr><td>Dikurangi: Bagi Hasil Petugas / Mitra</td><td class="num">(${formatRp(report.operatorShareExpense)})</td></tr>
            ${report.staffAllowanceCost > 0 ? `<tr><td>Dikurangi: Jatah Gratis Karyawan (modal barang)</td><td class="num">(${formatRp(report.staffAllowanceCost)})</td></tr>` : ''}
            <tr><td>Dikurangi: Beban Operasional</td><td class="num">(${formatRp(report.operatingExpenses)})</td></tr>
            <tr><td>Dikurangi: Beban Penyusutan Peralatan</td><td class="num">(${formatRp(report.depreciationExpense)})</td></tr>
            <tr><td><strong>Laba / Rugi dari Kegiatan Usaha</strong></td><td class="num">${formatRp(report.operatingProfit)}</td></tr>
            <tr><td>Dikurangi: Bunga Pinjaman</td><td class="num">(${formatRp(report.interestExpense)})</td></tr>
            <tr><td>Ditambah: Hibah dan Bantuan (di luar usaha)</td><td class="num">${formatRp(report.grantIncome)}</td></tr>
            <tr><td><strong>LABA / RUGI BERSIH</strong></td><td class="num">${formatRp(report.netProfit)}</td></tr>
          </table>
          <h2>2. Laporan Posisi Keuangan (Neraca Sederhana)</h2>
          <table>
            <tr><td>Total Saldo Kas &amp; Bank</td><td class="num">${formatRp(report.totalCashAndBank)}</td></tr>
            <tr><td>Piutang Pelanggan (Belum Lunas)</td><td class="num">${formatRp(report.totalReceivablesPo)}</td></tr>
            ${report.operatorShareReceivable > 0 ? `<tr><td>Kelebihan Bayar Bagi Hasil Petugas</td><td class="num">${formatRp(report.operatorShareReceivable)}</td></tr>` : ''}
            <tr><td>Nilai Persediaan Bahan &amp; Barang Jadi</td><td class="num">${formatRp(report.totalInventoryValue)}</td></tr>
            <tr><td>Sewa dan Biaya Dibayar di Muka</td><td class="num">${formatRp(report.prepaidExpenses)}</td></tr>
            <tr><td>Nilai Buku Peralatan Usaha (setelah penyusutan)</td><td class="num">${formatRp(report.equipmentAssetValue)}</td></tr>
            <tr><td><strong>TOTAL ASET</strong></td><td class="num">${formatRp(report.totalAssets)}</td></tr>
            <tr><td>Utang ke Pemasok dan Penitip</td><td class="num">${formatRp(report.totalPayablesSupplier)}</td></tr>
            <tr><td>Utang Bagi Hasil Petugas</td><td class="num">${formatRp(report.totalOperatorSharePayable)}</td></tr>
            <tr><td>Uang Muka Pesanan (belum diserahkan)</td><td class="num">${formatRp(report.customerDeposits)}</td></tr>
            <tr><td>Sisa Pokok Pinjaman</td><td class="num">${formatRp(report.loanPayable)}</td></tr>
            <tr><td><strong>TOTAL KEWAJIBAN</strong></td><td class="num">${formatRp(report.totalLiabilities)}</td></tr>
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

      <View style={styles.wrapRow} accessibilityRole="tablist">
        {[
          { id: 'laba_rugi', label: 'Laba Rugi & Neraca' },
          { id: 'arus_kas', label: 'Arus Kas & Dompet' },
          { id: 'buku_kas', label: 'Uang Masuk/Keluar' },
          { id: 'utang_piutang', label: 'Utang, Piutang, dan Bagi Hasil' },
        ].map((t) => (
          <A11yButton
            key={t.id}
            compact
            variant="secondary"
            role="tab"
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
                role="radio"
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
                role="radio"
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
              Ringkasan Laba Bersih Usaha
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
                Catatan: sebagian barang yang terjual belum punya modal (tercatat Rp 0). Isi resep atau modal per barang di tab Produk supaya laba lebih tepat.
              </A11yText>
            ) : null}
          </A11yCard>
          <A11yButton
            variant="outline"
            label="Bantu Hitung: Gaji, Harga, dan Bagi Hasil Acara"
            onPress={() => router.push('/bantu-hitung')}
            style={{ marginBottom: 12 }}
          />

          <A11yCard>
            <A11yText variant="section" isHeader style={{ marginBottom: 4 }}>
              Untung Rugi
            </A11yText>
            <A11yText variant="caption" color={palette.textSecondary} style={{ marginBottom: 8 }}>
              Ketuk baris bertanda panah untuk melihat catatan yang membentuk angkanya.
            </A11yText>
            <LedgerRow label="Pendapatan Kotor" value={formatRp(report.grossRevenue)} onOpen={() => openDetail('grossRevenue', 'Pendapatan Kotor')} />
            <LedgerRow label="Potongan Diskon" value={`- ${formatRp(report.totalDiscounts)}`} onOpen={() => openDetail('totalDiscounts', 'Potongan Diskon')} />
            {report.discountsByLabel.map((d) => (
              <LedgerRow key={d.label} label={`Termasuk ${d.label}`} value={formatRp(d.amount)} />
            ))}
            {report.staffPriceDiscounts > 0 ? (
              <LedgerRow
                label="Termasuk potongan harga karyawan"
                value={formatRp(report.staffPriceDiscounts)}
              />
            ) : null}
            <LedgerRow
              label="Pendapatan Usaha Bersih (Omzet)"
              value={formatRp(report.netRevenue)}
              bold
            />
            <LedgerRow
              label="Modal Barang Terjual (HPP)"
              value={`- ${formatRp(report.soldItemsHpp)}`}
              onOpen={() => openDetail('soldItemsHpp', 'Modal Barang Terjual')}
            />
            <LedgerRow
              label={
                report.wasteMaterialCost >= 0
                  ? 'Selisih Hitung Stok (Rusak atau Susut)'
                  : 'Selisih Hitung Stok (Lebih)'
              }
              value={
                report.wasteMaterialCost >= 0
                  ? `- ${formatRp(report.wasteMaterialCost)}`
                  : `+ ${formatRp(-report.wasteMaterialCost)}`
              }
              onOpen={() => openDetail('wasteMaterialCost', 'Selisih Hitung Stok')}
            />
            <LedgerRow
              label="Laba Kotor"
              value={formatRp(report.grossProfit)}
              bold
            />
            {report.otherIncome > 0 ? (
              <LedgerRow label="Pendapatan Lain (di luar kasir)" value={formatRp(report.otherIncome)} onOpen={() => openDetail('otherIncome', 'Pendapatan Lain')} />
            ) : null}
            <LedgerRow
              label="Hak Bagi Hasil Petugas / Mitra"
              value={`- ${formatRp(report.operatorShareExpense)}`}
              onOpen={() => openDetail('operatorShareExpense', 'Hak Bagi Hasil Petugas')}
            />
            {report.staffAllowanceCost > 0 ? (
              <LedgerRow
                label="Jatah Gratis Karyawan (modal barangnya)"
                value={`- ${formatRp(report.staffAllowanceCost)}`}
                onOpen={() => openDetail('staffAllowanceCost', 'Jatah Gratis Karyawan')}
              />
            ) : null}
            <LedgerRow
              label="Beban Operasional (Sewa, Transport, Listrik)"
              value={`- ${formatRp(report.operatingExpenses)}`}
              onOpen={() => openDetail('operatingExpenses', 'Beban Operasional')}
            />
            <LedgerRow
              label="Beban Penyusutan Peralatan"
              value={`- ${formatRp(report.depreciationExpense)}`}
              onOpen={() => openDetail('depreciationExpense', 'Beban Penyusutan')}
            />
            {report.interestExpense > 0 || report.grantIncome > 0 ? (
              <>
                <LedgerRow label="Laba / Rugi dari Kegiatan Usaha" value={formatRp(report.operatingProfit)} bold />
                {report.interestExpense > 0 ? (
                  <LedgerRow label="Bunga Pinjaman" value={`- ${formatRp(report.interestExpense)}`} onOpen={() => openDetail('interestExpense', 'Bunga Pinjaman')} />
                ) : null}
                {report.grantIncome > 0 ? (
                  <LedgerRow label="Hibah dan Bantuan (di luar usaha)" value={`+ ${formatRp(report.grantIncome)}`} onOpen={() => openDetail('grantIncome', 'Hibah dan Bantuan')} />
                ) : null}
              </>
            ) : null}
            <LedgerRow
              label="Laba / Rugi Bersih"
              value={formatRp(report.netProfit)}
              bold
            />
            {partialDays !== null ? (
              <A11yText variant="caption" color={palette.textSecondary} style={{ marginTop: 6 }}>
                Bulan ini baru berjalan {partialDays} hari. Biaya bulanan yang sudah dibayar, seperti gaji dan sewa, tercatat
                penuh, sedangkan penjualannya baru {partialDays} hari. Laba bisa terlihat kecil atau minus sampai akhir bulan.
                Pilih 30 Hari untuk gambaran sebulan penuh.
              </A11yText>
            ) : null}
            {report.grantIncome > 0 ? (
              <A11yText variant="caption" color={palette.textSecondary} style={{ marginTop: 6 }}>
                Untuk menilai sehat tidaknya usaha, lihat Laba dari Kegiatan Usaha. Hibah tidak datang setiap bulan.
              </A11yText>
            ) : null}
            {report.sharedOperatingExpenses > 0 ? (
              <A11yText variant="caption" color={palette.textSecondary} style={{ marginTop: 6 }}>
                Belum termasuk biaya bersama semua unit {formatRp(report.sharedOperatingExpenses)}{' '}
                (lihat filter Semua Unit).
              </A11yText>
            ) : null}
          </A11yCard>

          {/* Hanya bila ada lebih dari satu tempat: untuk satu tempat, angka ini sama dengan laporan di atas tanpa biaya umum, dan mudah dikira untung. */}
          {byPlace.rows.length > 1 ? (
            <A11yCard>
              <A11yText variant="section" isHeader style={{ marginBottom: 4 }}>
                Laba per Tempat
              </A11yText>
              <A11yText variant="caption" color={palette.textSecondary} style={{ marginBottom: 8 }}>
                Periode {periodLabel}. Laba tiap outlet atau acara: penjualan dikurangi modal barang, bagi hasil, dan biaya
                yang ditandai untuk tempat itu.
              </A11yText>
              {byPlace.rows.map((r) => (
                <View key={r.name} accessible style={{ paddingVertical: 6, borderBottomWidth: 1, borderColor: palette.border }}>
                  <A11yText bold>
                    {r.name}, {r.kind === 'lokasi' ? 'lokasi tetap' : 'acara'}
                  </A11yText>
                  <A11yText>
                    Penjualan {formatRp(r.netRevenue)} dari {r.salesCount} nota. Biaya tempat {formatRp(r.costTotal + r.wasteCost)}.{' '}
                    {r.profit >= 0 ? `Laba tempat ${formatRp(r.profit)}` : `Rugi tempat ${formatRp(-r.profit)}`}
                    {byPlace.untaggedCosts > 0 ? ', sebelum biaya umum.' : '.'}
                  </A11yText>
                </View>
              ))}
              {byPlace.untaggedCosts > 0 ? (
                <A11yText style={{ marginTop: 8 }}>
                  Biaya umum yang tidak ditandai untuk satu tempat: {formatRp(byPlace.untaggedCosts)}. Biaya ini ditanggung
                  bersama semua tempat dan sudah masuk Untung Rugi di atas.
                </A11yText>
              ) : null}
            </A11yCard>
          ) : null}

          {/* Produk terlaris dan pilihan terjual, dengan periode dan unit yang sama seperti Untung Rugi. */}
          {soldProducts.products.length > 0 ? (
            <A11yCard>
              <A11yText variant="section" isHeader style={{ marginBottom: 4 }}>
                Produk Terlaris
              </A11yText>
              <A11yText variant="caption" color={palette.textSecondary} style={{ marginBottom: 8 }}>
                {periodLabel}. Laba kotor adalah penjualan bersih dikurangi modal dan bagi hasil, sebelum biaya umum.
              </A11yText>
              <A11yChoice<ProductSort>
                label="Urutkan menurut"
                horizontal
                value={productSort}
                onChange={setProductSort}
                options={[
                  { value: 'penjualan', label: 'Penjualan' },
                  { value: 'jumlah', label: 'Jumlah terjual' },
                  { value: 'laba', label: 'Laba kotor' },
                ]}
              />
              {(showAllProducts ? soldProducts.products : soldProducts.products.slice(0, 10)).map((r, i) => (
                <A11yText key={r.itemId} style={{ marginBottom: 6 }}>
                  {i + 1}. {r.name}: {formatAngka(r.quantity)} {r.unitLabel}, penjualan {formatRp(r.netSales)}, laba kotor{' '}
                  {formatRp(r.grossProfit)}
                  {r.freeQuantity > 0 ? `, ditambah ${formatAngka(r.freeQuantity)} jatah gratis karyawan` : ''}.
                </A11yText>
              ))}
              {soldProducts.products.length > 10 ? (
                <A11yButton
                  compact
                  variant="outline"
                  label={showAllProducts ? 'Tampilkan 10 Teratas Saja' : `Tampilkan Semua ${soldProducts.products.length} Produk`}
                  onPress={() => setShowAllProducts((v) => !v)}
                />
              ) : null}
              {soldProducts.options.length > 0 ? (
                <>
                  <A11yText variant="subheading" isHeader style={{ marginTop: 12, marginBottom: 6 }}>
                    Pilihan yang Terjual
                  </A11yText>
                  {soldProducts.options.slice(0, 15).map((o) => (
                    <A11yText key={`${o.itemName}|${o.group}|${o.name}`} style={{ marginBottom: 4 }}>
                      {o.itemName}, {o.group} {o.name}: {formatAngka(o.quantity)} kali
                      {o.extraSales ? `, tambahan penjualan ${formatRp(o.extraSales)}` : ''}.
                    </A11yText>
                  ))}
                </>
              ) : null}
            </A11yCard>
          ) : null}

          <A11yCard>
            <A11yText variant="section" isHeader style={{ marginBottom: 4 }}>
              Harta, Utang, dan Modal (Neraca)
            </A11yText>
            <A11yText variant="caption" color={palette.textSecondary} style={{ marginBottom: 8 }}>
              Posisi per hari ini, gabungan semua unit (tidak terpengaruh filter periode & unit).
            </A11yText>
            <LedgerRow
              label="Saldo Kas Tunai, QRIS & Bank Usaha"
              value={formatRp(report.totalCashAndBank)}
            />
            <LedgerRow
              label="Piutang Pelanggan (Belum Lunas)"
              value={formatRp(report.totalReceivablesPo)}
            />
            {report.operatorShareReceivable > 0 ? (
              <LedgerRow
                label="Kelebihan Bayar Bagi Hasil (ditagih ke petugas)"
                value={formatRp(report.operatorShareReceivable)}
              />
            ) : null}
            <LedgerRow
              label="Nilai Persediaan Bahan & Barang Gudang"
              value={formatRp(report.totalInventoryValue)}
            />
            {report.prepaidExpenses > 0 ? (
              <LedgerRow label="Sewa dan Biaya Dibayar di Muka" value={formatRp(report.prepaidExpenses)} />
            ) : null}
            <LedgerRow
              label="Nilai Buku Peralatan Usaha (setelah penyusutan)"
              value={formatRp(report.equipmentAssetValue)}
            />
            <LedgerRow label="Total Harta Usaha" value={formatRp(report.totalAssets)} bold />
            <LedgerRow
              label="Utang ke Pemasok dan Penitip"
              value={formatRp(report.totalPayablesSupplier)}
            />
            <LedgerRow
              label="Utang Bagi Hasil Petugas Belum Dicairkan"
              value={formatRp(report.totalOperatorSharePayable)}
            />
            {report.customerDeposits > 0 ? (
              <LedgerRow label="Uang Muka Pesanan (belum diserahkan)" value={formatRp(report.customerDeposits)} />
            ) : null}
            {report.loanPayable > 0 ? (
              <LedgerRow label="Sisa Pokok Pinjaman" value={formatRp(report.loanPayable)} />
            ) : null}
            <LedgerRow label="Total Utang" value={formatRp(report.totalLiabilities)} bold />
            <LedgerRow label="Modal Bersih (Ekuitas)" value={formatRp(report.netEquity)} bold />
            {equity ? (
              <View accessible style={{ marginTop: 8 }}>
                <A11yText variant="caption" color={palette.textSecondary}>
                  Cek rumus modal: modal awal {formatRp(equity.openingEquity)}, ditambah laba {formatRp(equity.profit)}, ditambah
                  setoran {formatRp(equity.ownerIn)}, dikurangi pengambilan {formatRp(equity.ownerOut)}, seharusnya{' '}
                  {formatRp(equity.expected)}.{' '}
                  {Math.abs(equity.difference) <= 1000
                    ? 'Cocok dengan neraca.'
                    : `Selisih ${formatRp(equity.difference)} dengan neraca. Biasanya karena stok atau saldo awal diubah setelah ada transaksi. Periksa Hitung Ulang Stok dan Saldo Awal.`}
                </A11yText>
              </View>
            ) : null}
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
                Saldo Tiap Dompet
              </A11yText>
              <A11yButton
                compact
                variant="outline"
                label="Pindah Saldo"
                onPress={() => {
                  setTransferAmountInput('');
                  setTransferOpen(true);
                }}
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
              Arus Uang Masuk dan Keluar
            </A11yText>
            <LedgerRow
              label="Kas Masuk Aktivitas Operasi (Jualan & Pelunasan)"
              value={`+ ${formatRp(report.cashInOperating)}`}
            />
            <LedgerRow
              label="Kas Keluar Aktivitas Operasi (Belanja Bahan & Biaya)"
              value={`- ${formatRp(report.cashOutOperating - report.customerRefunds)}`}
            />
            {report.customerRefunds > 0 ? (
              <LedgerRow
                label="Uang Dikembalikan ke Pelanggan (Nota atau Pesanan Batal)"
                value={`- ${formatRp(report.customerRefunds)}`}
              />
            ) : null}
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

          {ledgerPage.visible.map((entry) => (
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
                {entry.attachments?.length ? ` • ${entry.attachments.length} foto bukti` : ''}
                {entry.recordedAt ? ` • dicatat ${formatWaktuSingkat(entry.recordedAt)}` : ''}
              </A11yText>
              {entry.isInternalTransfer ? null : (
                <View style={{ flexDirection: 'row', justifyContent: 'flex-end', marginTop: 8 }}>
                  <OptionsButton title={entry.description} actions={entryActions(entry)} />
                </View>
              )}
            </A11yCard>
          ))}
          <ShowMoreButton shown={ledgerPage.visible.length} total={ledgerPage.total} onPress={ledgerPage.more} />
        </>
      ) : null}

      {subTab === 'utang_piutang' ? (
        <>
          <A11yText variant="section" isHeader style={{ marginBottom: 4 }}>
            Pesanan Belum Diserahkan ({openOrders.length})
          </A11yText>
          <A11yText variant="caption" color={palette.textSecondary} style={{ marginBottom: 8 }}>
            Uang muka pesanan masih titipan pelanggan. Penjualan dan modalnya baru dihitung saat ditandai sudah diserahkan.
          </A11yText>
          <A11yButton
            compact
            variant="secondary"
            label="Buka Layar Pesanan"
            accessibilityHint="Pesanan per tanggal ambil, pengingat WhatsApp, dan yang perlu disiapkan"
            onPress={() => router.push('/pesanan')}
            style={{ marginBottom: 8 }}
          />
          {openOrders.length === 0 ? (
            <A11yCard>
              <A11yText>Tidak ada pesanan yang menunggu diserahkan.</A11yText>
            </A11yCard>
          ) : (
            openOrders.map((s) => {
              const deliver: ItemAction = {
                key: 'serahkan',
                label: 'Tandai sudah diserahkan',
                confirm: `Pesanan ${s.invoiceNumber} untuk ${s.customerName || 'pelanggan'} sudah diserahkan? Penjualan ${formatRp(s.totalAmount)} dihitung hari ini dan stok dipotong.`,
                onPress: () => {
                  markSaleDelivered(s.id, s.cashierName || 'Kasir');
                  notify(
                    s.remainingDebt > 0
                      ? `Pesanan diserahkan. Sisa tagihan ${formatRpLisan(s.remainingDebt)} sekarang menjadi piutang`
                      : 'Pesanan diserahkan dan dihitung sebagai penjualan',
                    'success',
                    'saved'
                  );
                },
              };
              const actions = [deliver, ...(s.remainingDebt > 0 ? receivableActions(s) : [])];
              return (
                <A11yCard key={s.id}>
                  <Pressable
                    accessible
                    accessibilityRole="button"
                    accessibilityLabel={`Pesanan ${s.customerName || 'pelanggan'}, nota ${s.invoiceNumber}, total ${formatRpLisan(s.totalAmount)}, uang muka ${formatRpLisan(s.amountPaid)}${s.notes ? `. Catatan: ${s.notes}` : ''}`}
                    accessibilityHint="Ketuk dua kali untuk membuka pilihan"
                    onPress={() => actionSheet.open(`pesanan ${s.invoiceNumber}`, actions)}
                    {...actionProps(actionSheet, `pesanan ${s.invoiceNumber}`, actions)}
                  ><A11yGroup>
                    <A11yText variant="subheading">
                      {s.customerName || 'Pelanggan'} ({s.invoiceNumber})
                    </A11yText>
                    <A11yText variant="body">
                      Total {formatRp(s.totalAmount)}, uang muka {formatRp(s.amountPaid)}
                    </A11yText>
                    {s.notes ? (
                      <A11yText variant="caption" color={palette.textSecondary}>
                        Catatan: {s.notes}
                      </A11yText>
                    ) : null}
                  </A11yGroup></Pressable>
                  <View {...dupHidden} style={{ flexDirection: 'row', justifyContent: 'flex-end', marginTop: 8 }}>
                    <OptionsButton title={`pesanan ${s.invoiceNumber}`} actions={actions} />
                  </View>
                </A11yCard>
              );
            })
          )}

          <A11yText variant="section" isHeader style={{ marginTop: 10, marginBottom: 8 }}>
            Piutang Pelanggan ({unpaidPoSales.length + openingDebts.length})
          </A11yText>
          {unpaidPoSales.length + openingDebts.length === 0 ? (
            <A11yCard>
              <A11yText>Semua piutang pelanggan sudah lunas.</A11yText>
            </A11yCard>
          ) : (
            unpaidPoSales.map((s) => (
              <A11yCard key={s.id}>
                <Pressable
                  accessible
                  accessibilityRole="button"
                  accessibilityLabel={`${s.customerName || 'Pelanggan'}, nota ${s.invoiceNumber}, sisa belum dibayar ${formatRpLisan(s.remainingDebt)}${s.notes ? `. Catatan: ${s.notes}` : ''}`}
                  accessibilityHint="Ketuk dua kali untuk membuka pilihan"
                  onPress={() => actionSheet.open(s.customerName || s.invoiceNumber, receivableActions(s))}
                  {...actionProps(actionSheet, s.customerName || s.invoiceNumber, receivableActions(s))}
                ><A11yGroup>
                <A11yText variant="subheading">
                  {s.customerName || 'Pelanggan'} ({s.invoiceNumber})
                </A11yText>
                <A11yText variant="body" bold color={palette.warnText}>
                  Sisa Belum Dibayar: {formatRp(s.remainingDebt)} (dari total {formatRp(s.totalAmount)})
                </A11yText>
                {s.notes ? (
                  <A11yText variant="caption" color={palette.textSecondary}>
                    Catatan: {s.notes}
                  </A11yText>
                ) : null}
                </A11yGroup></Pressable>
                <View {...dupHidden} style={{ flexDirection: 'row', justifyContent: 'flex-end', marginTop: 8 }}>
                  <OptionsButton title={s.customerName || s.invoiceNumber} actions={receivableActions(s)} />
                </View>
              </A11yCard>
            ))
          )}

          {openingDebts.map((r) => {
            const rem = r.totalAmount - r.paidAmount;
            const acts: ItemAction[] = [
              { w: walletIdOfType(state.wallets, 'tunai'), label: 'Terima pelunasan tunai' },
              { w: walletIdOfType(state.wallets, 'bank'), label: 'Terima pelunasan transfer' },
            ].map((o) => ({
              key: o.label,
              label: o.label,
              confirm: `Catat ${formatRp(rem)} dari ${r.customerName} masuk?`,
              onPress: () => {
                settleOpeningReceivable(r.id, rem, o.w);
                notify(`Piutang ${r.customerName} dicatat lunas`, 'success', 'paid');
              },
            }));
            return (
              <A11yCard key={r.id}>
                <Pressable
                  accessible
                  accessibilityRole="button"
                  accessibilityLabel={`${r.customerName}, piutang lama dari saldo awal, sisa ${formatRpLisan(rem)}`}
                  accessibilityHint="Ketuk dua kali untuk membuka pilihan"
                  onPress={() => actionSheet.open(r.customerName, acts)}
                  {...actionProps(actionSheet, r.customerName, acts)}
                >
                  <A11yText variant="subheading" a11yHidden>
                    {r.customerName} (piutang lama)
                  </A11yText>
                  <A11yText variant="body" bold color={palette.warnText} a11yHidden>
                    Sisa Belum Dibayar: {formatRp(rem)}
                  </A11yText>
                </Pressable>
                <View {...dupHidden} style={{ flexDirection: 'row', justifyContent: 'flex-end', marginTop: 8 }}>
                  <OptionsButton title={r.customerName} actions={acts} />
                </View>
              </A11yCard>
            );
          })}

          {openingDeposits.length > 0 ? (
            <>
              <A11yText variant="section" isHeader style={{ marginTop: 10, marginBottom: 8 }}>
                Uang Muka Lama dari Pelanggan ({openingDeposits.length})
              </A11yText>
              <A11yText variant="caption" color={palette.textSecondary} style={{ marginBottom: 8 }}>
                Uang muka yang diterima sebelum memakai PeKa. Saat barang atau layanannya diserahkan, catat notanya di
                Kasir dengan Bayar Nanti, lalu buka Pilihan pada nota itu dan pilih potong dari uang muka lama.
              </A11yText>
              {openingDeposits.map((d) => (
                <A11yCard key={d.id}>
                  <A11yText bold>{d.customerName}</A11yText>
                  <A11yText>
                    Sisa uang muka {formatRp(d.totalAmount - d.usedAmount)}
                    {d.usedAmount > 0 ? ` dari ${formatRp(d.totalAmount)}` : ''}
                  </A11yText>
                </A11yCard>
              ))}
            </>
          ) : null}

          <A11yText variant="section" isHeader style={{ marginTop: 10, marginBottom: 8 }}>
            Utang Belum Dibayar ({unpaidPayables.length})
          </A11yText>
          {unpaidPayables.length === 0 ? (
            <A11yCard>
              <A11yText>Tidak ada utang yang belum dibayar.</A11yText>
            </A11yCard>
          ) : (
            unpaidPayables.map((p) => {
              const rem = Math.max(0, p.totalAmount - p.paidAmount);
              return (
                <A11yCard key={p.id}>
                  <View
                    accessible
                    accessibilityLabel={`${p.creditorName}, sisa utang ${formatRpLisan(rem)}. ${p.description}`}
                  ><A11yGroup>
                  <A11yText variant="subheading">{p.creditorName}</A11yText>
                  <A11yText variant="body" bold color={palette.dangerText}>
                    Sisa Utang: {formatRp(rem)}
                  </A11yText>
                  <A11yText variant="caption" color={palette.textSecondary}>
                    {p.description}
                    {p.expense ? `, ${labelKategoriKas(p.expense.category)}${p.expense.eventName ? ` untuk ${p.expense.eventName}` : ''}` : ''}
                    {`, sejak ${formatWaktuSingkat(p.createdAt)}`}
                  </A11yText>
                  </A11yGroup></View>
                  <View style={{ flexDirection: 'row', justifyContent: 'flex-end', marginTop: 8 }}>
                    <OptionsButton title={`Utang ke ${p.creditorName}`} actions={payableActions(p.id, p.creditorName, rem)} />
                  </View>
                </A11yCard>
              );
            })
          )}

          <A11yText variant="section" isHeader style={{ marginTop: 10, marginBottom: 8 }}>
            Bagi Hasil Petugas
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
              {cashModalDir === 'out' ? 'Untuk apa uang ini dikeluarkan?' : 'Kategori Transaksi:'}
            </A11yText>
            {catErr ? (
              <A11yText variant="body" bold color={palette.dangerText} style={{ marginBottom: 6 }}>
                {catErr}
              </A11yText>
            ) : null}
            {(cashModalDir === 'out' ? EXPENSE_CATEGORIES : INCOME_CATEGORIES).map((c) => (
              <A11yButton
                key={c.id + c.label}
                compact
                variant="secondary"
                role="radio"
                selected={catChosen && cashCategory === c.id}
                label={c.label}
                onPress={() => {
                  setCatChosen(true);
                  setCatErr('');
                  setCashCategory(c.id);
                  setCashActivity(c.act);
                  // Perbaikan alat biasanya sekali saja; pengguna tetap bisa mengubahnya.
                  setOneOff(c.id === 'perbaikan_alat');
                }}
                style={{ marginBottom: 6 }}
              />
            ))}

            {canBeUnpaid ? (
              <A11ySwitchRow
                label="Belum dibayar (utang)"
                description="Untuk barang atau jasa yang dibayar nanti. Biayanya dicatat sekarang, uangnya keluar saat dilunasi."
                value={cashUnpaid}
                onValueChange={setCashUnpaid}
              />
            ) : null}
            {unpaidOn ? (
              <A11yField
                label="Utang ke siapa (wajib)"
                placeholder="Misal: Toko Listrik Jaya"
                value={cashCreditor}
                onChangeText={setCashCreditor}
              />
            ) : (
            <>
            <A11yText variant="body" bold style={{ marginTop: 8, marginBottom: 6 }}>
              Dompet Kas:
            </A11yText>
            <View style={styles.wrapRow}>
              {[
                ...state.wallets.map((w) => ({ id: w.id, name: w.name })),
                ...(cashModalDir === 'out' && cashActivity === 'operasi' ? [{ id: PERSONAL_WALLET, name: PERSONAL_WALLET_LABEL }] : []),
              ].map((w) => (
                <A11yButton
                  key={w.id}
                  compact
                  variant="outline"
                  role="radio"
                  selected={cashWalletId === w.id}
                  label={w.name}
                  onPress={() => setCashWalletId(w.id)}
                  style={{ marginRight: 6, marginBottom: 6 }}
                />
              ))}
            </View>
            </>
            )}

            {/* Usaha dengan satu unit tidak perlu memilih unit: formulir jadi lebih pendek. */}
            {state.units.length > 1 ? (
            <>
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
                  role="radio"
                  selected={cashUnitId === u.id}
                  label={u.label}
                  onPress={() => setCashUnitId(u.id)}
                  style={{ marginRight: 6, marginBottom: 6 }}
                />
              ))}
            </View>
            </>
            ) : null}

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
                      role="radio"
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

            {cashModalDir === 'out' && cashActivity === 'operasi' && eventNames.length > 0 ? (
              <A11yChoice<string>
                label="Untuk tempat atau acara tertentu?"
                value={cashEventName || 'tidak'}
                onChange={(v) => setCashEventName(v === 'tidak' ? '' : v)}
                options={[
                  { value: 'tidak', label: 'Biaya umum, bukan untuk satu tempat' },
                  ...eventNames.map((n) => ({ value: n, label: `Untuk ${n}` })),
                ]}
              />
            ) : null}
            {cashModalDir === 'out' && catChosen && MAYBE_ONE_OFF.includes(cashCategory) ? (
              <>
                <A11yChoice<string>
                  label="Biaya ini rutin atau sekali saja?"
                  value={oneOff ? 'sekali' : 'rutin'}
                  onChange={(v) => setOneOff(v === 'sekali')}
                  options={[
                    { value: 'rutin', label: 'Rutin, ada setiap bulan' },
                    { value: 'sekali', label: 'Sekali saja, mis. renovasi atau perbaikan' },
                  ]}
                />
                {oneOff ? (
                  <A11yText variant="caption" color={palette.textSecondary} style={{ marginTop: -8, marginBottom: 12 }}>
                    Tetap mengurangi laba bulan ini, tapi tidak dihitung sebagai biaya bulanan di Hitung Biaya Lain, jadi modal penuh produk tidak ikut naik.
                  </A11yText>
                ) : null}
              </>
            ) : null}
            {cashModalDir === 'out' && catChosen && !isOneOff && PREPAYABLE.includes(cashCategory) ? (
              <A11yChoice<string>
                label="Dibayar untuk berapa bulan?"
                horizontal
                value={String(coversMonths)}
                onChange={(v) => setCoversMonths(Number(v))}
                options={[
                  { value: '1', label: '1 bulan' },
                  { value: '3', label: '3 bulan' },
                  { value: '6', label: '6 bulan' },
                  { value: '12', label: '1 tahun' },
                ]}
              />
            ) : null}
            {cashModalDir === 'out' && !isOneOff && PREPAYABLE.includes(cashCategory) && coversMonths > 1 ? (
              <A11yText variant="caption" color={palette.textSecondary} style={{ marginTop: -8, marginBottom: 12 }}>
                Dibebankan rata {coversMonths} bulan, jadi laporan bulan ini tidak terlihat rugi besar. Sisanya tercatat
                sebagai sewa dibayar di muka di neraca.
              </A11yText>
            ) : null}
            {CATEGORY_HELP[cashCategory] ? (
              <A11yText variant="caption" color={palette.textSecondary} style={{ marginBottom: 12 }}>
                {CATEGORY_HELP[cashCategory]}
              </A11yText>
            ) : null}
            {cashCategory === 'cicilan_pinjaman' ? (
              <A11yText variant="body" style={{ marginBottom: 12 }}>
                Sisa pokok pinjaman: {formatRp(report.loanPayable)}
              </A11yText>
            ) : null}
            <A11yField
              label={cashCategory === 'cicilan_pinjaman' ? 'Pokok yang Dibayar (Rupiah)' : 'Nominal Rupiah'}
              keyboardType="numeric"
              placeholder="Contoh: 50000"
              value={cashAmountInput}
              error={amountErr}
              onChangeText={(v) => {
                setCashAmountInput(v);
                setAmountErr('');
              }}
            />
            {cashCategory === 'cicilan_pinjaman' ? (
              <A11yField
                label="Bunga yang Dibayar (Rupiah)"
                keyboardType="numeric"
                placeholder="Contoh: 25000"
                value={interestInput}
                onChangeText={(v) => {
                  setInterestInput(v);
                  setAmountErr('');
                }}
              />
            ) : null}
            <A11yChoice<'0' | '1' | 'lain'>
              label="Tanggal kejadian"
              horizontal
              value={cashDateChoice}
              onChange={setCashDateChoice}
              options={[
                { value: '0', label: 'Hari ini' },
                { value: '1', label: 'Kemarin' },
                { value: 'lain', label: 'Tanggal lain' },
              ]}
            />
            {cashDateChoice === 'lain' ? (
              <A11yField
                label="Tanggal kejadian"
                placeholder="Misal: 03-12-2026"
                keyboardType="numbers-and-punctuation"
                value={cashDateText}
                onChangeText={setCashDateText}
                helperText="Catatan masuk ke laporan tanggal itu. Waktu pencatatan yang sebenarnya tetap disimpan."
              />
            ) : null}
            <A11yField
              label="Keterangan Transaksi"
              placeholder="Contoh: Bensin antar barang"
              value={cashDescInput}
              onChangeText={setCashDescInput}
            />
            <ReceiptPhotosField uris={cashPhotos} onChange={setCashPhotos} />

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
              Pindah Saldo Antar Dompet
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
                  role="radio"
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
                  role="radio"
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
                  if (amt <= 0) {
                    notify('Isi nominal yang dipindahkan', 'error');
                    return;
                  }
                  transferBetweenWallets(fromWallet, toWallet, amt, transferNoteInput);
                  setTransferOpen(false);
                  notify('Saldo dompet berhasil dipindahkan', 'success');
                }}
                style={{ flex: 1 }}
              />
            </View>
          </View>
        </A11ySheetBackdrop>
      </Modal>
      <PhotoViewer uris={viewPhotos || []} visible={viewPhotos !== null} onClose={() => setViewPhotos(null)} />
      <ReportDetailSheet detail={detail} unitFilter={unitFilter} period={period} periodLabel={periodLabel} onClose={() => setDetail(null)} />
    </ScrollView>
  );
};

/** Satu baris laporan. Dengan `onOpen`, baris bisa diketuk untuk melihat catatan yang membentuknya. */
const LedgerRow: React.FC<{ label: string; value: string; bold?: boolean; onOpen?: () => void }> = ({
  label,
  value,
  bold = false,
  onOpen,
}) => {
  const { palette } = useAccessibleTheme();
  const content = (
    <>
      <A11yText bold={bold} style={{ flex: 1, paddingRight: 8 }} a11yHidden>
        {label}
      </A11yText>
      <A11yText bold={bold} a11yHidden>
        {value}
        {onOpen ? ' ›' : ''}
      </A11yText>
    </>
  );
  if (onOpen) {
    return (
      <Pressable
        accessible
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${value}`}
        accessibilityHint="Ketuk dua kali untuk melihat catatannya"
        onPress={onOpen}
        style={({ pressed }) => [styles.ledgerRow, { borderBottomColor: palette.border, opacity: pressed ? 0.7 : 1 }]}
      >
        {content}
      </Pressable>
    );
  }
  return (
    <View accessible={true} accessibilityLabel={`${label}: ${value}`} style={[styles.ledgerRow, { borderBottomColor: palette.border }]}>
      {content}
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
  modalSheet: {
    maxHeight: '88%',
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    borderTopWidth: 2,
    padding: 18,
  },
});
