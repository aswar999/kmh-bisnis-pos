import { CartLine, CashLedgerEntry, KmhAppState, PaymentMethod, SaleLineRecord, SaleTransaction, StockMutation, lineBaseQty } from '../../types/models';
import { DEFAULT_PLACE } from '../../utils/defaults';
import { formatRp } from '../../utils/formatters';
import { addOptionCosts, deductStockForSale, isDelivered } from '../../utils/ledgerOps';
import { allocateRecipeHpp } from '../../utils/production';
import { saleLineDiscounts, shareBaseAmount } from '../../utils/promo';
import { OpCtx, OpResult } from './types';

export interface CheckoutPayload {
  lines: CartLine[];
  discountAmount: number;
  /** Bagian diskon tiap baris (urutannya sama dengan lines). Kosong = dibagi menurut subtotal. */
  lineDiscounts?: number[];
  discountLabel?: string;
  promoId?: string;
  paymentMethod: PaymentMethod;
  walletId: string;
  amountPaid: number;
  customerName?: string;
  customerPhone?: string;
  staffOperatorId?: string;
  staffName?: string;
  notes?: string;
  cashierName: string;
  eventName: string;
  stockSource: 'booth' | 'basecamp';
  /** Barang atau jasa diserahkan nanti: uang muka jadi utang ke pelanggan, stok belum dipotong. */
  isPreorder?: boolean;
  /** Pesanan: tanggal dan jam ambil atau kirim, serta alamat atau catatan. */
  dueAt?: string;
  dueTime?: string;
  deliveryNote?: string;
  /** Penjualan yang lupa dicatat: tanggal kejadiannya, bila lebih awal dari sekarang. */
  occurredAt?: string;
  /** Shift acara: bahan hanya dari stok stan, tidak diambil dari gudang. */
  strictSource?: boolean;
}

/** Selisih uang tunai masuk - keluar pada dompet laci (jenis "tunai") sejak waktu tertentu. */
export function netDrawerCashSince(s: KmhAppState, sinceIso: string): number {
  const drawerIds = new Set(s.wallets.filter((w) => w.type === 'tunai').map((w) => w.id));
  return s.cashLedger
    .filter((c) => drawerIds.has(c.walletId) && c.createdAt >= sinceIso)
    .reduce((acc, c) => acc + (c.direction === 'in' ? c.amount : -c.amount), 0);
}

/**
 * Menyusun nota dari isi keranjang: diskon per baris, bagi hasil, uang muka, dan status bayar.
 * Belum mengubah state; simpan dengan applyCheckoutSale.
 */
