import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilitySettings,
  BusinessUnitType,
  CartLine,
  CatalogItemKind,
  CashCategory,
  CashFlowActivity,
  CashLedgerEntry,
  CatalogMenuItem,
  GoogleSheetsDirectConfig,
  HppMode,
  KmhAppState,
  OverheadSettings,
  PaymentMethod,
  DiscountShareBasis,
  PrinterSettings,
  Promo,
  RawMaterial,
  RecipeSop,
  SaleLineRecord,
  SaleTransaction,
  StockMutation,
  Supplier,
} from '../types/models';
import {
  createCleanProductionState,
  DEFAULT_A11Y_SETTINGS,
  DEFAULT_GOOGLE_SHEETS_CONFIG,
  DEFAULT_PRINTER_SETTINGS,
} from '../data/seedData';
import { createDemoState, DemoScenario } from '../data/demoScenarios';
import { computeSakReportFor, ReportPeriod, SakReportSummary } from '../utils/report';
import { applyMarkDelivered, applyRestockGood, deductStockForSale, isDelivered, RestockGoodPayload, splitByUnit } from '../utils/ledgerOps';
import { nextShopHeader } from '../utils/escpos';
import type { EventDraft, EventShareSettings } from '../utils/eventShare';
import { applyOpeningBalances, OpeningPayload } from '../utils/openingBalances';
import { setFeedbackPrefs } from '../services/sounds';
import {
  loadA11ySettings,
  loadGoogleSheetsConfig,
  loadKmhState,
  loadDeviceCode,
  onStorageMigration,
  loadPrinterSettings,
  saveA11ySettings,
  saveGoogleSheetsConfig,
  saveKmhState,
  savePrinterSettings,
} from '../services/localSqliteStore';
import {
  formatRp,
  makeInvoiceNo,
  nextInvoiceSeq,
  cleanDeviceCode,
  makeUid,
  resolveMenuItemHppAndRecommendation,
} from '../utils/formatters';
import {
  isGoogleTokenExpired,
  syncPullFromGoogleSheetsV4,
  syncPushToGoogleSheetsV4,
} from '../services/googleSheetsDirectSync';
import { actorName, DEFAULT_PLACE } from '../utils/defaults';
import { reconcileStockChange, reconcileStockFull } from '../utils/stockLedger';
import { allocateRecipeHpp, applyProduction, ProductionPayload } from '../utils/production';
import { saleLineDiscounts, shareBaseAmount } from '../utils/promo';

export type { ReportPeriod, SakReportSummary };


interface CheckoutPayload {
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
}

interface RestockPayload {
  rawMaterialId: string;
  packCount: number;
  pricePerPack: number;
  destination: 'basecamp' | 'booth';
  paymentMode: 'lunas_kas' | 'tempo_utang';
  walletId: string;
  supplierName: string;
  fifoNote?: string;
  recordedBy: string;
}

interface KmhContextValue {
  ready: boolean;
  /** Data lama sedang dipindahkan ke format baru saat aplikasi dibuka. */
  preparingData: boolean;
  state: KmhAppState;
  printer: PrinterSettings;
  a11y: AccessibilitySettings;
  sheetsConfig: GoogleSheetsDirectConfig;
  walletBalances: Record<string, number>;
  updatePrinter: (patch: Partial<PrinterSettings>) => void;
  updateA11y: (patch: Partial<AccessibilitySettings>) => void;
  updateSheetsConfig: (patch: Partial<GoogleSheetsDirectConfig>) => void;
  // Kasir Live & Shift
  recordCheckoutSale: (payload: CheckoutPayload) => SaleTransaction;
  voidSale: (saleId: string, reason: string, voidedBy?: string) => { ok: boolean; message: string };
  openNewShift: (cashierName: string, eventName: string, openingCash: number, stockSource: 'booth' | 'basecamp') => void;
  closeActiveShift: (actualClosingCash: number, notes?: string) => void;
  // Supply Chain
  restockRawMaterial: (payload: RestockPayload) => void;
  /** Belanja barang jadi: stok naik, modal rata-rata, uang keluar atau utang. */
  restockFinishedGood: (payload: RestockGoodPayload) => void;
  /** Pesanan diserahkan: pendapatan diakui sekarang dan stok dipotong. */
  markSaleDelivered: (saleId: string, deliveredBy: string) => void;
  transferStockBasecampBooth: (rawMaterialId: string, amountRecipeUnit: number, direction: 'to_booth' | 'to_basecamp') => void;
  recordStockOpnameAdjustment: (rawMaterialId: string, actualBasecampQty: number, actualBoothQty: number, reason: string) => void;
  addRawMaterial: (mat: Omit<RawMaterial, 'id'>) => string;
  addSupplier: (sup: Omit<Supplier, 'id'>) => void;
  // Resep & Katalog Menu (HPP Fleksibel)
  addOrUpdateRecipe: (recipe: RecipeSop) => void;
  updateCatalogItemPricing: (
    itemId: string,
    sellingPrice: number,
    hppMode: HppMode,
    manualHpp: number,
    finishedStock?: number
  ) => void;
  addCatalogMenuItem: (item: Omit<CatalogMenuItem, 'id'>) => void;
  // Buku Kas, Transfer Antar Dompet, Utang & Piutang
  addManualCashEntry: (params: {
    direction: 'in' | 'out';
    activity: CashFlowActivity;
    category: CashCategory;
    unitId: string;
    walletId: string;
    amount: number;
    description: string;
    recordedBy: string;
    usefulLifeMonths?: number; // untuk pembelian alat: masa manfaat (bulan)
    coversMonths?: number; // biaya dibayar di muka (mis. sewa setahun): dibebankan rata per bulan
    oneOff?: boolean; // biaya sekali bayar: tidak dihitung sebagai biaya bulanan di Hitung Biaya Lain
    eventName?: string; // biaya untuk acara tertentu
    attachments?: string[]; // foto bukti transaksi
    occurredAt?: string; // tanggal kejadian bila dicatat mundur (ISO); kosong = sekarang
    unpaid?: { creditorName: string }; // biaya belum dibayar: dicatat sebagai utang, bukan uang keluar
  }) => void;
  /** Menambah atau mengganti foto bukti pada catatan uang yang sudah ada. */
  setEntryAttachments: (entryId: string, attachments: string[]) => void;
  transferBetweenWallets: (fromWalletId: string, toWalletId: string, amount: number, note: string) => void;
  settleCustomerReceivable: (saleId: string, amount: number, walletId: string) => void;
  settleSupplierPayable: (payableId: string, amount: number, walletId: string) => void;
  // Laporan SAK EMKM & Google Sheets Sync
  computeSakReport: (unitFilter: string, period?: ReportPeriod) => SakReportSummary;
  pushSyncToGoogleSheets: () => Promise<{ ok: boolean; message: string }>;
  pullSyncFromGoogleSheets: () => Promise<{ ok: boolean; message: string }>;
  resetDemoOrEmpty: (mode: 'demo' | 'clean', scenario?: DemoScenario) => void;
  // Profil usaha umum (bukan hanya KMH)
  needsSetup: boolean;
  completeBusinessSetup: (businessName: string, mode: 'demo' | 'clean', scenario?: DemoScenario) => void;
  updateBusinessName: (name: string) => void;
  /** Simpan jawaban halaman Hitung Biaya Lain (digabung dengan jawaban sebelumnya). */
  updateOverheadSettings: (patch: OverheadSettings) => void;
  updateEventShareSettings: (next: EventShareSettings) => void;
  updateBusinessLocation: (loc: { provinceId: string; area: 'kota' | 'desa' }) => void;
  /** Saldo awal usaha yang sudah berjalan. Menyimpan ulang mengganti saldo awal sebelumnya. */
  saveOpeningBalances: (p: OpeningPayload) => void;
  /** Pelunasan piutang dari saldo awal. */
  settleOpeningReceivable: (id: string, amount: number, walletId: string) => void;
  /** Membuat acara sebelum hari H. Mengembalikan false bila nama sudah ada. */
  addPlannedEvent: (name: string, opts?: { kind?: 'acara' | 'lokasi'; date?: string; endDate?: string }) => boolean;
  /** Sisa barang rusak, basi, atau dibuang: stok berkurang, modalnya jadi kerugian (dan beban acara bila ada). */
  recordLeftoverWaste: (p: { kind: 'item' | 'material'; id: string; qty: number; reason: string; eventName?: string; by: string }) => { ok: boolean; message: string };
  /** Ubah jadwal ambil atau kirim satu pesanan. */
  updateOrderSchedule: (saleId: string, p: { dueAt: string; dueTime?: string; deliveryNote?: string }) => void;
  /** Batas stok menipis satu bahan (satuan resep). 0 = hanya diingatkan saat habis. */
  setMaterialMinStock: (materialId: string, qty: number) => void;
  /** Catat Produksi: racikan atau barang jadi buatan sendiri dibuat lebih dulu. */
  recordProduction: (p: ProductionPayload) => { ok: boolean; message: string };
  /** Simpan promo baru (tanpa id) atau ubah promo yang ada. */
  savePromo: (p: Omit<Promo, 'id' | 'createdAt'> & { id?: string }) => void;
  /** Hapus promo. Nota lama tetap menyimpan nama promonya. */
  deletePromo: (id: string) => void;
  /** Cara menghitung bagi hasil saat ada diskon, untuk nota berikutnya. */
  setDiscountShareBasis: (basis: DiscountShareBasis) => void;
  saveEventDraft: (eventName: string, draft: EventDraft | null) => void;
  /** Membatalkan pencairan bagi hasil acara: uangnya dicatat kembali ke dompet asal. */
  cancelEventPayout: (ledgerId: string, recordedBy: string) => void;
  /** Mencatat pencairan bagi hasil acara: satu uang keluar per orang. */
  recordEventPayout: (eventName: string, walletId: string, rows: { name: string; amount: number }[], recordedBy: string) => void;
  addBusinessUnit: (name: string, type: BusinessUnitType) => string;
  renameBusinessUnit: (unitId: string, name: string) => void;
  // Menu + komposisi bahan (resep sederhana) dalam satu langkah
  saveMenuItem: (draft: MenuItemDraft) => string;
  deleteMenuItem: (itemId: string) => void;
}

