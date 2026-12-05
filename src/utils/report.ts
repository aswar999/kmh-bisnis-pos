import { CashCategory, CashFlowActivity, CashLedgerEntry, FixedAsset, KmhAppState } from '../types/models';
import { bookValue, depreciationInPeriod, expenseInPeriod, expenseLedger, isActiveSale, prepaidRemaining } from './accounting';
import { resolveMenuItemHppAndRecommendation } from './formatters';
import { isDelivered, recognitionDate } from './ledgerOps';
import { saleLineDiscounts } from './promo';

/** Sisa uang muka pelanggan dari saldo awal yang belum dipakai: masih utang ke pelanggan. */
export function openingDepositRemaining(state: Pick<KmhAppState, 'openingDeposits'>): number {
  return (state.openingDeposits || []).reduce((acc, d) => acc + Math.max(0, d.totalAmount - d.usedAmount), 0);
}

/** Rentang waktu laporan. `from`/`to` ISO; kosong = tanpa batas. */
export interface ReportPeriod {
  from?: string;
  to?: string;
}

/**
 * Uang keluar yang bukan beban operasional: belanja bahan (jadi persediaan/HPP), bagi hasil per nota
 * (sudah diakui per nota), pelunasan utang, beli aset, pindah dompet, pengembalian nota batal
 * (penjualannya sudah dikeluarkan dari omzet), dan bunga (dilaporkan terpisah sebagai beban keuangan).
 */
const NON_EXPENSE_CATEGORIES = new Set<CashCategory>([
  'penjualan_kasir',
  'pelunasan_piutang',
  'belanja_bahan_baku',
  'bagi_hasil_anggota',
  'pembayaran_utang_supplier',
  'pembelian_alat_aset',
  'transfer_antar_dompet',
  'bunga_pinjaman',
]);

/** Uang keluar kategori ini dihitung sebagai biaya usaha (bukan belanja persediaan, bagi hasil per nota, dan sejenisnya). */
export function isExpenseCategory(category: CashCategory): boolean {
  return !NON_EXPENSE_CATEGORIES.has(category);
}

export function inPeriod(iso: string, period?: ReportPeriod): boolean {
  if (!period) return true;
  if (period.from && iso < period.from) return false;
  if (period.to && iso >= period.to) return false;
  return true;
}

export interface SakReportSummary {
  grossRevenue: number;
  totalDiscounts: number;
  /** Bagian dari totalDiscounts: selisih harga karyawan dari harga biasa. */
  staffPriceDiscounts: number;
  /** Bagian dari totalDiscounts: potongan per nama promo atau diskon (tanpa harga karyawan). */
  discountsByLabel: { label: string; amount: number }[];
  /** Modal jatah gratis karyawan: biaya karyawan, bukan penjualan dan bukan HPP. */
  staffAllowanceCost: number;
  netRevenue: number;
  soldItemsHpp: number;
  wasteMaterialCost: number;
  totalCogsHpp: number;
  hasEstimatedOrUnsetHpp: boolean;
  grossProfit: number;
  /** Pemasukan di luar kasir: bunga, jasa titip, kelebihan kas laci. */
  otherIncome: number;
  /** Laba dari kegiatan usaha, sebelum bunga pinjaman dan hibah. */
  operatingProfit: number;
  /** Bunga pinjaman (beban keuangan). */
  interestExpense: number;
  /** Hibah atau bantuan yang tidak perlu dikembalikan: pendapatan di luar usaha. */
  grantIncome: number;
  operatorShareExpense: number;
  operatingExpenses: number;
  depreciationExpense: number; // penyusutan aset tetap dalam periode
  sharedOperatingExpenses: number; // biaya "semua unit" yang tidak dibebankan ke unit terfilter
  netProfit: number;
  // Arus Kas 3 Aktivitas
  cashInOperating: number;
  cashOutOperating: number;
  /** Bagian dari kas keluar operasi: uang yang dikembalikan ke pelanggan karena nota atau pesanan dibatalkan. */
  customerRefunds: number;
  netCashOperating: number;
  cashOutInvesting: number;
  cashInFinancing: number;
  cashOutFinancing: number;
  // Posisi Keuangan (Neraca Sederhana)
  totalCashAndBank: number;
  totalReceivablesPo: number;
  totalInventoryValue: number;
  /** Sisa biaya dibayar di muka (mis. sewa setahun) yang belum menjadi beban. */
  prepaidExpenses: number;
  equipmentAssetValue: number;
  totalAssets: number;
  totalPayablesSupplier: number;
  totalOperatorSharePayable: number;
  /** Bagi hasil yang sudah dibayar melebihi haknya (mis. notanya dibatalkan sesudah dicairkan): piutang ke petugas. */
  operatorShareReceivable: number;
  /** Uang muka pesanan yang barang/jasanya belum diserahkan (utang ke pelanggan). */
  customerDeposits: number;
  /** Sisa pokok pinjaman yang belum dibayar. */
  loanPayable: number;
  totalLiabilities: number;
  netEquity: number;
}