export function buildCheckoutSale(
  state: KmhAppState,
  payload: CheckoutPayload,
  ctx: OpCtx & { invoiceNumber: string }
): SaleTransaction {
  const { nowIso, makeId } = ctx;
  const grossSubtotal = payload.lines.reduce((acc, ln) => acc + ln.unitPrice * ln.quantity, 0);
  // Bagian diskon tiap baris: dari promo yang dipilih, atau dibagi menurut subtotal.
  const givenLines =
    payload.lineDiscounts && payload.lineDiscounts.length === payload.lines.length
      ? payload.lines.map((ln, i) => Math.min(ln.unitPrice * ln.quantity, Math.max(0, Math.round(payload.lineDiscounts![i] || 0))))
      : null;
  const discount = givenLines
    ? givenLines.reduce((a, x) => a + x, 0)
    : Math.min(grossSubtotal, Math.max(0, Math.round(payload.discountAmount || 0)));
  const lineDiscounts =
    givenLines ??
    saleLineDiscounts({ discountAmount: discount, lines: payload.lines.map((ln) => ({ subtotal: ln.unitPrice * ln.quantity })) as SaleLineRecord[] });
  const saleLines: SaleLineRecord[] = payload.lines.map((ln, i) => {
    const subtotal = ln.unitPrice * ln.quantity;
    const totalHpp = ln.hppKnown ? ln.effectiveUnitHpp * ln.quantity : 0;
    // Bagi hasil dari harga normal atau dari uang yang diterima, mengikuti pengaturan usaha.
    const lineDiscount = lineDiscounts[i] || 0;
    const operatorShareAmount = Math.round(
      (shareBaseAmount(subtotal, lineDiscount, state.discountShareBasis) * (ln.operatorSharePercent || 0)) / 100
    );
    return {
      ...ln,
      subtotal,
      totalHpp,
      operatorShareAmount,
      ...(discount > 0 ? { discount: lineDiscount } : {}),
    };
  });

  const subtotal = grossSubtotal;
  const totalAmount = Math.max(0, subtotal - discount);
  const totalHpp = saleLines.reduce((acc, l) => acc + l.totalHpp, 0);
  const hasUnsetHppItems = saleLines.some((l) => !l.hppKnown);
  const totalOperatorShare = saleLines.reduce((acc, l) => acc + l.operatorShareAmount, 0);

  const paidRaw = Math.max(0, Math.round(payload.amountPaid || 0));
  // Dibayar sebagian: bayar nanti, atau pesanan dengan uang muka lewat cara bayar apa pun.
  const isPoDebt = payload.paymentMethod === 'piutang_po' || (!!payload.isPreorder && paidRaw < totalAmount);
  const cashReceivedNet = isPoDebt ? Math.min(paidRaw, totalAmount) : totalAmount;
  const changeAmount = !isPoDebt && paidRaw > totalAmount ? paidRaw - totalAmount : 0;
  const remainingDebt = isPoDebt ? Math.max(0, totalAmount - paidRaw) : 0;
  const paymentStatus = remainingDebt === 0 ? 'lunas' : 'belum_lunas';

  const activeShift = state.shifts.find((s) => s.status === 'open');
  return {
    id: makeId('sal'),
    invoiceNumber: ctx.invoiceNumber,
    createdAt: nowIso,
    shiftId: activeShift?.id,
    stockSource: payload.stockSource,
    eventName: payload.eventName,
    cashierName: payload.cashierName,
    lines: saleLines,
    subtotal,
    discountAmount: discount,
    discountLabel: discount > 0 ? payload.discountLabel?.trim() || undefined : undefined,
    promoId: discount > 0 ? payload.promoId : undefined,
    totalAmount,
    totalHpp,
    hasUnsetHppItems,
    totalOperatorShare,
    paymentMethod: payload.paymentMethod,
    walletId: payload.walletId,
    // PO: yang tercatat dibayar = uang yang benar-benar masuk (tidak melebihi tagihan)
    amountPaid: isPoDebt ? cashReceivedNet : Math.max(paidRaw, totalAmount),
    changeAmount,
    remainingDebt,
    paymentStatus,
    fulfillment: payload.isPreorder ? 'pesanan' : undefined,
    dueAt: payload.isPreorder ? payload.dueAt : undefined,
    dueTime: payload.isPreorder && payload.dueTime ? payload.dueTime : undefined,
    deliveryNote: payload.isPreorder && payload.deliveryNote?.trim() ? payload.deliveryNote.trim() : undefined,
    customerName: payload.customerName?.trim() || undefined,
    customerPhone: payload.customerPhone?.trim() || undefined,
    staffOperatorId: payload.staffOperatorId,
    staffName: payload.staffName,
    notes: payload.notes?.trim() || undefined,
    installments:
      isPoDebt && paidRaw > 0
        ? [
            {
              id: makeId('inst'),
              paidAt: nowIso,
              amount: cashReceivedNet,
              walletId: payload.walletId,
              note: 'Pembayaran awal / DP Pre-Order',
            },
          ]
        : [],
    syncedToSheets: false,
  };
}

/**
 * Menyusun nota beserta waktu pencatatannya. Penjualan yang lupa dicatat (occurredAt lebih awal):
 * nota, uang, dan stok bertanggal kejadian, waktu pencatatan disimpan di recordedAt, dan nota tidak
 * masuk shift yang sedang buka karena uangnya tidak masuk laci hari ini.
 */
export function prepareCheckout(
  state: KmhAppState,
  payload: CheckoutPayload,
  opts: { recordedNow: string; makeId: (prefix: string) => string; invoiceNumber: string }
): { sale: SaleTransaction; ctx: OpCtx } {
  const backdated = payload.occurredAt && payload.occurredAt < opts.recordedNow ? payload.occurredAt : undefined;
  const ctx = { nowIso: backdated || opts.recordedNow, makeId: opts.makeId };
  const built = buildCheckoutSale(state, payload, { ...ctx, invoiceNumber: opts.invoiceNumber });
  return { sale: backdated ? { ...built, shiftId: undefined, recordedAt: opts.recordedNow } : built, ctx };
}