export interface MenuItemDraft {
  id?: string; // kosong = menu baru
  name: string;
  shortSpokenName?: string;
  unitId: string;
  kind: CatalogItemKind;
  sellingPrice: number;
  unitLabel: string;
  finishedStock: number;
  operatorSharePercent: number;
  manualHpp: number; // dipakai bila tidak ada komposisi bahan
  ingredients: { rawMaterialId: string; amount: number }[];
  active?: boolean; // tampil di kasir
  durationMinutes?: number; // lama pengerjaan jasa, untuk membagi biaya lain
  staffPrice?: number; // harga tetap untuk karyawan
  staffFreePerShift?: number; // jatah gratis karyawan per shift
}

const KmhContext = createContext<KmhContextValue | null>(null);

/** Selisih uang tunai masuk - keluar pada dompet laci (jenis "tunai") sejak waktu tertentu. */
function netDrawerCashSince(s: KmhAppState, sinceIso: string): number {
  const drawerIds = new Set(s.wallets.filter((w) => w.type === 'tunai').map((w) => w.id));
  return s.cashLedger
    .filter((c) => drawerIds.has(c.walletId) && c.createdAt >= sinceIso)
    .reduce((acc, c) => acc + (c.direction === 'in' ? c.amount : -c.amount), 0);
}




