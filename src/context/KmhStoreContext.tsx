import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { explodeMaterialUsage, isIntermediateMaterial } from '../utils/bom';
import { bookValue, depreciationInPeriod, isActiveSale } from '../utils/accounting';
import {
  AccessibilitySettings,
  BusinessUnitType,
  CartLine,
  CatalogItemKind,
  CashCategory,
  CashFlowActivity,
  CashLedgerEntry,
  CatalogMenuItem,
  FixedAsset,
  GoogleSheetsDirectConfig,
  HppMode,
  KmhAppState,
  PaymentMethod,
  PrinterSettings,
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
import {
  loadA11ySettings,
  loadGoogleSheetsConfig,
  loadKmhState,
  loadPrinterSettings,
  saveA11ySettings,
  saveGoogleSheetsConfig,
  saveKmhState,
  savePrinterSettings,
} from '../services/localSqliteStore';
import {
  formatRp,
  makeInvoiceNo,
  makeUid,
  resolveMenuItemHppAndRecommendation,
} from '../utils/formatters';
import {
  isGoogleTokenExpired,
  syncPullFromGoogleSheetsV4,
  syncPushToGoogleSheetsV4,
} from '../services/googleSheetsDirectSync';

export interface SakReportSummary {
  grossRevenue: number;
  totalDiscounts: number;
  netRevenue: number;
  soldItemsHpp: number;
  wasteMaterialCost: number;
  totalCogsHpp: number;
  hasEstimatedOrUnsetHpp: boolean;
  grossProfit: number;
  operatorShareExpense: number;
  operatingExpenses: number;
  depreciationExpense: number; // penyusutan aset tetap dalam periode
  sharedOperatingExpenses: number; // biaya "semua unit" yang tidak dibebankan ke unit terfilter
  netProfit: number;
  // Arus Kas 3 Aktivitas
  cashInOperating: number;
  cashOutOperating: number;
  netCashOperating: number;
  cashOutInvesting: number;
  cashInFinancing: number;
  cashOutFinancing: number;
  // Posisi Keuangan (Neraca Sederhana)
  totalCashAndBank: number;
  totalReceivablesPo: number;
  totalInventoryValue: number;
  equipmentAssetValue: number;
  totalAssets: number;
  totalPayablesSupplier: number;
  totalOperatorSharePayable: number; // bagi hasil petugas yang belum dicairkan
  totalLiabilities: number;
  netEquity: number;
}

interface CheckoutPayload {
  lines: CartLine[];
  discountAmount: number;
  paymentMethod: PaymentMethod;
  walletId: string;
  amountPaid: number;
  customerName?: string;
  customerPhone?: string;
  notes?: string;
  cashierName: string;
  eventName: string;
  stockSource: 'booth' | 'basecamp';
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
  }) => void;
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
}

const KmhContext = createContext<KmhContextValue | null>(null);

/** Selisih uang tunai masuk - keluar pada dompet laci (jenis "tunai") sejak waktu tertentu. */
function netDrawerCashSince(s: KmhAppState, sinceIso: string): number {
  const drawerIds = new Set(s.wallets.filter((w) => w.type === 'tunai').map((w) => w.id));
  return s.cashLedger
    .filter((c) => drawerIds.has(c.walletId) && c.createdAt >= sinceIso)
    .reduce((acc, c) => acc + (c.direction === 'in' ? c.amount : -c.amount), 0);
}

/** Rentang waktu laporan. `from`/`to` ISO; kosong = tanpa batas. */
export interface ReportPeriod {
  from?: string;
  to?: string;
}

function inPeriod(iso: string, period?: ReportPeriod): boolean {
  if (!period) return true;
  if (period.from && iso < period.from) return false;
  if (period.to && iso >= period.to) return false;
  return true;
}