/** Uang yang benar-benar diterima saat nota dibuat. */
function cashReceivedOf(sale: SaleTransaction): number {
  return sale.paymentMethod === 'piutang_po' || sale.remainingDebt > 0 ? sale.amountPaid : sale.totalAmount;
}

/** Simpan nota: potong stok (kecuali pesanan), catat uang masuk per unit, dan modal resep. */
export function applyCheckoutSale(prev: KmhAppState, sale: SaleTransaction, payload: CheckoutPayload, ctx: OpCtx): KmhAppState {
  const { nowIso, makeId } = ctx;
  const isPoDebt = payload.paymentMethod === 'piutang_po';
  const cashReceivedNet = cashReceivedOf(sale);
  // 1. Potong stok barang jadi dan bahan resep. Pesanan baru dipotong saat diserahkan.
  const { recipeCost, optionCosts, ...stock } = payload.isPreorder
    ? { catalog: prev.catalog, materials: prev.materials, stockMutations: prev.stockMutations, recipeCost: null, optionCosts: [] as number[] }
    : deductStockForSale(
        prev,
        sale.lines,
        payload.stockSource,
        { saleId: sale.id, invoiceNumber: sale.invoiceNumber, by: payload.cashierName },
        nowIso,
        makeId,
        { strictSource: payload.strictSource }
      );

  const updatedLedger = [...prev.cashLedger];
  if (cashReceivedNet > 0) {
    // Nota berisi beberapa unit usaha -> uang masuk dipecah per unit secara proporsional,
    // agar Arus Kas per unit benar dan tidak ada entri "semua unit" yang terhitung ganda.
    const unitTotals = new Map<string, number>();
    sale.lines.forEach((l) => unitTotals.set(l.unitId, (unitTotals.get(l.unitId) || 0) + l.subtotal));
    const units = Array.from(unitTotals.entries());
    let allocated = 0;
    units.forEach(([unitId, unitSubtotal], idx) => {
      const isLastUnit = idx === units.length - 1;
      const share = isLastUnit ? cashReceivedNet - allocated : Math.round((cashReceivedNet * unitSubtotal) / Math.max(1, sale.subtotal));
      allocated += share;
      if (share <= 0) return;
      updatedLedger.unshift({
        id: makeId('led'),
        createdAt: nowIso,
        direction: 'in',
        activity: 'operasi',
        category: 'penjualan_kasir',
        unitId,
        walletId: payload.walletId,
        amount: share,
        description: `${payload.isPreorder ? 'Uang muka pesanan' : isPoDebt ? 'Uang muka' : 'Penjualan Kasir'} ${sale.invoiceNumber}`,
        referenceId: sale.id,
        recordedBy: payload.cashierName,
        syncedToSheets: false,
      });
    });
  }

  // Modal resep = nilai bahan yang benar-benar terpotong (racikan stok produksi ikut dihitung).
  let saved = sale;
  if (recipeCost !== null) {
    const lines = addOptionCosts(allocateRecipeHpp(sale.lines, prev.catalog, recipeCost), optionCosts);
    if (lines !== sale.lines) saved = { ...sale, lines, totalHpp: lines.reduce((a, l) => a + l.totalHpp, 0) };
  }

  return {
    ...prev,
    ...stock,
    sales: [saved, ...prev.sales],
    cashLedger: updatedLedger,
  };
}

/** Periksa apakah nota bisa dibatalkan, dan berapa uang yang harus dikembalikan. */
export function checkVoidSale(state: KmhAppState, saleId: string): OpResult & { refunded: number } {
  const target = state.sales.find((x) => x.id === saleId);
  if (!target) return { ok: false, message: 'Nota tidak ditemukan', refunded: 0 };
  if (target.voidedAt) return { ok: false, message: `Nota ${target.invoiceNumber} sudah dibatalkan`, refunded: 0 };
  const refunded = state.cashLedger.filter((c) => c.referenceId === target.id && c.direction === 'in').reduce((acc, c) => acc + c.amount, 0);
  return {
    ok: true,
    refunded,
    message:
      refunded > 0
        ? `Nota ${target.invoiceNumber} dibatalkan. Kembalikan uang pembeli ${formatRp(refunded)}. Stok sudah dikembalikan.`
        : `Nota ${target.invoiceNumber} dibatalkan. Stok sudah dikembalikan.`,
  };
}