export const KmhStoreProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [ready, setReady] = useState(false);
  const [preparingData, setPreparingData] = useState(false);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [state, setState] = useState<KmhAppState>(() => createCleanProductionState());
  const [printer, setPrinter] = useState<PrinterSettings>(DEFAULT_PRINTER_SETTINGS);
  const [a11y, setA11y] = useState<AccessibilitySettings>(DEFAULT_A11Y_SETTINGS);

  // Suara dan getar hasil tindakan ikut pengaturan pengguna.
  useEffect(() => {
    setFeedbackPrefs({ sound: a11y.soundEffects !== false, haptic: a11y.hapticFeedback });
  }, [a11y.soundEffects, a11y.hapticFeedback]);
  const [sheetsConfig, setSheetsConfig] = useState<GoogleSheetsDirectConfig>(
    DEFAULT_GOOGLE_SHEETS_CONFIG
  );

  useEffect(() => {
    let mounted = true;
    onStorageMigration((busy) => mounted && setPreparingData(busy));
    (async () => {
      const [loadedState, loadedPrinter, loadedA11y, loadedSheets] = await Promise.all([
        loadKmhState(),
        loadPrinterSettings(),
        loadA11ySettings(),
        loadGoogleSheetsConfig(),
      ]);
      if (!mounted) return;
      if (loadedState) {
        // Data lama: stok yang belum punya catatan mutasi disamakan dengan penyesuaian sekali.
        const reconciled = reconcileStockFull(loadedState, {
          nowIso: new Date().toISOString(),
          by: actorName(loadedState),
          note: 'Penyesuaian awal: stok disamakan dengan catatan mutasi',
          makeId: makeUid,
        });
        if (reconciled !== loadedState) saveKmhState(reconciled);
        setState(reconciled);
      } else {
        setNeedsSetup(true);
      }
      setPrinter(loadedPrinter);
      setA11y(loadedA11y);
      setSheetsConfig(loadedSheets);
      setReady(true);
    })();
    return () => {
      mounted = false;
      onStorageMigration(null);
    };
  }, []);

  // Salinan state terbaru yang bisa dibaca sinkron (mis. dua ketukan "Bayar" beruntun).
  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  const commitState = useCallback(
    (updater: (prev: KmhAppState) => KmhAppState, triggerBgSync = false, stockNote?: string) => {
      setState((prev) => {
        // Stok yang berubah tanpa catatan mutasi dicatat sebagai penyesuaian, supaya jumlah
        // stok selalu bisa dihitung ulang dari mutasi (lihat utils/stockLedger.ts).
        const raw = updater(prev);
        const { state: next, unexpected } = reconcileStockChange(prev, raw, {
          nowIso: new Date().toISOString(),
          by: actorName(raw),
          note: stockNote || 'Penyesuaian otomatis: stok berubah tanpa catatan',
          makeId: makeUid,
        });
        if (__DEV__ && unexpected.length && !stockNote) {
          console.warn('Stok berubah tanpa catatan mutasi:', unexpected.join(', '));
        }
        // Langsung terbaca oleh aksi berikutnya (mis. ketukan "Bayar" beruntun)
        stateRef.current = next;
        saveKmhState(next);
        if (
          triggerBgSync &&
          sheetsConfig.autoSyncBackground &&
          sheetsConfig.accessToken.trim() &&
          sheetsConfig.spreadsheetId.trim() &&
          sheetsConfig.drivePermissionRole !== 'reader' &&
          !isGoogleTokenExpired(sheetsConfig)
        ) {
          syncPushToGoogleSheetsV4(next, sheetsConfig).then((res) => {
            if (!res.ok) {
              // Gagal kirim di latar: catat sebagai antrean, jangan hilang diam-diam.
              setSheetsConfig((cfg) => {
                const updated = {
                  ...cfg,
                  pendingSyncCount: (cfg.pendingSyncCount || 0) + 1,
                  lastSyncMessage: res.message,
                  accessTokenExpiresAt: res.tokenExpired ? new Date(0).toISOString() : cfg.accessTokenExpiresAt,
                };
                saveGoogleSheetsConfig(updated);
                return updated;
              });
              return;
            }
            if (res.ok) {
              setSheetsConfig((cfg) => {
                const updated = {
                  ...cfg,
                  pendingSyncCount: 0,
                  lastSyncedAt: res.syncedAt,
                  lastSyncMessage: res.message,
                };
                saveGoogleSheetsConfig(updated);
                return updated;
              });
            }
          });
        } else if (triggerBgSync) {
          setSheetsConfig((cfg) => {
            const updated = { ...cfg, pendingSyncCount: (cfg.pendingSyncCount || 0) + 1 };
            saveGoogleSheetsConfig(updated);
            return updated;
          });
        }
        return next;
      });
    },
    [sheetsConfig]
  );

  const updatePrinter = useCallback((patch: Partial<PrinterSettings>) => {
    setPrinter((prev) => {
      const next = { ...prev, ...patch };
      savePrinterSettings(next);
      return next;
    });
  }, []);

  const updateA11y = useCallback((patch: Partial<AccessibilitySettings>) => {
    setA11y((prev) => {
      const next = { ...prev, ...patch };
      saveA11ySettings(next);
      return next;
    });
  }, []);

  const updateSheetsConfig = useCallback((patch: Partial<GoogleSheetsDirectConfig>) => {
    setSheetsConfig((prev) => {
      const next = { ...prev, ...patch };
      saveGoogleSheetsConfig(next);
      return next;
    });
  }, []);

  const invoiceSeqRef = useRef<Record<string, number>>({});
  const deviceCodeRef = useRef('');
  useEffect(() => {
    loadDeviceCode().then((c) => (deviceCodeRef.current = cleanDeviceCode(c)));
  }, []);

  /**
   * Nomor nota unik per hari dan per HP: INV-YYYYMMDD-001 (atau INV-YYYYMMDD-A001 bila HP
   * punya kode). Diambil dari nomor terbesar hari itu (bukan jumlah semua nota), sehingga
   * tidak berulang setelah reset, sinkron tarik, atau ketukan ganda.
   */
  const nextInvoiceNumber = useCallback((): string => {
    const now = new Date();
    const code = deviceCodeRef.current;
    const datePart = makeInvoiceNo(0, now).split('-')[1];
    const key = `${datePart}-${code}`;
    const seq = nextInvoiceSeq(
      stateRef.current.sales.map((s) => s.invoiceNumber),
      datePart,
      code,
      invoiceSeqRef.current[key] || 0
    );
    invoiceSeqRef.current[key] = seq;
    return makeInvoiceNo(seq, now, code);
  }, []);

  const walletBalances = useMemo(() => {
    const map: Record<string, number> = {};
    state.wallets.forEach((w) => {
      map[w.id] = w.openingBalance;
    });
    state.cashLedger.forEach((entry) => {
      const current = map[entry.walletId] ?? 0;
      map[entry.walletId] =
        entry.direction === 'in' ? current + entry.amount : current - entry.amount;
    });
    return map;
  }, [state.wallets, state.cashLedger]);

  const recordCheckoutSale = useCallback(
    (payload: CheckoutPayload): SaleTransaction => {
      const nowIso = new Date().toISOString();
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
          (shareBaseAmount(subtotal, lineDiscount, stateRef.current.discountShareBasis) * (ln.operatorSharePercent || 0)) / 100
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

      const isPoDebt = payload.paymentMethod === 'piutang_po';
      const paidRaw = Math.max(0, Math.round(payload.amountPaid || 0));
      const cashReceivedNet = isPoDebt ? Math.min(paidRaw, totalAmount) : totalAmount;
      const changeAmount = !isPoDebt && paidRaw > totalAmount ? paidRaw - totalAmount : 0;
      const remainingDebt = isPoDebt ? Math.max(0, totalAmount - paidRaw) : 0;
      const paymentStatus = remainingDebt === 0 ? 'lunas' : 'belum_lunas';

      const activeShift = stateRef.current.shifts.find((s) => s.status === 'open');
      const newSale: SaleTransaction = {
        id: makeUid('sal'),
        invoiceNumber: nextInvoiceNumber(),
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
                  id: makeUid('inst'),
                  paidAt: nowIso,
                  amount: cashReceivedNet,
                  walletId: payload.walletId,
                  note: 'Pembayaran awal / DP Pre-Order',
                },
              ]
            : [],
        syncedToSheets: false,
      };

      commitState((prev) => {
        // 1. Potong stok barang jadi dan bahan resep. Pesanan baru dipotong saat diserahkan.
        const { recipeCost, ...stock } = payload.isPreorder
          ? { catalog: prev.catalog, materials: prev.materials, stockMutations: prev.stockMutations, recipeCost: null }
          : deductStockForSale(
              prev,
              saleLines,
              payload.stockSource,
              { saleId: newSale.id, invoiceNumber: newSale.invoiceNumber, by: payload.cashierName },
              nowIso,
              makeUid
            );

        const updatedLedger = [...prev.cashLedger];
        if (cashReceivedNet > 0) {
          // Nota berisi beberapa unit usaha -> uang masuk dipecah per unit secara proporsional,
          // agar Arus Kas per unit benar dan tidak ada entri "semua unit" yang terhitung ganda.
          const unitTotals = new Map<string, number>();
          saleLines.forEach((l) => unitTotals.set(l.unitId, (unitTotals.get(l.unitId) || 0) + l.subtotal));
          const units = Array.from(unitTotals.entries());
          let allocated = 0;
          units.forEach(([unitId, unitSubtotal], idx) => {
            const isLastUnit = idx === units.length - 1;
            const share = isLastUnit
              ? cashReceivedNet - allocated
              : Math.round((cashReceivedNet * unitSubtotal) / Math.max(1, subtotal));
            allocated += share;
            if (share <= 0) return;
            updatedLedger.unshift({
              id: makeUid('led'),
              createdAt: nowIso,
              direction: 'in',
              activity: 'operasi',
              category: 'penjualan_kasir',
              unitId,
              walletId: payload.walletId,
              amount: share,
              description: `${payload.isPreorder ? 'Uang muka pesanan' : isPoDebt ? 'Uang muka' : 'Penjualan Kasir'} ${newSale.invoiceNumber}`,
              referenceId: newSale.id,
              recordedBy: payload.cashierName,
              syncedToSheets: false,
            });
          });
        }

        // Modal resep = nilai bahan yang benar-benar terpotong (racikan stok produksi ikut dihitung).
        let saved = newSale;
        if (recipeCost !== null) {
          const lines = allocateRecipeHpp(newSale.lines, prev.catalog, recipeCost);
          if (lines !== newSale.lines) saved = { ...newSale, lines, totalHpp: lines.reduce((a, l) => a + l.totalHpp, 0) };
        }

        return {
          ...prev,
          ...stock,
          sales: [saved, ...prev.sales],
          cashLedger: updatedLedger,
        };
      }, true);

      return newSale;
    },
    [commitState, nextInvoiceNumber]
  );

  /**
   * Membatalkan nota (salah input / pembeli batal / refund penuh):
   * - stok bahan & barang jadi dikembalikan ke lokasi asalnya,
   * - setiap uang yang pernah masuk untuk nota ini dibalik dari dompet yang sama,
   * - nota tetap tersimpan dengan tanda BATAL (jejak audit), tapi tidak dihitung di laporan.
   */
  const voidSale = useCallback(
    (saleId: string, reason: string, voidedBy?: string): { ok: boolean; message: string } => {
      const target = stateRef.current.sales.find((x) => x.id === saleId);
      if (!target) return { ok: false, message: 'Nota tidak ditemukan' };
      if (target.voidedAt) return { ok: false, message: `Nota ${target.invoiceNumber} sudah dibatalkan` };
      const nowIso = new Date().toISOString();
      const who = voidedBy?.trim() || 'Kasir';
      const why = reason.trim() || 'Dibatalkan';
      const refunded = stateRef.current.cashLedger
        .filter((c) => c.referenceId === target.id && c.direction === 'in')
        .reduce((acc, c) => acc + c.amount, 0);

      commitState((prev) => {
        const sale = prev.sales.find((x) => x.id === saleId);
        if (!sale || sale.voidedAt) return prev;

        // 1. Kembalikan stok barang jadi (pesanan yang belum diserahkan belum memotong stok)
        const returnMutations: StockMutation[] = [];
        const catalog = prev.catalog.map((cat) => {
          if (cat.kind !== 'barang_jadi' || !isDelivered(sale)) return cat;
          const qty = sale.lines
            .filter((l) => l.catalogItemId === cat.id)
            .reduce((acc, l) => acc + l.quantity, 0);
          if (qty <= 0) return cat;
          returnMutations.push({
            id: makeUid('mut'),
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
            (m.referenceId === sale.id ||
              (!m.referenceId && m.note.endsWith(`Nota ${sale.invoiceNumber}`)))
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
              id: makeUid('mut'),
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
            id: makeUid('led'),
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
          sales: prev.sales.map((x) =>
            x.id === saleId
              ? { ...x, voidedAt: nowIso, voidReason: why, voidedBy: who, remainingDebt: 0 }
              : x
          ),
        };
      }, true);

      return {
        ok: true,
        message:
          refunded > 0
            ? `Nota ${target.invoiceNumber} dibatalkan. Kembalikan uang pembeli ${formatRp(refunded)}. Stok sudah dikembalikan.`
            : `Nota ${target.invoiceNumber} dibatalkan. Stok sudah dikembalikan.`,
      };
    },
    [commitState]
  );

  const openNewShift = useCallback(
    (
      cashierName: string,
      eventName: string,
      openingCash: number,
      stockSource: 'booth' | 'basecamp'
    ) => {
      commitState((prev) => ({
        ...prev,
        shifts: [
          {
            id: makeUid('shf'),
            openedAt: new Date().toISOString(),
            cashierName: cashierName.trim() || 'Kasir',
            eventName: eventName.trim() || DEFAULT_PLACE,
            stockSource,
            openingCash: Math.max(0, Math.round(openingCash || 0)),
            status: 'open',
          },
          ...prev.shifts.map((s) =>
            s.status === 'open'
              ? {
                  ...s,
                  status: 'closed' as const,
                  closedAt: new Date().toISOString(),
                  expectedClosingCash: s.openingCash + netDrawerCashSince(prev, s.openedAt),
                  notes: 'Ditutup otomatis saat shift baru dibuka (laci belum dihitung).',
                }
              : s
          ),
        ],
      }));
    },
    [commitState]
  );

  const closeActiveShift = useCallback(
    (actualClosingCash: number, notes?: string) => {
      commitState((prev) => {
        const active = prev.shifts.find((s) => s.status === 'open');
        if (!active) return prev;
        // Uang yang seharusnya ada di laci = modal awal + semua uang tunai masuk - keluar
        // selama shift: penjualan tunai, DP tunai, pelunasan piutang tunai, belanja/biaya
        // yang dibayar dari laci, dan pindah saldo dari/ke laci.
        const expected = active.openingCash + netDrawerCashSince(prev, active.openedAt);
        const actual = Math.max(0, Math.round(actualClosingCash || 0));
        const diff = actual - expected;
        const nowIso = new Date().toISOString();
        const drawer = prev.wallets.find((w) => w.type === 'tunai');
        // Selisih dicatat supaya saldo laci di aplikasi sama dengan uang sebenarnya:
        // kurang menjadi beban, lebih menjadi pendapatan lain.
        const diffEntry: CashLedgerEntry[] =
          diff !== 0 && drawer
            ? [
                {
                  id: makeUid('led'),
                  createdAt: nowIso,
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
                  closedAt: nowIso,
                  expectedClosingCash: expected,
                  actualClosingCash: actual,
                  differenceCash: actual - expected,
                  notes,
                }
              : s
          ),
        };
      }, true);
    },
    [commitState]
  );

  const restockRawMaterial = useCallback(
    (payload: RestockPayload) => {
      const nowIso = new Date().toISOString();
      commitState((prev) => {
        const mat = prev.materials.find((m) => m.id === payload.rawMaterialId);
        if (!mat) return prev;

        const addedRecipeQty = payload.packCount * mat.conversionFactor;
        const totalPurchaseCost = Math.round(payload.packCount * payload.pricePerPack);
        const existingTotalQty = Math.max(0, mat.stockBasecamp + mat.stockBooth);
        // Moving average disimpan dengan 4 desimal: Rp 15.000/kg = Rp 15/gram, garam
        // Rp 0,4/gram tidak boleh dibulatkan jadi Rp 0.
        const rawAvg =
          existingTotalQty + addedRecipeQty > 0
            ? (existingTotalQty * mat.costPerRecipeUnit + totalPurchaseCost) /
              (existingTotalQty + addedRecipeQty)
            : payload.pricePerPack / Math.max(1, mat.conversionFactor);
        const newAvgUnitCost = Math.round(rawAvg * 10000) / 10000;

        const updatedMaterials = prev.materials.map((m) =>
          m.id !== mat.id
            ? m
            : {
                ...m,
                lastPurchasePackPrice: payload.pricePerPack,
                costPerRecipeUnit: newAvgUnitCost,
                stockBasecamp:
                  payload.destination === 'basecamp'
                    ? m.stockBasecamp + addedRecipeQty
                    : m.stockBasecamp,
                stockBooth:
                  payload.destination === 'booth' ? m.stockBooth + addedRecipeQty : m.stockBooth,
                fifoBatchInfo: payload.fifoNote?.trim() || m.fifoBatchInfo,
              }
        );

        const nextLedger = [...prev.cashLedger];
        const nextPayables = [...prev.payables];

        if (payload.paymentMode === 'lunas_kas') {
          nextLedger.unshift({
            id: makeUid('led'),
            createdAt: nowIso,
            direction: 'out',
            activity: 'operasi',
            category: 'belanja_bahan_baku',
            unitId: mat.unitId,
            walletId: payload.walletId,
            amount: totalPurchaseCost,
            description: `Belanja ${payload.packCount}x ${mat.name} (${payload.supplierName})`,
            recordedBy: payload.recordedBy,
          });
        } else {
          nextPayables.unshift({
            id: makeUid('pay'),
            createdAt: nowIso,
            creditorName: payload.supplierName || 'Supplier Bahan Baku',
            unitId: mat.unitId,
            description: `Utang belanja ${payload.packCount}x ${mat.name}`,
            totalAmount: totalPurchaseCost,
            paidAmount: 0,
            status: 'belum_lunas',
          });
        }

        return {
          ...prev,
          materials: updatedMaterials,
          stockMutations: [
            {
              id: makeUid('mut'),
              createdAt: nowIso,
              rawMaterialId: mat.id,
              rawMaterialName: mat.name,
              mutationType: 'restock_beli',
              quantityRecipeUnit: addedRecipeQty,
              recipeUnit: mat.recipeUnit,
              totalCostImpact: totalPurchaseCost,
              location: payload.destination,
              note: `Restock ${payload.packCount} ${mat.purchaseUnit} @ Rp ${payload.pricePerPack}`,
              recordedBy: payload.recordedBy,
            },
            ...prev.stockMutations,
          ],
          cashLedger: nextLedger,
          payables: nextPayables,
        };
      }, true);
    },
    [commitState]
  );

  const markSaleDelivered = useCallback(
    (saleId: string, deliveredBy: string) => {
      const nowIso = new Date().toISOString();
      commitState((prev) => applyMarkDelivered(prev, saleId, deliveredBy, nowIso, makeUid), true);
    },
    [commitState]
  );

  const restockFinishedGood = useCallback(
    (payload: RestockGoodPayload) => {
      const nowIso = new Date().toISOString();
      commitState((prev) => applyRestockGood(prev, payload, nowIso, makeUid), true);
    },
    [commitState]
  );

  const transferStockBasecampBooth = useCallback(
    (rawMaterialId: string, amountRecipeUnit: number, direction: 'to_booth' | 'to_basecamp') => {
      const qty = Math.max(0, amountRecipeUnit);
      if (qty <= 0) return;
      const nowIso = new Date().toISOString();
      commitState((prev) => {
        const mat = prev.materials.find((m) => m.id === rawMaterialId);
        if (!mat) return prev;
        const movable =
          direction === 'to_booth'
            ? Math.min(qty, mat.stockBasecamp)
            : Math.min(qty, mat.stockBooth);
        if (movable <= 0) return prev;

        return {
          ...prev,
          materials: prev.materials.map((m) =>
            m.id !== mat.id
              ? m
              : {
                  ...m,
                  stockBasecamp:
                    direction === 'to_booth'
                      ? m.stockBasecamp - movable
                      : m.stockBasecamp + movable,
                  stockBooth:
                    direction === 'to_booth' ? m.stockBooth + movable : m.stockBooth - movable,
                }
          ),
          stockMutations: [
            {
              id: makeUid('mut'),
              createdAt: nowIso,
              rawMaterialId: mat.id,
              rawMaterialName: mat.name,
              mutationType: direction === 'to_booth' ? 'kirim_ke_bazar' : 'kembali_dari_bazar',
              quantityRecipeUnit: movable,
              recipeUnit: mat.recipeUnit,
              totalCostImpact: 0,
              location: 'transfer',
              note:
                direction === 'to_booth'
                  ? 'Pindah stok dari gudang ke toko'
                  : 'Kembalikan sisa stok dari toko ke gudang',
              recordedBy: actorName(prev),
            },
            ...prev.stockMutations,
          ],
        };
      }, true);
    },
    [commitState]
  );

  const recordStockOpnameAdjustment = useCallback(
    (
      rawMaterialId: string,
      actualBasecampQty: number,
      actualBoothQty: number,
      reason: string
    ) => {
      const nowIso = new Date().toISOString();
      commitState((prev) => {
        const mat = prev.materials.find((m) => m.id === rawMaterialId);
        if (!mat) return prev;
        const cleanBase = Math.max(0, actualBasecampQty);
        const cleanBooth = Math.max(0, actualBoothQty);
        const oldTotal = mat.stockBasecamp + mat.stockBooth;
        const newTotal = cleanBase + cleanBooth;
        const delta = newTotal - oldTotal;
        if (delta === 0 && cleanBase === mat.stockBasecamp) return prev;

        // Satu catatan per tempat yang berubah, supaya stok tiap tempat bisa dihitung ulang.
        const perPlace: [('basecamp' | 'booth'), number][] = [
          ['basecamp', cleanBase - mat.stockBasecamp],
          ['booth', cleanBooth - mat.stockBooth],
        ];
        const opnameMutations: StockMutation[] = perPlace
          .filter(([, d]) => Math.abs(d) > 0.0001)
          .map(([loc, d]) => ({
            id: makeUid('mut'),
            createdAt: nowIso,
            rawMaterialId: mat.id,
            rawMaterialName: mat.name,
            mutationType: 'stok_opname_waste' as const,
            quantityRecipeUnit: d,
            recipeUnit: mat.recipeUnit,
            totalCostImpact: Math.round(Math.abs(d) * mat.costPerRecipeUnit),
            location: loc,
            note: reason.trim() || 'Penyesuaian fisik Hitung Ulang Stok',
            recordedBy: actorName(prev),
          }));
        return {
          ...prev,
          materials: prev.materials.map((m) =>
            m.id !== mat.id ? m : { ...m, stockBasecamp: cleanBase, stockBooth: cleanBooth }
          ),
          stockMutations: [...opnameMutations, ...prev.stockMutations],
        };
      }, true);
    },
    [commitState]
  );

  const addRawMaterial = useCallback(
    (mat: Omit<RawMaterial, 'id'>): string => {
      const id = makeUid('mat');
      commitState((prev) => ({
        ...prev,
        materials: [...prev.materials, { ...mat, id }],
      }), true, 'Stok awal bahan baru');
      return id;
    },
    [commitState]
  );

  const addSupplier = useCallback(
    (sup: Omit<Supplier, 'id'>) => {
      commitState((prev) => ({
        ...prev,
        suppliers: [...prev.suppliers, { ...sup, id: makeUid('sup') }],
      }), true);
    },
    [commitState]
  );

  const addOrUpdateRecipe = useCallback(
    (recipe: RecipeSop) => {
      commitState((prev) => {
        const exists = prev.recipes.some((r) => r.id === recipe.id);
        return {
          ...prev,
          recipes: exists
            ? prev.recipes.map((r) => (r.id === recipe.id ? recipe : r))
            : [recipe, ...prev.recipes],
        };
      }, true);
    },
    [commitState]
  );

  const updateCatalogItemPricing = useCallback(
    (
      itemId: string,
      sellingPrice: number,
      hppMode: HppMode,
      manualHpp: number,
      finishedStock?: number
    ) => {
      commitState((prev) => ({
        ...prev,
        catalog: prev.catalog.map((c) =>
          c.id !== itemId
            ? c
            : {
                ...c,
                sellingPrice: Math.max(0, Math.round(sellingPrice)),
                hppMode,
                manualHpp: Math.max(0, Math.round(manualHpp)),
                finishedStock:
                  typeof finishedStock === 'number'
                    ? Math.max(0, Math.round(finishedStock))
                    : c.finishedStock,
              }
        ),
      }), true, 'Stok diubah lewat Ubah Menu');
    },
    [commitState]
  );

  const addCatalogMenuItem = useCallback(
    (item: Omit<CatalogMenuItem, 'id'>) => {
      commitState((prev) => ({
        ...prev,
        catalog: [...prev.catalog, { ...item, id: makeUid('cat') }],
      }), true, 'Stok awal barang baru');
    },
    [commitState]
  );

  const addManualCashEntry = useCallback(
    (params: {
      direction: 'in' | 'out';
      activity: CashFlowActivity;
      category: CashCategory;
      unitId: string;
      walletId: string;
      amount: number;
      description: string;
      recordedBy: string;
      usefulLifeMonths?: number;
      coversMonths?: number;
      oneOff?: boolean;
      eventName?: string;
      attachments?: string[];
      occurredAt?: string;
      unpaid?: { creditorName: string };
    }) => {
      const cleanAmount = Math.max(0, Math.round(params.amount || 0));
      if (cleanAmount <= 0) return;
      const recordedNow = new Date().toISOString();
      // Tanggal kejadian tidak boleh di masa depan. Bila diisi mundur, waktu pencatatan disimpan juga.
      const backdated = params.occurredAt && params.occurredAt < recordedNow ? params.occurredAt : undefined;
      const nowIso = backdated || recordedNow;
      const { usefulLifeMonths, occurredAt: _occurredAt, unpaid, ...entryParams } = params;
      const ledgerId = makeUid('led');
      const isAssetPurchase = params.direction === 'out' && params.category === 'pembelian_alat_aset';
      if (unpaid && params.direction === 'out' && !isAssetPurchase) {
        commitState((prev) => ({
          ...prev,
          payables: [
            {
              id: makeUid('pay'),
              createdAt: nowIso,
              creditorName: unpaid.creditorName.trim() || 'Penjual',
              unitId: params.unitId,
              description: params.description,
              totalAmount: cleanAmount,
              paidAmount: 0,
              status: 'belum_lunas',
              expense: {
                activity: params.activity,
                category: params.category,
                eventName: params.eventName,
                oneOff: params.oneOff,
                attachments: params.attachments,
              },
              recordedBy: params.recordedBy,
              recordedAt: backdated ? recordedNow : undefined,
            },
            ...prev.payables,
          ],
        }), true);
        return;
      }
      commitState((prev) => ({
        ...prev,
        // Pembelian alat dicatat sebagai aset tetap yang disusutkan, bukan beban sekaligus.
        fixedAssets: isAssetPurchase
          ? [
              ...(prev.fixedAssets || []),
              {
                id: makeUid('ast'),
                name: params.description,
                unitId: params.unitId,
                purchasedAt: nowIso,
                cost: cleanAmount,
                usefulLifeMonths: Math.max(0, Math.round(usefulLifeMonths ?? 48)),
                ledgerEntryId: ledgerId,
              },
            ]
          : prev.fixedAssets,
        cashLedger: [
          {
            id: ledgerId,
            createdAt: nowIso,
            ...entryParams,
            amount: cleanAmount,
            recordedAt: backdated ? recordedNow : undefined,
            syncedToSheets: false,
          },
          ...prev.cashLedger,
        ],
      }), true);
    },
    [commitState]
  );

  const setEntryAttachments = useCallback(
    (entryId: string, attachments: string[]) => {
      commitState((prev) => ({
        ...prev,
        cashLedger: prev.cashLedger.map((c) => (c.id === entryId ? { ...c, attachments: attachments.length ? attachments : undefined } : c)),
      }), true);
    },
    [commitState]
  );

  const transferBetweenWallets = useCallback(
    (fromWalletId: string, toWalletId: string, amount: number, note: string) => {
      const cleanAmount = Math.max(0, Math.round(amount || 0));
      if (!fromWalletId || !toWalletId || fromWalletId === toWalletId || cleanAmount <= 0) return;
      const nowIso = new Date().toISOString();
      commitState((prev) => {
        const fromName = prev.wallets.find((w) => w.id === fromWalletId)?.name || fromWalletId;
        const toName = prev.wallets.find((w) => w.id === toWalletId)?.name || toWalletId;
        const desc = note.trim() || `Mutasi dompet ${fromName} ke ${toName}`;
        return {
          ...prev,
          cashLedger: [
            {
              id: makeUid('led-in'),
              createdAt: nowIso,
              direction: 'in',
              activity: 'operasi',
              category: 'transfer_antar_dompet',
              unitId: 'all',
              walletId: toWalletId,
              amount: cleanAmount,
              description: desc,
              recordedBy: actorName(prev),
              isInternalTransfer: true,
            },
            {
              id: makeUid('led-out'),
              createdAt: nowIso,
              direction: 'out',
              activity: 'operasi',
              category: 'transfer_antar_dompet',
              unitId: 'all',
              walletId: fromWalletId,
              amount: cleanAmount,
              description: desc,
              recordedBy: actorName(prev),
              isInternalTransfer: true,
            },
            ...prev.cashLedger,
          ],
        };
      }, true);
    },
    [commitState]
  );

  const settleCustomerReceivable = useCallback(
    (saleId: string, amount: number, walletId: string) => {
      const nowIso = new Date().toISOString();
      commitState((prev) => {
        const target = prev.sales.find((s) => s.id === saleId);
        if (!target || target.remainingDebt <= 0) return prev;
        const pay = Math.min(target.remainingDebt, Math.max(0, Math.round(amount || 0)));
        if (pay <= 0) return prev;
        const nextRemaining = target.remainingDebt - pay;

        return {
          ...prev,
          sales: prev.sales.map((s) =>
            s.id !== saleId
              ? s
              : {
                  ...s,
                  amountPaid: s.amountPaid + pay,
                  remainingDebt: nextRemaining,
                  paymentStatus: nextRemaining === 0 ? 'lunas' : 'belum_lunas',
                  installments: [
                    ...s.installments,
                    {
                      id: makeUid('inst'),
                      paidAt: nowIso,
                      amount: pay,
                      walletId,
                      note: nextRemaining === 0 ? 'Pelunasan PO / Piutang' : 'Cicilan Piutang',
                    },
                  ],
                }
          ),
          // Dipecah per unit seperti penjualannya, supaya arus kas per unit ikut benar.
          cashLedger: [
            ...splitByUnit(target.lines, pay).map(([unitId, share]) => ({
              id: makeUid('led'),
              createdAt: nowIso,
              direction: 'in' as const,
              activity: 'operasi' as const,
              category: 'pelunasan_piutang' as const,
              unitId,
              walletId,
              amount: share,
              description: `Pelunasan Piutang Nota ${target.invoiceNumber} (${target.customerName || 'Pelanggan'})`,
              referenceId: target.id,
              recordedBy: actorName(prev),
            })),
            ...prev.cashLedger,
          ],
        };
      }, true);
    },
    [commitState]
  );

  const settleSupplierPayable = useCallback(
    (payableId: string, amount: number, walletId: string) => {
      const nowIso = new Date().toISOString();
      commitState((prev) => {
        const target = prev.payables.find((p) => p.id === payableId);
        if (!target) return prev;
        const rem = Math.max(0, target.totalAmount - target.paidAmount);
        const pay = Math.min(rem, Math.max(0, Math.round(amount || 0)));
        if (pay <= 0) return prev;
        const nextPaid = target.paidAmount + pay;

        return {
          ...prev,
          payables: prev.payables.map((p) =>
            p.id !== payableId
              ? p
              : {
                  ...p,
                  paidAmount: nextPaid,
                  status: nextPaid >= p.totalAmount ? 'lunas' : 'belum_lunas',
                }
          ),
          cashLedger: [
            {
              id: makeUid('led'),
              createdAt: nowIso,
              direction: 'out',
              activity: 'operasi',
              category: 'pembayaran_utang_supplier',
              unitId: target.unitId,
              walletId,
              amount: pay,
              description: `Pembayaran utang/konsinyasi: ${target.creditorName}`,
              referenceId: target.id,
              recordedBy: actorName(prev),
            },
            ...prev.cashLedger,
          ],
        };
      }, true);
    },
    [commitState]
  );

  const computeSakReport = useCallback(
    (unitFilter: string, period?: ReportPeriod): SakReportSummary =>
      computeSakReportFor(state, walletBalances, unitFilter, period),
    [state, walletBalances]
  );

  const pushSyncToGoogleSheets = useCallback(async () => {
    const res = await syncPushToGoogleSheetsV4(state, sheetsConfig);
    if (res.ok) {
      updateSheetsConfig({
        pendingSyncCount: 0,
        lastSyncedAt: res.syncedAt,
        lastSyncMessage: res.message,
      });
    } else {
      updateSheetsConfig({
        lastSyncMessage: res.message,
        ...(res.tokenExpired ? { accessTokenExpiresAt: new Date(0).toISOString() } : {}),
      });
    }
    return { ok: res.ok, message: res.message };
  }, [state, sheetsConfig, updateSheetsConfig]);

  const pullSyncFromGoogleSheets = useCallback(async () => {
    if ((sheetsConfig.pendingSyncCount || 0) > 0 && sheetsConfig.drivePermissionRole !== 'reader') {
      return {
        ok: false,
        message: `Masih ada ${sheetsConfig.pendingSyncCount} perubahan di HP yang belum terkirim. Kirim ke Spreadsheet dulu supaya tidak tertimpa.`,
      };
    }
    const res = await syncPullFromGoogleSheetsV4(sheetsConfig);
    if (res.ok && res.state) {
      setState(res.state);
      await saveKmhState(res.state);
      updateSheetsConfig({
        pendingSyncCount: 0,
        lastSyncedAt: new Date().toISOString(),
        lastSyncMessage: res.message,
      });
    } else {
      updateSheetsConfig({
        lastSyncMessage: res.message,
        ...(res.tokenExpired ? { accessTokenExpiresAt: new Date(0).toISOString() } : {}),
      });
    }
    return { ok: res.ok, message: res.message };
  }, [sheetsConfig, updateSheetsConfig]);

  /** Judul struk ikut nama usaha, kecuali pemilik mengisinya sendiri. */
  const followBusinessName = useCallback((oldName: string, newName: string) => {
    setPrinter((prev) => {
      const shopHeaderName = nextShopHeader(prev.shopHeaderName, oldName, newName);
      if (shopHeaderName === prev.shopHeaderName) return prev;
      const next = { ...prev, shopHeaderName };
      savePrinterSettings(next);
      return next;
    });
  }, []);

  const resetDemoOrEmpty = useCallback((mode: 'demo' | 'clean', scenario: DemoScenario = 'produk') => {
    const oldName = stateRef.current.businessName || '';
    const fresh =
      mode === 'demo'
        ? createDemoState(scenario)
        : createCleanProductionState(oldName || 'Usaha Saya');
    stateRef.current = fresh;
    saveKmhState(fresh);
    setState(fresh);
    followBusinessName(oldName, fresh.businessName);
  }, [followBusinessName]);

  const completeBusinessSetup = useCallback(
    (businessName: string, mode: 'demo' | 'clean', scenario: DemoScenario = 'produk') => {
      const demo = mode === 'demo' ? createDemoState(scenario) : null;
      // Data contoh tanpa nama usaha tetap memakai nama contohnya.
      const name = businessName.trim() || demo?.businessName || 'Usaha Saya';
      const fresh = demo ? { ...demo, businessName: name } : createCleanProductionState(name);
      setState(fresh);
      saveKmhState(fresh);
      followBusinessName(stateRef.current.businessName || '', name);
      setNeedsSetup(false);
    },
    [followBusinessName]
  );

  const updateBusinessName = useCallback(
    (name: string) => {
      followBusinessName(stateRef.current.businessName || '', name);
      commitState((prev) => ({ ...prev, businessName: name }));
    },
    [commitState, followBusinessName]
  );

  const updateEventShareSettings = useCallback(
    (next: EventShareSettings) => {
      commitState((prev) => ({ ...prev, eventShareSettings: next }));
    },
    [commitState]
  );

  const updateBusinessLocation = useCallback(
    (loc: { provinceId: string; area: 'kota' | 'desa' }) => {
      commitState((prev) => ({ ...prev, businessLocation: loc }));
    },
    [commitState]
  );

  const saveOpeningBalances = useCallback(
    (p: OpeningPayload) => {
      commitState((prev) => applyOpeningBalances(prev, p, new Date().toISOString(), makeUid), true, 'Saldo awal');
    },
    [commitState]
  );

  const settleOpeningReceivable = useCallback(
    (id: string, amount: number, walletId: string) => {
      const nowIso = new Date().toISOString();
      commitState((prev) => {
        const target = (prev.openingReceivables || []).find((r) => r.id === id);
        if (!target) return prev;
        const pay = Math.min(Math.max(0, target.totalAmount - target.paidAmount), Math.max(0, Math.round(amount || 0)));
        if (pay <= 0) return prev;
        const paid = target.paidAmount + pay;
        return {
          ...prev,
          openingReceivables: (prev.openingReceivables || []).map((r) =>
            r.id !== id ? r : { ...r, paidAmount: paid, status: paid >= r.totalAmount ? 'lunas' : 'belum_lunas' }
          ),
          cashLedger: [
            {
              id: makeUid('led'),
              createdAt: nowIso,
              direction: 'in',
              activity: 'operasi',
              category: 'pelunasan_piutang',
              unitId: 'all',
              walletId,
              amount: pay,
              description: `Pelunasan piutang lama ${target.customerName}`,
              referenceId: target.id,
              recordedBy: actorName(prev),
              syncedToSheets: false,
            },
            ...prev.cashLedger,
          ],
        };
      }, true);
    },
    [commitState]
  );

  const addPlannedEvent = useCallback(
    (name: string, opts?: { kind?: 'acara' | 'lokasi'; date?: string; endDate?: string }): boolean => {
      const clean = name.trim();
      if (!clean) return false;
      const s = stateRef.current;
      const exists =
        (s.events || []).some((e) => e.name.trim().toLowerCase() === clean.toLowerCase()) ||
        s.shifts.some((sh) => sh.eventName?.trim().toLowerCase() === clean.toLowerCase());
      if (exists) return false;
      commitState((prev) => ({
        ...prev,
        events: [
          { id: makeUid('evt'), name: clean, kind: opts?.kind || 'acara', date: opts?.date, endDate: opts?.endDate, createdAt: new Date().toISOString() },
          ...(prev.events || []),
        ],
      }));
      return true;
    },
    [commitState]
  );

  const updateOrderSchedule = useCallback(
    (saleId: string, p: { dueAt: string; dueTime?: string; deliveryNote?: string }) => {
      commitState((prev) => ({
        ...prev,
        sales: prev.sales.map((s) =>
          s.id === saleId
            ? { ...s, dueAt: p.dueAt, dueTime: p.dueTime || undefined, deliveryNote: p.deliveryNote?.trim() || undefined }
            : s
        ),
      }), true);
    },
    [commitState]
  );

  const setMaterialMinStock = useCallback(
    (materialId: string, qty: number) => {
      commitState((prev) => ({
        ...prev,
        materials: prev.materials.map((m) => (m.id === materialId ? { ...m, minStockAlert: Math.max(0, qty) } : m)),
      }), true);
    },
    [commitState]
  );

  const savePromo = useCallback(
    (p: Omit<Promo, 'id' | 'createdAt'> & { id?: string }) => {
      const clean: Omit<Promo, 'id' | 'createdAt'> = {
        name: p.name.trim(),
        kind: p.kind,
        value: Math.max(0, p.value),
        itemIds: p.itemIds && p.itemIds.length ? p.itemIds : undefined,
        maxDiscount: p.kind === 'persen' && p.maxDiscount && p.maxDiscount > 0 ? Math.round(p.maxDiscount) : undefined,
        active: p.active,
      };
      commitState((prev) => {
        const list = prev.promos || [];
        const promos = p.id
          ? list.map((x) => (x.id === p.id ? { ...x, ...clean } : x))
          : [...list, { ...clean, id: makeUid('promo'), createdAt: new Date().toISOString() }];
        return { ...prev, promos };
      }, true);
    },
    [commitState]
  );

  const setDiscountShareBasis = useCallback(
    (basis: DiscountShareBasis) => {
      commitState((prev) => ({ ...prev, discountShareBasis: basis }), true);
    },
    [commitState]
  );

  const deletePromo = useCallback(
    (id: string) => {
      commitState((prev) => ({ ...prev, promos: (prev.promos || []).filter((x) => x.id !== id) }), true);
    },
    [commitState]
  );

  const recordProduction = useCallback(
    (p: ProductionPayload): { ok: boolean; message: string } => {
      const nowIso = new Date().toISOString();
      const check = applyProduction(stateRef.current, p, nowIso, makeUid);
      if (!check.ok) return { ok: false, message: check.message };
      commitState((prev) => applyProduction(prev, p, nowIso, makeUid).state, true);
      return { ok: true, message: check.message };
    },
    [commitState]
  );

  const recordLeftoverWaste = useCallback(
    (p: { kind: 'item' | 'material'; id: string; qty: number; reason: string; eventName?: string; by: string }) => {
      const s = stateRef.current;
      const qty = Math.max(0, p.qty);
      if (qty <= 0) return { ok: false, message: 'Isi jumlah yang rusak atau dibuang' };
      const nowIso = new Date().toISOString();
      const note = `${p.reason}${p.eventName ? `, acara ${p.eventName}` : ''}`;
      if (p.kind === 'item') {
        const item = s.catalog.find((c) => c.id === p.id);
        if (!item) return { ok: false, message: 'Barang tidak ditemukan' };
        if (qty > item.finishedStock) return { ok: false, message: `Stok ${item.name} tinggal ${item.finishedStock}` };
        const hpp = resolveMenuItemHppAndRecommendation(item, s.recipes, s.materials).effectiveHpp;
        const cost = Math.round(qty * hpp);
        commitState((prev) => ({
          ...prev,
          catalog: prev.catalog.map((c) => (c.id === item.id ? { ...c, finishedStock: Math.max(0, c.finishedStock - qty) } : c)),
          stockMutations: [
            {
              id: makeUid('mut'),
              createdAt: nowIso,
              rawMaterialId: item.id,
              rawMaterialName: item.name,
              catalogItemId: item.id,
              mutationType: 'stok_opname_waste',
              quantityRecipeUnit: -qty,
              recipeUnit: item.unitLabel,
              totalCostImpact: cost,
              location: 'booth',
              note,
              recordedBy: p.by,
              eventName: p.eventName,
            },
            ...prev.stockMutations,
          ],
        }), true);
        return { ok: true, message: `${qty} ${item.unitLabel} ${item.name} dicatat rusak atau dibuang, modal ${formatRp(cost)}` };
      }
      const mat = s.materials.find((m) => m.id === p.id);
      if (!mat) return { ok: false, message: 'Bahan tidak ditemukan' };
      const total = mat.stockBooth + mat.stockBasecamp;
      if (qty > total) return { ok: false, message: `Stok ${mat.name} tinggal ${total} ${mat.recipeUnit}` };
      const fromBooth = Math.min(qty, Math.max(0, mat.stockBooth));
      const cost = Math.round(qty * mat.costPerRecipeUnit);
      const parts: ['booth' | 'basecamp', number][] = [
        ['booth', fromBooth],
        ['basecamp', qty - fromBooth],
      ];
      const wasteMutations: StockMutation[] = parts
        .filter(([, q]) => q > 0)
        .map(([loc, q]) => ({
          id: makeUid('mut'),
          createdAt: nowIso,
          rawMaterialId: mat.id,
          rawMaterialName: mat.name,
          mutationType: 'stok_opname_waste' as const,
          quantityRecipeUnit: -q,
          recipeUnit: mat.recipeUnit,
          totalCostImpact: Math.round(q * mat.costPerRecipeUnit),
          location: loc,
          note,
          recordedBy: p.by,
          eventName: p.eventName,
        }));
      commitState((prev) => ({
        ...prev,
        materials: prev.materials.map((m) =>
          m.id === mat.id ? { ...m, stockBooth: m.stockBooth - fromBooth, stockBasecamp: m.stockBasecamp - (qty - fromBooth) } : m
        ),
        stockMutations: [...wasteMutations, ...prev.stockMutations],
      }), true);
      return { ok: true, message: `${qty} ${mat.recipeUnit} ${mat.name} dicatat rusak atau dibuang, modal ${formatRp(cost)}` };
    },
    [commitState]
  );

  const saveEventDraft = useCallback(
    (eventName: string, draft: EventDraft | null) => {
      commitState((prev) => {
        const next = { ...(prev.eventDrafts || {}) };
        if (draft) next[eventName] = draft;
        else delete next[eventName];
        return { ...prev, eventDrafts: next };
      });
    },
    [commitState]
  );

  const cancelEventPayout = useCallback(
    (ledgerId: string, recordedBy: string) => {
      commitState((prev) => {
        const orig = prev.cashLedger.find((c) => c.id === ledgerId);
        if (!orig || orig.category !== 'bagi_hasil_acara' || orig.direction !== 'out') return prev;
        if (prev.cashLedger.some((c) => c.referenceId === ledgerId && c.direction === 'in')) return prev;
        const refund: CashLedgerEntry = {
          id: makeUid('led'),
          createdAt: new Date().toISOString(),
          direction: 'in',
          activity: 'operasi',
          category: 'bagi_hasil_acara',
          unitId: orig.unitId,
          walletId: orig.walletId,
          amount: orig.amount,
          description: `Batal: ${orig.description}`,
          referenceId: orig.id,
          recordedBy,
          eventName: orig.eventName,
          syncedToSheets: false,
        };
        return { ...prev, cashLedger: [refund, ...prev.cashLedger] };
      }, true);
    },
    [commitState]
  );

  const recordEventPayout = useCallback(
    (eventName: string, walletId: string, rows: { name: string; amount: number }[], recordedBy: string) => {
      const nowIso = new Date().toISOString();
      const entries: CashLedgerEntry[] = rows
        .filter((r) => r.amount > 0)
        .map((r) => ({
          id: makeUid('led'),
          createdAt: nowIso,
          direction: 'out',
          activity: 'operasi',
          category: 'bagi_hasil_acara',
          unitId: 'all',
          walletId,
          amount: Math.round(r.amount),
          description: `Bagi hasil acara ${eventName} untuk ${r.name}`,
          recordedBy,
          eventName,
          syncedToSheets: false,
        }));
      if (entries.length === 0) return;
      commitState((prev) => ({ ...prev, cashLedger: [...entries, ...prev.cashLedger] }), true);
    },
    [commitState]
  );

  const updateOverheadSettings = useCallback(
    (patch: OverheadSettings) => {
      commitState((prev) => {
        const cur = prev.overheadSettings || {};
        return {
          ...prev,
          overheadSettings: {
            ...cur,
            ...patch,
            extraMonthly: { ...(cur.extraMonthly || {}), ...(patch.extraMonthly || {}) },
          },
        };
      });
    },
    [commitState]
  );

  const addBusinessUnit = useCallback(
    (name: string, type: BusinessUnitType): string => {
      const id = makeUid('unit');
      const clean = name.trim() || 'Unit Baru';
      commitState(
        (prev) => ({
          ...prev,
          units: [
            ...prev.units,
            {
              id,
              code: clean.toUpperCase().slice(0, 12),
              name: clean,
              type,
              description: '',
              defaultSharePercent: 0,
            },
          ],
        }),
        true
      );
      return id;
    },
    [commitState]
  );

  const renameBusinessUnit = useCallback(
    (unitId: string, name: string) => {
      const clean = name.trim();
      if (!clean) return;
      commitState(
        (prev) => ({
          ...prev,
          units: prev.units.map((u) =>
            u.id === unitId ? { ...u, name: clean, code: clean.toUpperCase().slice(0, 12) } : u
          ),
        }),
        true
      );
    },
    [commitState]
  );

  /**
   * Menyimpan menu jual beserta komposisi bahannya sekaligus.
   * Komposisi disimpan sebagai RecipeSop sederhana (tanpa langkah) yang ditautkan ke menu,
   * sehingga HPP otomatis dan potong stok bahan saat terjual tetap berjalan seperti sebelumnya.
   */
  const saveMenuItem = useCallback(
    (draft: MenuItemDraft): string => {
      const itemId = draft.id || makeUid('cat');
      const nowIso = new Date().toISOString();
      commitState((prev) => {
        const existing = prev.catalog.find((c) => c.id === itemId);
        const validIngredients = draft.ingredients.filter(
          (ing) => ing.amount > 0 && prev.materials.some((m) => m.id === ing.rawMaterialId)
        );
        const usesComposition = validIngredients.length > 0;
        // Barang jadi dengan resep = dibuat sendiri (mis. kopi botol): resepnya dipakai saat
        // Catat Produksi, bukan saat terjual. Modalnya dari produksi terakhir (rata-rata).
        const producedGood = draft.kind === 'barang_jadi' && usesComposition;
        const keepProducedCost = producedGood && existing?.hppMode === 'manual' && (existing?.manualHpp || 0) > 0;

        let recipes = prev.recipes;
        let recipeId: string | undefined;
        if (usesComposition) {
          recipeId = existing?.recipeId || makeUid('rcp');
          const prevRecipe = prev.recipes.find((r) => r.id === recipeId);
          const recipe: RecipeSop = {
            id: recipeId,
            unitId: draft.unitId,
            title: draft.name.trim(),
            category: prevRecipe?.category || 'umum',
            yieldPortions: 1,
            prepMinutes: prevRecipe?.prepMinutes || 0,
            equipment: prevRecipe?.equipment || [],
            ingredients: validIngredients.map((ing) => {
              const mat = prev.materials.find((m) => m.id === ing.rawMaterialId)!;
              return {
                rawMaterialId: mat.id,
                rawMaterialName: mat.name,
                amount: ing.amount,
                recipeUnit: mat.recipeUnit,
              };
            }),
            overheadPerPortion: 0,
            steps: prevRecipe?.steps || [],
            inclusiveTips: prevRecipe?.inclusiveTips || '',
            updatedAt: nowIso,
          };
          recipes = prevRecipe
            ? prev.recipes.map((r) => (r.id === recipeId ? recipe : r))
            : [recipe, ...prev.recipes];
        } else if (existing?.recipeId) {
          // Komposisi dikosongkan: lepas tautan & hapus resep yang tidak dipakai menu lain
          const stillUsed = prev.catalog.some(
            (c) => c.id !== itemId && c.recipeId === existing.recipeId
          );
          if (!stillUsed) recipes = prev.recipes.filter((r) => r.id !== existing.recipeId);
        }

        const manualHpp = keepProducedCost ? (existing?.manualHpp as number) : Math.max(0, Math.round(draft.manualHpp || 0));
        const item: CatalogMenuItem = {
          id: itemId,
          sku: existing?.sku || `MN-${String(prev.catalog.length + 1).padStart(3, '0')}`,
          name: draft.name.trim(),
          shortSpokenName: (draft.shortSpokenName?.trim() || draft.name.trim()).slice(0, 24),
          unitId: draft.unitId,
          kind: draft.kind,
          sellingPrice: Math.max(0, Math.round(draft.sellingPrice || 0)),
          hppMode: keepProducedCost ? 'manual' : usesComposition ? 'recipe_auto' : manualHpp > 0 ? 'manual' : 'unset',
          manualHpp,
          recipeId,
          autoDeductBom: usesComposition && !producedGood,
          finishedStock:
            draft.kind === 'barang_jadi' ? Math.max(0, Math.round(draft.finishedStock || 0)) : 0,
          minFinishedStock: existing?.minFinishedStock ?? 0,
          unitLabel: draft.unitLabel.trim() || 'pcs',
          operatorSharePercent: Math.min(100, Math.max(0, draft.operatorSharePercent || 0)),
          active: draft.active ?? existing?.active ?? true,
          durationMinutes: draft.kind === 'jasa_layanan' && (draft.durationMinutes || 0) > 0 ? Math.round(draft.durationMinutes as number) : undefined,
          staffPrice: (draft.staffPrice || 0) > 0 ? Math.round(draft.staffPrice as number) : undefined,
          staffFreePerShift: (draft.staffFreePerShift || 0) > 0 ? Math.round(draft.staffFreePerShift as number) : undefined,
        };

        return {
          ...prev,
          recipes,
          catalog: existing
            ? prev.catalog.map((c) => (c.id === itemId ? item : c))
            : [...prev.catalog, item],
        };
      }, true, 'Stok diubah lewat Ubah Menu');
      return itemId;
    },
    [commitState]
  );

  const deleteMenuItem = useCallback(
    (itemId: string) => {
      commitState((prev) => {
        const target = prev.catalog.find((c) => c.id === itemId);
        if (!target) return prev;
        const recipeStillUsed =
          target.recipeId &&
          prev.catalog.some((c) => c.id !== itemId && c.recipeId === target.recipeId);
        return {
          ...prev,
          catalog: prev.catalog.filter((c) => c.id !== itemId),
          recipes:
            target.recipeId && !recipeStillUsed
              ? prev.recipes.filter((r) => r.id !== target.recipeId)
              : prev.recipes,
        };
      }, true);
    },
    [commitState]
  );

  const value = useMemo<KmhContextValue>(
    () => ({
      ready,
      preparingData,
      state,
      printer,
      a11y,
      sheetsConfig,
      walletBalances,
      updatePrinter,
      updateA11y,
      updateSheetsConfig,
      recordCheckoutSale,
      voidSale,
      openNewShift,
      closeActiveShift,
      restockRawMaterial,
      restockFinishedGood,
      markSaleDelivered,
      transferStockBasecampBooth,
      recordStockOpnameAdjustment,
      addRawMaterial,
      addSupplier,
      addOrUpdateRecipe,
      updateCatalogItemPricing,
      addCatalogMenuItem,
      addManualCashEntry,
      transferBetweenWallets,
      setEntryAttachments,
      settleCustomerReceivable,
      settleSupplierPayable,
      computeSakReport,
      pushSyncToGoogleSheets,
      pullSyncFromGoogleSheets,
      resetDemoOrEmpty,
      needsSetup,
      completeBusinessSetup,
      updateBusinessName,
      updateOverheadSettings,
      updateEventShareSettings,
      recordEventPayout,
      updateBusinessLocation,
      saveOpeningBalances,
      settleOpeningReceivable,
      addPlannedEvent,
      recordLeftoverWaste,
      recordProduction,
      savePromo,
      deletePromo,
      setDiscountShareBasis,
      setMaterialMinStock,
      updateOrderSchedule,
      saveEventDraft,
      cancelEventPayout,
      addBusinessUnit,
      renameBusinessUnit,
      saveMenuItem,
      deleteMenuItem,
    }),
    [
      ready,
      preparingData,
      state,
      printer,
      a11y,
      sheetsConfig,
      walletBalances,
      updatePrinter,
      updateA11y,
      updateSheetsConfig,
      recordCheckoutSale,
      voidSale,
      openNewShift,
      closeActiveShift,
      restockRawMaterial,
      restockFinishedGood,
      markSaleDelivered,
      transferStockBasecampBooth,
      recordStockOpnameAdjustment,
      addRawMaterial,
      addSupplier,
      addOrUpdateRecipe,
      updateCatalogItemPricing,
      addCatalogMenuItem,
      addManualCashEntry,
      transferBetweenWallets,
      setEntryAttachments,
      settleCustomerReceivable,
      settleSupplierPayable,
      computeSakReport,
      pushSyncToGoogleSheets,
      pullSyncFromGoogleSheets,
      resetDemoOrEmpty,
      needsSetup,
      completeBusinessSetup,
      updateBusinessName,
      updateOverheadSettings,
      updateEventShareSettings,
      recordEventPayout,
      updateBusinessLocation,
      saveOpeningBalances,
      settleOpeningReceivable,
      addPlannedEvent,
      recordLeftoverWaste,
      recordProduction,
      savePromo,
      deletePromo,
      setDiscountShareBasis,
      setMaterialMinStock,
      updateOrderSchedule,
      saveEventDraft,
      cancelEventPayout,
      addBusinessUnit,
      renameBusinessUnit,
      saveMenuItem,
      deleteMenuItem,
    ]
  );

  return <KmhContext.Provider value={value}>{children}</KmhContext.Provider>;
};

export function useKmhStore(): KmhContextValue {
  const ctx = useContext(KmhContext);
  if (!ctx) throw new Error('useKmhStore wajib dipakai di dalam KmhStoreProvider');
  return ctx;
}

/** Sama seperti useKmhStore, tapi null di luar provider (mis. layar error aplikasi). */
export function useOptionalKmhStore(): KmhContextValue | null {
  return useContext(KmhContext);
}