/**
 * Laporan keuangan sesuai SAK EMKM (laba rugi, arus kas, neraca). Fungsi murni supaya bisa diuji.
 * walletBalances: saldo tiap dompet saat ini.
 */
export function computeSakReportFor(
  state: KmhAppState,
  walletBalances: Record<string, number>,
  unitFilter: string,
  period?: ReportPeriod,
  /** Waktu "sekarang" untuk biaya bertahap dan penyusutan. Bawaan: jam HP. */
  nowIso: string = new Date().toISOString()
): SakReportSummary {
  const isAll = !unitFilter || unitFilter === 'all';
  // Saat difilter per unit, hanya entri milik unit itu yang dihitung. Entri "semua unit"
  // (biaya bersama) dilaporkan terpisah agar jumlah laporan per unit tidak melebihi total.
  const ledgerMatchesUnit = (unitId: string) => isAll || unitId === unitFilter;

  let grossRevenue = 0;
  let totalDiscounts = 0;
  let staffPriceDiscounts = 0;
  const discountByLabel = new Map<string, number>();
  let staffAllowanceCost = 0;
  let soldItemsHpp = 0;
  let operatorShareExpense = 0;
  let hasEstimatedOrUnsetHpp = false;

  state.sales
    .filter((sale) => isActiveSale(sale) && isDelivered(sale) && inPeriod(recognitionDate(sale), period))
    .forEach((sale) => {
      const matchingLines = isAll
        ? sale.lines
        : sale.lines.filter((l) => l.unitId === unitFilter);
      if (matchingLines.length === 0) return;

      matchingLines.forEach((l) => {
        if (l.staffFree) {
          // Jatah gratis karyawan: bukan penjualan; modalnya biaya karyawan.
          staffAllowanceCost += l.totalHpp;
          return;
        }
        const list = l.listPrice && l.listPrice > l.unitPrice ? l.listPrice : l.unitPrice;
        grossRevenue += list * l.quantity;
        staffPriceDiscounts += (list - l.unitPrice) * l.quantity;
        soldItemsHpp += l.totalHpp;
      });
      if (sale.discountAmount > 0) {
        const shares = saleLineDiscounts(sale);
        const part = sale.lines.reduce((acc, l, i) => acc + (matchingLines.includes(l) ? shares[i] : 0), 0);
        if (part > 0) {
          totalDiscounts += part;
          const label = sale.discountLabel?.trim() || 'Diskon tanpa nama';
          discountByLabel.set(label, (discountByLabel.get(label) || 0) + part);
        }
      }
      operatorShareExpense += matchingLines.reduce((acc, l) => acc + l.operatorShareAmount, 0);
      if (matchingLines.some((l) => !l.hppKnown)) {
        hasEstimatedOrUnsetHpp = true;
      }
    });

  // Selisih hitung ulang stok: kekurangan (rusak/hilang) menambah HPP, kelebihan menguranginya.
  const wasteMaterialCost = state.stockMutations
    .filter((m) => {
      if (m.mutationType !== 'stok_opname_waste' || m.quantityRecipeUnit === 0) return false;
      if (!inPeriod(m.createdAt, period)) return false;
      if (isAll) return true;
      if (m.catalogItemId) return state.catalog.find((x) => x.id === m.catalogItemId)?.unitId === unitFilter;
      const mat = state.materials.find((x) => x.id === m.rawMaterialId);
      return mat?.unitId === unitFilter;
    })
    .reduce(
      (acc, m) => acc + (m.quantityRecipeUnit < 0 ? m.totalCostImpact : -m.totalCostImpact),
      0
    );

  totalDiscounts += staffPriceDiscounts;
  const netRevenue = Math.max(0, grossRevenue - totalDiscounts);
  const totalCogsHpp = soldItemsHpp + wasteMaterialCost;
  const grossProfit = netRevenue - totalCogsHpp;

  // Tidak dihitung sebagai beban: belanja bahan (sudah jadi persediaan/HPP), bagi hasil
  // (sudah diakui per nota), pelunasan utang, beli aset, dan pindah dompet.
  const nonDoubleCountCategories = NON_EXPENSE_CATEGORIES;

  const periodEnd = period?.to && period.to < nowIso ? period.to : nowIso;
  const expenseEntries = expenseLedger(state).filter(
    (c) =>
      c.direction === 'out' &&
      c.activity === 'operasi' &&
      !c.isInternalTransfer &&
      !nonDoubleCountCategories.has(c.category)
  );
  const expenseOf = (c: CashLedgerEntry) => expenseInPeriod(c, period?.from, periodEnd);
  // Pencairan bagi hasil acara yang dibatalkan mengurangi beban kembali.
  const cancelledPayouts = state.cashLedger
    .filter(
      (c) =>
        c.direction === 'in' &&
        c.category === 'bagi_hasil_acara' &&
        ledgerMatchesUnit(c.unitId) &&
        inPeriod(c.createdAt, period)
    )
    .reduce((acc, c) => acc + c.amount, 0);
  const operatingExpenses =
    expenseEntries.filter((c) => ledgerMatchesUnit(c.unitId)).reduce((acc, c) => acc + expenseOf(c), 0) -
    cancelledPayouts;
  const sharedOperatingExpenses = isAll
    ? 0
    : expenseEntries.filter((c) => c.unitId === 'all').reduce((acc, c) => acc + expenseOf(c), 0) -
      state.cashLedger
        .filter((c) => c.direction === 'in' && c.category === 'bagi_hasil_acara' && c.unitId === 'all' && inPeriod(c.createdAt, period))
        .reduce((acc, c) => acc + c.amount, 0);

  // 3. Pendapatan lain (di luar kasir), mis. bunga bank, jasa titip, kelebihan kas laci
  const otherIncome = state.cashLedger
    .filter(
      (c) =>
        c.direction === 'in' &&
        c.activity === 'operasi' &&
        !c.isInternalTransfer &&
        c.category !== 'penjualan_kasir' &&
        c.category !== 'pelunasan_piutang' &&
        c.category !== 'hibah_bantuan' &&
        c.category !== 'bagi_hasil_acara' &&
        ledgerMatchesUnit(c.unitId) &&
        inPeriod(c.createdAt, period)
    )
    .reduce((acc, c) => acc + c.amount, 0);

  // Penyusutan aset tetap (garis lurus) dalam periode laporan.
  const fixedAssets: FixedAsset[] = state.fixedAssets || [];
  const depreciationExpense = fixedAssets
    .filter((a) => ledgerMatchesUnit(a.unitId))
    .reduce((acc, a) => acc + depreciationInPeriod(a, period?.from, periodEnd), 0);

  const operatingProfit =
    grossProfit + otherIncome - operatorShareExpense - operatingExpenses - staffAllowanceCost - depreciationExpense;

  // 4. Di luar kegiatan usaha: bunga pinjaman (beban) dan hibah (pendapatan).
  const interestExpense = state.cashLedger
    .filter((c) => c.direction === 'out' && c.category === 'bunga_pinjaman' && ledgerMatchesUnit(c.unitId))
    .reduce((acc, c) => acc + expenseOf(c), 0);
  const grantIncome = state.cashLedger
    .filter(
      (c) =>
        c.direction === 'in' &&
        c.category === 'hibah_bantuan' &&
        ledgerMatchesUnit(c.unitId) &&
        inPeriod(c.createdAt, period)
    )
    .reduce((acc, c) => acc + c.amount, 0);

  const netProfit = operatingProfit - interestExpense + grantIncome;

  // Arus Kas 3 Aktivitas (uang riil masuk/keluar dalam periode)
  const filteredCash = state.cashLedger.filter(
    (c) => !c.isInternalTransfer && ledgerMatchesUnit(c.unitId) && inPeriod(c.createdAt, period)
  );

  const sumCash = (dir: 'in' | 'out', act: CashFlowActivity) =>
    filteredCash
      .filter((c) => c.direction === dir && c.activity === act)
      .reduce((acc, c) => acc + c.amount, 0);

  const cashInOperating = sumCash('in', 'operasi');
  const cashOutOperating = sumCash('out', 'operasi');
  const netCashOperating = cashInOperating - cashOutOperating;
  // Uang keluar berkategori penjualan atau pelunasan hanya muncul dari pembatalan nota (refund).
  const customerRefunds = filteredCash
    .filter((c) => c.direction === 'out' && c.activity === 'operasi' && (c.category === 'penjualan_kasir' || c.category === 'pelunasan_piutang'))
    .reduce((acc, c) => acc + c.amount, 0);
  const cashOutInvesting = sumCash('out', 'investasi');
  const cashInFinancing = sumCash('in', 'pendanaan');
  const cashOutFinancing = sumCash('out', 'pendanaan');

  // Posisi Keuangan (Neraca) = posisi saat ini, selalu gabungan semua unit.
  const totalCashAndBank = Object.values(walletBalances).reduce((a, b) => a + b, 0);
  const totalReceivablesPo =
    state.sales.filter((s) => isActiveSale(s) && isDelivered(s)).reduce((acc, s) => acc + s.remainingDebt, 0) +
    // Piutang dari saldo awal (sebelum memakai PeKa)
    (state.openingReceivables || []).reduce((acc, r) => acc + Math.max(0, r.totalAmount - r.paidAmount), 0);
  // Uang muka pesanan yang belum diserahkan: kewajiban menyerahkan barang/jasa ke pelanggan
  const customerDeposits = state.sales
    .filter((s) => isActiveSale(s) && !isDelivered(s))
    // Uang yang benar-benar masuk: bayar tunai dengan kembalian mencatat uang diterima, bukan uang muka.
    .reduce((acc, s) => acc + Math.min(s.totalAmount, Math.max(0, s.amountPaid - (s.changeAmount || 0))), 0) +
    // Uang muka dari saldo awal yang belum dipakai
    openingDepositRemaining(state);
  const equipmentAssetValue =
    state.equipmentAssetValue + fixedAssets.reduce((acc, a) => acc + bookValue(a, nowIso), 0);
  // Racikan hasil produksi ikut dihitung, dengan modal rata-rata produksinya.
  const rawMaterialInventory = state.materials
    .reduce(
      (acc, m) => acc + Math.round((m.stockBasecamp + m.stockBooth) * m.costPerRecipeUnit),
      0
    );
  const finishedGoodsInventory = state.catalog
    .filter((c) => c.kind === 'barang_jadi')
    .reduce((acc, c) => {
      const hpp = resolveMenuItemHppAndRecommendation(
        c,
        state.recipes,
        state.materials
      ).effectiveHpp;
      return acc + c.finishedStock * hpp;
    }, 0);
  const totalInventoryValue = rawMaterialInventory + finishedGoodsInventory;
  // Termasuk biaya beberapa bulan yang belum dibayar: utangnya penuh, bebannya bertahap.
  const prepaidExpenses = expenseLedger(state)
    .filter((c) => c.direction === 'out' && (c.coversMonths || 0) > 1)
    .reduce((acc, c) => acc + prepaidRemaining(c, nowIso), 0);
  // Bagi hasil petugas yang sudah diakui sebagai beban tapi belum dicairkan = utang.
  const totalShareAccrued = state.sales
    .filter((s) => isActiveSale(s) && isDelivered(s))
    .reduce((acc, s) => acc + s.totalOperatorShare, 0);
  const totalSharePaid = state.cashLedger
    .filter((c) => c.direction === 'out' && c.category === 'bagi_hasil_anggota')
    .reduce((acc, c) => acc + c.amount, 0);
  const totalOperatorSharePayable = Math.max(0, totalShareAccrued - totalSharePaid);
  const operatorShareReceivable = Math.max(0, totalSharePaid - totalShareAccrued);
  const totalAssets =
    operatorShareReceivable +
    totalCashAndBank +
    totalReceivablesPo +
    totalInventoryValue +
    prepaidExpenses +
    equipmentAssetValue;

  const totalPayablesSupplier = state.payables.reduce(
    (acc, p) => acc + Math.max(0, p.totalAmount - p.paidAmount),
    0
  );
  // Pinjaman diterima dikurangi pokok yang sudah dibayar. Bunga tidak mengurangi utang.
  const loanReceived = state.cashLedger
    .filter((c) => c.direction === 'in' && c.category === 'pinjaman_masuk')
    .reduce((acc, c) => acc + c.amount, 0);
  const loanRepaid = state.cashLedger
    .filter((c) => c.direction === 'out' && c.category === 'cicilan_pinjaman')
    .reduce((acc, c) => acc + c.amount, 0);
  // Sisa pokok pinjaman dari saldo awal ikut dihitung.
  const loanPayable = Math.max(0, (state.openingBalances?.loan || 0) + loanReceived - loanRepaid);
  const totalLiabilities = totalPayablesSupplier + totalOperatorSharePayable + customerDeposits + loanPayable;
  const netEquity = totalAssets - totalLiabilities;

  return {
    grossRevenue,
    totalDiscounts,
    staffPriceDiscounts,
    discountsByLabel: [...discountByLabel.entries()]
      .map(([label, amount]) => ({ label, amount }))
      .sort((a, b) => b.amount - a.amount),
    staffAllowanceCost,
    netRevenue,
    soldItemsHpp,
    wasteMaterialCost,
    totalCogsHpp,
    hasEstimatedOrUnsetHpp,
    grossProfit,
    otherIncome,
    operatingProfit,
    interestExpense,
    grantIncome,
    operatorShareExpense,
    operatingExpenses,
    depreciationExpense,
    sharedOperatingExpenses,
    netProfit,
    cashInOperating,
    cashOutOperating,
    customerRefunds,
    netCashOperating,
    cashOutInvesting,
    cashInFinancing,
    cashOutFinancing,
    totalCashAndBank,
    totalReceivablesPo,
    totalInventoryValue,
    prepaidExpenses,
    equipmentAssetValue,
    totalAssets,
    totalPayablesSupplier,
    totalOperatorSharePayable,
    operatorShareReceivable,
    customerDeposits,
    loanPayable,
    totalLiabilities,
    netEquity,
  };
}