/**
 * Membatalkan nota (salah input / pembeli batal / refund penuh):
 * - stok bahan & barang jadi dikembalikan ke lokasi asalnya,
 * - setiap uang yang pernah masuk untuk nota ini dibalik dari dompet yang sama,
 * - nota tetap tersimpan dengan tanda BATAL (jejak audit), tapi tidak dihitung di laporan.
 */
export function applyVoidSale(prev: KmhAppState, saleId: string, reason: string, voidedBy: string | undefined, ctx: OpCtx): KmhAppState {
  const { nowIso, makeId } = ctx;
  const who = voidedBy?.trim() || 'Kasir';
  const why = reason.trim() || 'Dibatalkan';
  const sale = prev.sales.find((x) => x.id === saleId);
  if (!sale || sale.voidedAt) return prev;

  // 1. Kembalikan stok barang jadi (pesanan yang belum diserahkan belum memotong stok)
  const returnMutations: StockMutation[] = [];
  const catalog = prev.catalog.map((cat) => {
    if (cat.kind !== 'barang_jadi' || !isDelivered(sale)) return cat;
    const qty = sale.lines.filter((l) => l.catalogItemId === cat.id).reduce((acc, l) => acc + lineBaseQty(l), 0);
    if (qty <= 0) return cat;
    returnMutations.push({
      id: makeId('mut'),
      createdAt: nowIso,
      rawMaterialId: cat.id,
      rawMaterialName: cat.name,
      catalogItemId: cat.id,
      mutationType: 'batal_penjualan',
      quantityRecipeUnit: qty,
      recipeUnit: cat.unitLabel,
      totalCostImpact: 0,
      location: sale.stockSource,
      note: `Stok kembali, Nota ${sale.invoiceNumber} dibatalkan`,
      recordedBy: who,
      referenceId: sale.id,
    });
    return { ...cat, finishedStock: cat.finishedStock + qty };
  });

  // 2. Kembalikan bahan baku yang dipotong resep (nota lama dicocokkan lewat catatan)
  const usedMutations = prev.stockMutations.filter(
    (m) =>
      m.mutationType === 'pakai_kasir_resep' &&
      (m.referenceId === sale.id || (!m.referenceId && m.note.endsWith(`Nota ${sale.invoiceNumber}`)))
  );
  const materials = prev.materials.map((mat) => {
    const mine = usedMutations.filter((m) => m.rawMaterialId === mat.id);
    if (mine.length === 0) return mat;
    let booth = mat.stockBooth;
    let base = mat.stockBasecamp;
    mine.forEach((m) => {
      const qty = Math.abs(m.quantityRecipeUnit);
      if (m.location === 'basecamp') base += qty;
      else booth += qty;
      returnMutations.push({
        id: makeId('mut'),
        createdAt: nowIso,
        rawMaterialId: mat.id,
        rawMaterialName: mat.name,
        mutationType: 'batal_penjualan',
        quantityRecipeUnit: qty,
        recipeUnit: mat.recipeUnit,
        totalCostImpact: m.totalCostImpact,
        location: m.location,
        note: `Stok kembali, Nota ${sale.invoiceNumber} dibatalkan`,
        recordedBy: who,
        referenceId: sale.id,
      });
    });
    return { ...mat, stockBooth: booth, stockBasecamp: base };
  });

  // 3. Balik semua uang masuk nota ini (penjualan, DP, cicilan) dari dompet yang sama
  const reversals: CashLedgerEntry[] = prev.cashLedger
    .filter((c) => c.referenceId === sale.id && c.direction === 'in')
    .map((c) => ({
      id: makeId('led'),
      createdAt: nowIso,
      direction: 'out' as const,
      activity: c.activity,
      category: c.category,
      unitId: c.unitId,
      walletId: c.walletId,
      amount: c.amount,
      description: `Batal/refund Nota ${sale.invoiceNumber}: ${why}`,
      referenceId: sale.id,
      recordedBy: who,
      syncedToSheets: false,
    }));

  return {
    ...prev,
    catalog,
    materials,
    stockMutations: [...returnMutations, ...prev.stockMutations],
    cashLedger: [...reversals, ...prev.cashLedger],
    sales: prev.sales.map((x) => (x.id === saleId ? { ...x, voidedAt: nowIso, voidReason: why, voidedBy: who, remainingDebt: 0 } : x)),
  };
}