export const KmhStoreProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [ready, setReady] = useState(false);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [state, setState] = useState<KmhAppState>(() => createCleanProductionState());
  const [printer, setPrinter] = useState<PrinterSettings>(DEFAULT_PRINTER_SETTINGS);
  const [a11y, setA11y] = useState<AccessibilitySettings>(DEFAULT_A11Y_SETTINGS);
  const [sheetsConfig, setSheetsConfig] = useState<GoogleSheetsDirectConfig>(
    DEFAULT_GOOGLE_SHEETS_CONFIG
  );

  useEffect(() => {
    let mounted = true;
    (async () => {
      const [loadedState, loadedPrinter, loadedA11y, loadedSheets] = await Promise.all([
        loadKmhState(),
        loadPrinterSettings(),
        loadA11ySettings(),
        loadGoogleSheetsConfig(),
      ]);
      if (!mounted) return;
      if (loadedState) {
        setState(loadedState);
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
    };
  }, []);

  // Salinan state terbaru yang bisa dibaca sinkron (mis. dua ketukan "Bayar" beruntun).
  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  const commitState = useCallback(
    (updater: (prev: KmhAppState) => KmhAppState, triggerBgSync = false) => {
      setState((prev) => {
        const next = updater(prev);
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

  /**
   * Nomor nota unik per hari: INV-YYYYMMDD-001, -002, ...
   * Diambil dari nomor terbesar hari itu (bukan jumlah semua nota), sehingga tidak
   * berulang setelah reset, sinkron tarik, atau ketukan ganda.
   */
  const nextInvoiceNumber = useCallback((): string => {
    const now = new Date();
    const dayPrefix = makeInvoiceNo(0, now).replace(/-000$/, '');
    const datePart = dayPrefix.split('-')[1];
    const maxExisting = stateRef.current.sales.reduce((max, s) => {
      const m = s.invoiceNumber.match(/^[A-Z]+-(\d{8})-(\d+)$/);
      return m && m[1] === datePart ? Math.max(max, parseInt(m[2], 10)) : max;
    }, 0);
    const seq = Math.max(maxExisting, invoiceSeqRef.current[datePart] || 0) + 1;
    invoiceSeqRef.current[datePart] = seq;
    return makeInvoiceNo(seq, now);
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
      const discount = Math.min(
        grossSubtotal,
        Math.max(0, Math.round(payload.discountAmount || 0))
      );
      const saleLines: SaleLineRecord[] = payload.lines.map((ln) => {
        const subtotal = ln.unitPrice * ln.quantity;
        const totalHpp = ln.hppKnown ? ln.effectiveUnitHpp * ln.quantity : 0;
        // Bagi hasil dihitung dari uang yang benar-benar diterima: diskon nota dibagi
        // proporsional ke tiap baris sebelum persentase bagi hasil diterapkan.
        const lineDiscount = grossSubtotal > 0 ? (discount * subtotal) / grossSubtotal : 0;
        const operatorShareAmount = Math.round(
          ((subtotal - lineDiscount) * (ln.operatorSharePercent || 0)) / 100
        );
        return {
          ...ln,
          subtotal,
          totalHpp,
          operatorShareAmount,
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
        customerName: payload.customerName?.trim() || undefined,
        customerPhone: payload.customerPhone?.trim() || undefined,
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
        // 1. Potong stok barang jadi atau bahan baku resep (BOM) tanpa pernah menggagalkan transaksi
        const updatedCatalog = prev.catalog.map((cat) => {
          const soldLine = saleLines.find((sl) => sl.catalogItemId === cat.id);
          if (!soldLine || cat.kind !== 'barang_jadi') return cat;
          return {
            ...cat,
            finishedStock: Math.max(0, cat.finishedStock - soldLine.quantity),
          };
        });

        const materialDeductions = new Map<string, number>();
        saleLines.forEach((sl) => {
          const cat = prev.catalog.find((c) => c.id === sl.catalogItemId);
          if (!cat || !cat.autoDeductBom || !cat.recipeId) return;
          const recipe = prev.recipes.find((r) => r.id === cat.recipeId);
          if (!recipe) return;
          const portions = Math.max(1, recipe.yieldPortions || 1);
          recipe.ingredients.forEach((ing) => {
            const used = (ing.amount * sl.quantity) / portions;
            // Bahan olahan (Espresso, Susu Creamer) dipecah ke bahan dasarnya:
            // 40 ml Espresso -> 13 g Biji Kopi, dst.
            explodeMaterialUsage(ing.rawMaterialId, used, prev.materials, materialDeductions);
          });
        });

        const newMutations = [...prev.stockMutations];
        const updatedMaterials = prev.materials.map((mat) => {
          const usedQty = materialDeductions.get(mat.id);
          if (!usedQty) return mat;
          let booth = mat.stockBooth;
          let base = mat.stockBasecamp;
          if (payload.stockSource === 'booth') {
            if (booth >= usedQty) {
              booth -= usedQty;
            } else {
              const rem = usedQty - booth;
              booth = 0;
              base = Math.max(0, base - rem);
            }
          } else {
            if (base >= usedQty) {
              base -= usedQty;
            } else {
              const rem = usedQty - base;
              base = 0;
              booth = Math.max(0, booth - rem);
            }
          }
          newMutations.unshift({
            id: makeUid('mut'),
            createdAt: nowIso,
            rawMaterialId: mat.id,
            rawMaterialName: mat.name,
            mutationType: 'pakai_kasir_resep',
            quantityRecipeUnit: -Math.round(usedQty * 100) / 100,
            recipeUnit: mat.recipeUnit,
            totalCostImpact: Math.round(usedQty * mat.costPerRecipeUnit),
            location: payload.stockSource,
            note: `Pemakaian resep otomatis Nota ${newSale.invoiceNumber}`,
            recordedBy: payload.cashierName,
            referenceId: newSale.id,
          });
          return { ...mat, stockBooth: booth, stockBasecamp: base };
        });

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
              description: `${isPoDebt ? 'DP Pre-Order' : 'Penjualan Kasir'} ${newSale.invoiceNumber}`,
              referenceId: newSale.id,
              recordedBy: payload.cashierName,
              syncedToSheets: false,
            });
          });
        }

        return {
          ...prev,
          catalog: updatedCatalog,
          materials: updatedMaterials,
          stockMutations: newMutations,
          sales: [newSale, ...prev.sales],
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

        // 1. Kembalikan stok barang jadi
        const catalog = prev.catalog.map((cat) => {
          if (cat.kind !== 'barang_jadi') return cat;
          const qty = sale.lines
            .filter((l) => l.catalogItemId === cat.id)
            .reduce((acc, l) => acc + l.quantity, 0);
          return qty > 0 ? { ...cat, finishedStock: cat.finishedStock + qty } : cat;
        });

        // 2. Kembalikan bahan baku yang dipotong resep (nota lama dicocokkan lewat catatan)
        const usedMutations = prev.stockMutations.filter(
          (m) =>
            m.mutationType === 'pakai_kasir_resep' &&
            (m.referenceId === sale.id ||
              (!m.referenceId && m.note.endsWith(`Nota ${sale.invoiceNumber}`)))
        );
        const returnMutations: StockMutation[] = [];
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
            eventName: eventName.trim() || 'Toko',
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
        return {
          ...prev,
          shifts: prev.shifts.map((s) =>
            s.id === active.id
              ? {
                  ...s,
                  status: 'closed' as const,
                  closedAt: new Date().toISOString(),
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
                  ? 'Mutasi stok Basecamp Rungkut -> Stan Bazar'
                  : 'Pengembalian sisa stok Stan Bazar -> Basecamp',
              recordedBy: 'Tim Logistik KMH',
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

        const costImpact = Math.round(Math.abs(delta) * mat.costPerRecipeUnit);
        return {
          ...prev,
          materials: prev.materials.map((m) =>
            m.id !== mat.id ? m : { ...m, stockBasecamp: cleanBase, stockBooth: cleanBooth }
          ),
          stockMutations: [
            {
              id: makeUid('mut'),
              createdAt: nowIso,
              rawMaterialId: mat.id,
              rawMaterialName: mat.name,
              mutationType: 'stok_opname_waste',
              quantityRecipeUnit: delta,
              recipeUnit: mat.recipeUnit,
              totalCostImpact: costImpact,
              location: 'basecamp',
              note: reason.trim() || 'Penyesuaian fisik Stok Opname',
              recordedBy: 'Pengurus',
            },
            ...prev.stockMutations,
          ],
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
      }), true);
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
      }), true);
    },
    [commitState]
  );

  const addCatalogMenuItem = useCallback(
    (item: Omit<CatalogMenuItem, 'id'>) => {
      commitState((prev) => ({
        ...prev,
        catalog: [...prev.catalog, { ...item, id: makeUid('cat') }],
      }), true);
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
    }) => {
      const cleanAmount = Math.max(0, Math.round(params.amount || 0));
      if (cleanAmount <= 0) return;
      const nowIso = new Date().toISOString();
      const { usefulLifeMonths, ...entryParams } = params;
      const ledgerId = makeUid('led');
      const isAssetPurchase = params.direction === 'out' && params.category === 'pembelian_alat_aset';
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
            syncedToSheets: false,
          },
          ...prev.cashLedger,
        ],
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
              recordedBy: 'Bendahara KMH',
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
              recordedBy: 'Bendahara KMH',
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
              description: `Pelunasan Piutang Nota ${target.invoiceNumber} (${target.customerName || 'Pelanggan'})`,
              referenceId: target.id,
              recordedBy: 'Bendahara KMH',
            },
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
              recordedBy: 'Bendahara KMH',
            },
            ...prev.cashLedger,
          ],
        };
      }, true);
    },
    [commitState]
  );

  const computeSakReport = useCallback(
    (unitFilter: string, period?: ReportPeriod): SakReportSummary => {
      const isAll = !unitFilter || unitFilter === 'all';
      // Saat difilter per unit, hanya entri milik unit itu yang dihitung. Entri "semua unit"
      // (biaya bersama) dilaporkan terpisah agar jumlah laporan per unit tidak melebihi total.
      const ledgerMatchesUnit = (unitId: string) => isAll || unitId === unitFilter;

      let grossRevenue = 0;
      let totalDiscounts = 0;
      let soldItemsHpp = 0;
      let operatorShareExpense = 0;
      let hasEstimatedOrUnsetHpp = false;

      state.sales
        .filter((sale) => isActiveSale(sale) && inPeriod(sale.createdAt, period))
        .forEach((sale) => {
          const matchingLines = isAll
            ? sale.lines
            : sale.lines.filter((l) => l.unitId === unitFilter);
          if (matchingLines.length === 0) return;

          const sub = matchingLines.reduce((acc, l) => acc + l.subtotal, 0);
          grossRevenue += sub;
          if (sale.subtotal > 0 && sale.discountAmount > 0) {
            totalDiscounts += Math.round((sale.discountAmount * sub) / sale.subtotal);
          }
          soldItemsHpp += matchingLines.reduce((acc, l) => acc + l.totalHpp, 0);
          operatorShareExpense += matchingLines.reduce((acc, l) => acc + l.operatorShareAmount, 0);
          if (matchingLines.some((l) => !l.hppKnown)) {
            hasEstimatedOrUnsetHpp = true;
          }
        });

      // Selisih stok opname: kekurangan (rusak/hilang) menambah HPP, kelebihan menguranginya.
      const wasteMaterialCost = state.stockMutations
        .filter((m) => {
          if (m.mutationType !== 'stok_opname_waste' || m.quantityRecipeUnit === 0) return false;
          if (!inPeriod(m.createdAt, period)) return false;
          if (isAll) return true;
          const mat = state.materials.find((x) => x.id === m.rawMaterialId);
          return mat?.unitId === unitFilter;
        })
        .reduce(
          (acc, m) => acc + (m.quantityRecipeUnit < 0 ? m.totalCostImpact : -m.totalCostImpact),
          0
        );

      const netRevenue = Math.max(0, grossRevenue - totalDiscounts);
      const totalCogsHpp = soldItemsHpp + wasteMaterialCost;
      const grossProfit = netRevenue - totalCogsHpp;

      // Tidak dihitung sebagai beban: belanja bahan (sudah jadi persediaan/HPP), bagi hasil
      // (sudah diakui per nota), pelunasan utang, beli aset, dan pindah dompet.
      const nonDoubleCountCategories = new Set<CashCategory>([
        'belanja_bahan_baku',
        'bagi_hasil_anggota',
        'pembayaran_utang_supplier',
        'pembelian_alat_aset',
        'transfer_antar_dompet',
      ]);

      const expenseEntries = state.cashLedger.filter(
        (c) =>
          c.direction === 'out' &&
          c.activity === 'operasi' &&
          !c.isInternalTransfer &&
          !nonDoubleCountCategories.has(c.category) &&
          inPeriod(c.createdAt, period)
      );
      const operatingExpenses = expenseEntries
        .filter((c) => ledgerMatchesUnit(c.unitId))
        .reduce((acc, c) => acc + c.amount, 0);
      const sharedOperatingExpenses = isAll
        ? 0
        : expenseEntries.filter((c) => c.unitId === 'all').reduce((acc, c) => acc + c.amount, 0);

      // Penyusutan aset tetap (garis lurus) dalam periode laporan.
      const nowIso = new Date().toISOString();
      const periodEnd = period?.to && period.to < nowIso ? period.to : nowIso;
      const fixedAssets: FixedAsset[] = state.fixedAssets || [];
      const depreciationExpense = fixedAssets
        .filter((a) => ledgerMatchesUnit(a.unitId))
        .reduce((acc, a) => acc + depreciationInPeriod(a, period?.from, periodEnd), 0);

      const netProfit = grossProfit - operatorShareExpense - operatingExpenses - depreciationExpense;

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
      const cashOutInvesting = sumCash('out', 'investasi');
      const cashInFinancing = sumCash('in', 'pendanaan');
      const cashOutFinancing = sumCash('out', 'pendanaan');

      // Posisi Keuangan (Neraca) = posisi saat ini, selalu gabungan semua unit.
      const totalCashAndBank = Object.values(walletBalances).reduce((a, b) => a + b, 0);
      const totalReceivablesPo = state.sales
        .filter(isActiveSale)
        .reduce((acc, s) => acc + s.remainingDebt, 0);
      const equipmentAssetValue =
        state.equipmentAssetValue + fixedAssets.reduce((acc, a) => acc + bookValue(a, nowIso), 0);
      const rawMaterialInventory = state.materials
        .filter((m) => !isIntermediateMaterial(m))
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
      const totalAssets =
        totalCashAndBank +
        totalReceivablesPo +
        totalInventoryValue +
        equipmentAssetValue;

      const totalPayablesSupplier = state.payables.reduce(
        (acc, p) => acc + Math.max(0, p.totalAmount - p.paidAmount),
        0
      );
      // Bagi hasil petugas yang sudah diakui sebagai beban tapi belum dicairkan = utang.
      const totalShareAccrued = state.sales
        .filter(isActiveSale)
        .reduce((acc, s) => acc + s.totalOperatorShare, 0);
      const totalSharePaid = state.cashLedger
        .filter((c) => c.direction === 'out' && c.category === 'bagi_hasil_anggota')
        .reduce((acc, c) => acc + c.amount, 0);
      const totalOperatorSharePayable = Math.max(0, totalShareAccrued - totalSharePaid);
      const totalLiabilities = totalPayablesSupplier + totalOperatorSharePayable;
      const netEquity = totalAssets - totalLiabilities;

      return {
        grossRevenue,
        totalDiscounts,
        netRevenue,
        soldItemsHpp,
        wasteMaterialCost,
        totalCogsHpp,
        hasEstimatedOrUnsetHpp,
        grossProfit,
        operatorShareExpense,
        operatingExpenses,
        depreciationExpense,
        sharedOperatingExpenses,
        netProfit,
        cashInOperating,
        cashOutOperating,
        netCashOperating,
        cashOutInvesting,
        cashInFinancing,
        cashOutFinancing,
        totalCashAndBank,
        totalReceivablesPo,
        totalInventoryValue,
        equipmentAssetValue,
        totalAssets,
        totalPayablesSupplier,
        totalOperatorSharePayable,
        totalLiabilities,
        netEquity,
      };
    },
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

  const resetDemoOrEmpty = useCallback((mode: 'demo' | 'clean', scenario: DemoScenario = 'produk') => {
    setState((prev) => {
      const fresh =
        mode === 'demo'
          ? createDemoState(scenario)
          : createCleanProductionState(prev.businessName || 'Usaha Saya');
      stateRef.current = fresh;
      saveKmhState(fresh);
      return fresh;
    });
  }, []);

  const completeBusinessSetup = useCallback(
    (businessName: string, mode: 'demo' | 'clean', scenario: DemoScenario = 'produk') => {
      const demo = mode === 'demo' ? createDemoState(scenario) : null;
      // Data contoh tanpa nama usaha tetap memakai nama contohnya.
      const name = businessName.trim() || demo?.businessName || 'Usaha Saya';
      const fresh = demo ? { ...demo, businessName: name } : createCleanProductionState(name);
      setState(fresh);
      saveKmhState(fresh);
      setPrinter((prev) => {
        const next = { ...prev, shopHeaderName: prev.shopHeaderName || name.toUpperCase() };
        savePrinterSettings(next);
        return next;
      });
      setNeedsSetup(false);
    },
    []
  );

  const updateBusinessName = useCallback(
    (name: string) => {
      commitState((prev) => ({ ...prev, businessName: name }));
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
        const usesComposition = draft.kind !== 'barang_jadi' && validIngredients.length > 0;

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

        const manualHpp = Math.max(0, Math.round(draft.manualHpp || 0));
        const item: CatalogMenuItem = {
          id: itemId,
          sku: existing?.sku || `MN-${String(prev.catalog.length + 1).padStart(3, '0')}`,
          name: draft.name.trim(),
          shortSpokenName: (draft.shortSpokenName?.trim() || draft.name.trim()).slice(0, 24),
          unitId: draft.unitId,
          kind: draft.kind,
          sellingPrice: Math.max(0, Math.round(draft.sellingPrice || 0)),
          hppMode: usesComposition ? 'recipe_auto' : manualHpp > 0 ? 'manual' : 'unset',
          manualHpp,
          recipeId,
          autoDeductBom: usesComposition,
          finishedStock:
            draft.kind === 'barang_jadi' ? Math.max(0, Math.round(draft.finishedStock || 0)) : 0,
          minFinishedStock: existing?.minFinishedStock ?? 3,
          unitLabel: draft.unitLabel.trim() || 'pcs',
          operatorSharePercent: Math.min(100, Math.max(0, draft.operatorSharePercent || 0)),
          active: draft.active ?? existing?.active ?? true,
        };

        return {
          ...prev,
          recipes,
          catalog: existing
            ? prev.catalog.map((c) => (c.id === itemId ? item : c))
            : [...prev.catalog, item],
        };
      }, true);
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
      transferStockBasecampBooth,
      recordStockOpnameAdjustment,
      addRawMaterial,
      addSupplier,
      addOrUpdateRecipe,
      updateCatalogItemPricing,
      addCatalogMenuItem,
      addManualCashEntry,
      transferBetweenWallets,
      settleCustomerReceivable,
      settleSupplierPayable,
      computeSakReport,
      pushSyncToGoogleSheets,
      pullSyncFromGoogleSheets,
      resetDemoOrEmpty,
      needsSetup,
      completeBusinessSetup,
      updateBusinessName,
      addBusinessUnit,
      renameBusinessUnit,
      saveMenuItem,
      deleteMenuItem,
    }),
    [
      ready,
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
      transferStockBasecampBooth,
      recordStockOpnameAdjustment,
      addRawMaterial,
      addSupplier,
      addOrUpdateRecipe,
      updateCatalogItemPricing,
      addCatalogMenuItem,
      addManualCashEntry,
      transferBetweenWallets,
      settleCustomerReceivable,
      settleSupplierPayable,
      computeSakReport,
      pushSyncToGoogleSheets,
      pullSyncFromGoogleSheets,
      resetDemoOrEmpty,
      needsSetup,
      completeBusinessSetup,
      updateBusinessName,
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