// ==================== Rincian per baris laporan ====================

export type ReportLineKey =
  | 'grossRevenue'
  | 'totalDiscounts'
  | 'soldItemsHpp'
  | 'wasteMaterialCost'
  | 'operatorShareExpense'
  | 'staffAllowanceCost'
  | 'otherIncome'
  | 'operatingExpenses'
  | 'depreciationExpense'
  | 'interestExpense'
  | 'grantIncome';

export interface ReportDetailRow {
  id: string;
  date: string;
  label: string;
  amount: number;
}

/**
 * Catatan yang membentuk satu angka di Laba Rugi, dengan aturan yang sama persis seperti
 * computeSakReportFor. Jumlah semua baris sama dengan angka di laporan.
 */
export function reportLineDetails(
  state: KmhAppState,
  key: ReportLineKey,
  unitFilter: string,
  period?: ReportPeriod,
  nowIso: string = new Date().toISOString()
): ReportDetailRow[] {
  const isAll = !unitFilter || unitFilter === 'all';
  const ledgerMatchesUnit = (unitId: string) => isAll || unitId === unitFilter;
  const periodEnd = period?.to && period.to < nowIso ? period.to : nowIso;
  const rows: ReportDetailRow[] = [];
  const saleKeys: ReportLineKey[] = ['grossRevenue', 'totalDiscounts', 'soldItemsHpp', 'operatorShareExpense', 'staffAllowanceCost'];

  if (saleKeys.includes(key)) {
    state.sales
      .filter((sale) => isActiveSale(sale) && isDelivered(sale) && inPeriod(recognitionDate(sale), period))
      .forEach((sale) => {
        const lines = isAll ? sale.lines : sale.lines.filter((l) => l.unitId === unitFilter);
        if (lines.length === 0) return;
        let amount = 0;
        lines.forEach((l) => {
          const list = l.listPrice && l.listPrice > l.unitPrice ? l.listPrice : l.unitPrice;
          if (key === 'staffAllowanceCost' && l.staffFree) amount += l.totalHpp;
          if (l.staffFree) return;
          if (key === 'grossRevenue') amount += list * l.quantity;
          if (key === 'totalDiscounts') amount += (list - l.unitPrice) * l.quantity;
          if (key === 'soldItemsHpp') amount += l.totalHpp;
        });
        if (key === 'operatorShareExpense') amount = lines.reduce((acc, l) => acc + l.operatorShareAmount, 0);
        if (key === 'totalDiscounts' && sale.discountAmount > 0) {
          const shares = saleLineDiscounts(sale);
          amount += sale.lines.reduce((acc, l, i) => acc + (lines.includes(l) ? shares[i] : 0), 0);
        }
        if (amount === 0) return;
        const who = sale.customerName ? `, ${sale.customerName}` : sale.staffName ? `, karyawan ${sale.staffName}` : '';
        rows.push({ id: sale.id, date: recognitionDate(sale), label: `Nota ${sale.invoiceNumber}${who}`, amount });
      });
  }

  if (key === 'wasteMaterialCost') {
    state.stockMutations
      .filter((m) => {
        if (m.mutationType !== 'stok_opname_waste' || m.quantityRecipeUnit === 0 || !inPeriod(m.createdAt, period)) return false;
        if (isAll) return true;
        if (m.catalogItemId) return state.catalog.find((x) => x.id === m.catalogItemId)?.unitId === unitFilter;
        return state.materials.find((x) => x.id === m.rawMaterialId)?.unitId === unitFilter;
      })
      .forEach((m) =>
        rows.push({
          id: m.id,
          date: m.createdAt,
          label: `${m.rawMaterialName} ${m.quantityRecipeUnit < 0 ? 'kurang' : 'lebih'} ${Math.abs(m.quantityRecipeUnit)} ${m.recipeUnit}. ${m.note}`,
          amount: m.quantityRecipeUnit < 0 ? m.totalCostImpact : -m.totalCostImpact,
        })
      );
  }

  const ledgerRow = (c: CashLedgerEntry, amount: number): ReportDetailRow => ({ id: c.id, date: c.createdAt, label: c.description, amount });

  if (key === 'operatingExpenses') {
    expenseLedger(state)
      .filter(
        (c) =>
          c.direction === 'out' &&
          c.activity === 'operasi' &&
          !c.isInternalTransfer &&
          !NON_EXPENSE_CATEGORIES.has(c.category) &&
          ledgerMatchesUnit(c.unitId)
      )
      .forEach((c) => {
        const part = expenseInPeriod(c, period?.from, periodEnd);
        if (part !== 0) rows.push(ledgerRow(c, part));
      });
    state.cashLedger
      .filter((c) => c.direction === 'in' && c.category === 'bagi_hasil_acara' && ledgerMatchesUnit(c.unitId) && inPeriod(c.createdAt, period))
      .forEach((c) => rows.push(ledgerRow(c, -c.amount)));
  }

  if (key === 'otherIncome') {
    state.cashLedger
      .filter(
        (c) =>
          c.direction === 'in' &&
          c.activity === 'operasi' &&
          !c.isInternalTransfer &&
          c.category !== 'penjualan_kasir' &&
          c.category !== 'pelunasan_piutang' &&
          c.category !== 'hibah_bantuan' &&
          c.category !== 'bagi_hasil_acara' &&
          ledgerMatchesUnit(c.unitId) &&
          inPeriod(c.createdAt, period)
      )
      .forEach((c) => rows.push(ledgerRow(c, c.amount)));
  }

  if (key === 'interestExpense') {
    state.cashLedger
      .filter((c) => c.direction === 'out' && c.category === 'bunga_pinjaman' && ledgerMatchesUnit(c.unitId))
      .forEach((c) => {
        const part = expenseInPeriod(c, period?.from, periodEnd);
        if (part !== 0) rows.push(ledgerRow(c, part));
      });
  }

  if (key === 'grantIncome') {
    state.cashLedger
      .filter((c) => c.direction === 'in' && c.category === 'hibah_bantuan' && ledgerMatchesUnit(c.unitId) && inPeriod(c.createdAt, period))
      .forEach((c) => rows.push(ledgerRow(c, c.amount)));
  }

  if (key === 'depreciationExpense') {
    (state.fixedAssets || [])
      .filter((a) => ledgerMatchesUnit(a.unitId))
      .forEach((a) => {
        const part = depreciationInPeriod(a, period?.from, periodEnd);
        if (part !== 0) rows.push({ id: a.id, date: a.purchasedAt, label: `Penyusutan ${a.name}`, amount: part });
      });
  }

  return rows.sort((a, b) => (a.date < b.date ? 1 : -1));
}