export interface OpenShiftPayload {
  cashierName: string;
  eventName: string;
  openingCash: number;
  stockSource: 'booth' | 'basecamp';
}

/** Buka shift baru. Shift lain yang masih terbuka ditutup otomatis tanpa hitung laci. */
export function applyOpenShift(prev: KmhAppState, p: OpenShiftPayload, ctx: OpCtx): KmhAppState {
  return {
    ...prev,
    shifts: [
      {
        id: ctx.makeId('shf'),
        openedAt: ctx.nowIso,
        cashierName: p.cashierName.trim() || 'Kasir',
        eventName: p.eventName.trim() || DEFAULT_PLACE,
        stockSource: p.stockSource,
        openingCash: Math.max(0, Math.round(p.openingCash || 0)),
        status: 'open',
      },
      ...prev.shifts.map((s) =>
        s.status === 'open'
          ? {
              ...s,
              status: 'closed' as const,
              closedAt: ctx.nowIso,
              expectedClosingCash: s.openingCash + netDrawerCashSince(prev, s.openedAt),
              notes: 'Ditutup otomatis saat shift baru dibuka (laci belum dihitung).',
            }
          : s
      ),
    ],
  };
}

/** Tutup shift: hitung uang yang seharusnya di laci, dan catat selisihnya. */
export function applyCloseShift(prev: KmhAppState, actualClosingCash: number, notes: string | undefined, ctx: OpCtx): KmhAppState {
  const active = prev.shifts.find((s) => s.status === 'open');
  if (!active) return prev;
  // Uang yang seharusnya ada di laci = modal awal + semua uang tunai masuk - keluar
  // selama shift: penjualan tunai, DP tunai, pelunasan piutang tunai, belanja/biaya
  // yang dibayar dari laci, dan pindah saldo dari/ke laci.
  const expected = active.openingCash + netDrawerCashSince(prev, active.openedAt);
  const actual = Math.max(0, Math.round(actualClosingCash || 0));
  const diff = actual - expected;
  const drawer = prev.wallets.find((w) => w.type === 'tunai');
  // Selisih dicatat supaya saldo laci di aplikasi sama dengan uang sebenarnya:
  // kurang menjadi beban, lebih menjadi pendapatan lain.
  const diffEntry: CashLedgerEntry[] =
    diff !== 0 && drawer
      ? [
          {
            id: ctx.makeId('led'),
            createdAt: ctx.nowIso,
            direction: diff > 0 ? 'in' : 'out',
            activity: 'operasi',
            category: 'selisih_kas',
            unitId: 'all',
            walletId: drawer.id,
            amount: Math.abs(diff),
            description: `${diff > 0 ? 'Kelebihan' : 'Kekurangan'} uang laci saat tutup shift ${active.cashierName}`,
            referenceId: active.id,
            recordedBy: active.cashierName,
            syncedToSheets: false,
          },
        ]
      : [];
  return {
    ...prev,
    cashLedger: [...diffEntry, ...prev.cashLedger],
    shifts: prev.shifts.map((s) =>
      s.id === active.id
        ? {
            ...s,
            status: 'closed' as const,
            closedAt: ctx.nowIso,
            expectedClosingCash: expected,
            actualClosingCash: actual,
            differenceCash: actual - expected,
            notes,
          }
        : s
    ),
  };
}

/** Ubah jadwal ambil atau kirim satu pesanan. */
export function applyOrderSchedule(prev: KmhAppState, saleId: string, p: { dueAt: string; dueTime?: string; deliveryNote?: string }): KmhAppState {
  return {
    ...prev,
    sales: prev.sales.map((s) =>
      s.id === saleId ? { ...s, dueAt: p.dueAt, dueTime: p.dueTime || undefined, deliveryNote: p.deliveryNote?.trim() || undefined } : s
    ),
  };
}
