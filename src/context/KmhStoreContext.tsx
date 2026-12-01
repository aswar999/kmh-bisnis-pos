import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  AccessibilitySettings,
  CartLine,
  CashCategory,
  CashFlowActivity,
  CatalogMenuItem,
  GoogleSheetsDirectConfig,
  HppMode,
  KmhAppState,
  PaymentMethod,
  PrinterSettings,
  RawMaterial,
  RecipeSop,
  SaleLineRecord,
  SaleTransaction,
  Supplier,
} from '../types/models';
import {
  createCleanProductionState,
  createInitialKmhState,
  DEFAULT_A11Y_SETTINGS,
  DEFAULT_GOOGLE_SHEETS_CONFIG,
  DEFAULT_PRINTER_SETTINGS,
} from '../data/seedData';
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
  makeInvoiceNo,
  makeUid,
  resolveMenuItemHppAndRecommendation,
} from '../utils/formatters';
import {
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
  openNewShift: (cashierName: string, eventName: string, openingCash: number, stockSource: 'booth' | 'basecamp') => void;
  closeActiveShift: (actualClosingCash: number, notes?: string) => void;
  // Supply Chain
  restockRawMaterial: (payload: RestockPayload) => void;
  transferStockBasecampBooth: (rawMaterialId: string, amountRecipeUnit: number, direction: 'to_booth' | 'to_basecamp') => void;
  recordStockOpnameAdjustment: (rawMaterialId: string, actualBasecampQty: number, actualBoothQty: number, reason: string) => void;
  addRawMaterial: (mat: Omit<RawMaterial, 'id'>) => void;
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
  }) => void;
  transferBetweenWallets: (fromWalletId: string, toWalletId: string, amount: number, note: string) => void;
  settleCustomerReceivable: (saleId: string, amount: number, walletId: string) => void;
  settleSupplierPayable: (payableId: string, amount: number, walletId: string) => void;
  // Laporan SAK EMKM & Google Sheets Sync
  computeSakReport: (unitFilter: string) => SakReportSummary;
  pushSyncToGoogleSheets: () => Promise<{ ok: boolean; message: string }>;
  pullSyncFromGoogleSheets: () => Promise<{ ok: boolean; message: string }>;
  resetDemoOrEmpty: (mode: 'demo' | 'clean') => void;
}

const KmhContext = createContext<KmhContextValue | null>(null);

export const KmhStoreProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [ready, setReady] = useState(false);
  const [state, setState] = useState<KmhAppState>(() => createInitialKmhState());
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
      setState(loadedState);
      setPrinter(loadedPrinter);
      setA11y(loadedA11y);
      setSheetsConfig(loadedSheets);
      setReady(true);
    })();
    return () => {
      mounted = false;
    };
  }, []);

  const commitState = useCallback(
    (updater: (prev: KmhAppState) => KmhAppState, triggerBgSync = false) => {
      setState((prev) => {
        const next = updater(prev);
        saveKmhState(next);
        if (
          triggerBgSync &&
          sheetsConfig.autoSyncBackground &&
          sheetsConfig.accessToken.trim() &&
          sheetsConfig.spreadsheetId.trim() &&
          sheetsConfig.drivePermissionRole !== 'reader'
        ) {
          syncPushToGoogleSheetsV4(next, sheetsConfig).then((res) => {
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
      const saleLines: SaleLineRecord[] = payload.lines.map((ln) => {
        const subtotal = ln.unitPrice * ln.quantity;
        const totalHpp = ln.hppKnown ? ln.effectiveUnitHpp * ln.quantity : 0;
        const operatorShareAmount = Math.round((subtotal * (ln.operatorSharePercent || 0)) / 100);
        return {
          ...ln,
          subtotal,
          totalHpp,
          operatorShareAmount,
        };
      });

      const subtotal = saleLines.reduce((acc, l) => acc + l.subtotal, 0);
      const discount = Math.min(subtotal, Math.max(0, Math.round(payload.discountAmount || 0)));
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

      const activeShift = state.shifts.find((s) => s.status === 'open');
      const newSale: SaleTransaction = {
        id: makeUid('sal'),
        invoiceNumber: makeInvoiceNo(state.sales.length + 1),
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
        amountPaid: isPoDebt ? paidRaw : Math.max(paidRaw, totalAmount),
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
            materialDeductions.set(
              ing.rawMaterialId,
              (materialDeductions.get(ing.rawMaterialId) || 0) + used
            );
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
          });
          return { ...mat, stockBooth: booth, stockBasecamp: base };
        });

        const updatedLedger = [...prev.cashLedger];
        if (cashReceivedNet > 0) {
          const distinctUnits = Array.from(new Set(saleLines.map((l) => l.unitId)));
          updatedLedger.unshift({
            id: makeUid('led'),
            createdAt: nowIso,
            direction: 'in',
            activity: 'operasi',
            category: 'penjualan_kasir',
            unitId: distinctUnits.length === 1 ? distinctUnits[0] : 'all',
            walletId: payload.walletId,
            amount: cashReceivedNet,
            description: `${isPoDebt ? 'DP Pre-Order' : 'Penjualan Kasir'} ${newSale.invoiceNumber}`,
            referenceId: newSale.id,
            recordedBy: payload.cashierName,
            syncedToSheets: false,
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
    [commitState, state.sales.length, state.shifts]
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
            cashierName: cashierName.trim() || 'Kasir KMH',
            eventName: eventName.trim() || 'Basecamp Rungkut',
            stockSource,
            openingCash: Math.max(0, Math.round(openingCash || 0)),
            status: 'open',
          },
          ...prev.shifts.map((s) =>
            s.status === 'open' ? { ...s, status: 'closed' as const, closedAt: new Date().toISOString() } : s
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
        const cashSalesInShift = prev.sales
          .filter((sl) => sl.shiftId === active.id && sl.paymentMethod === 'tunai')
          .reduce((sum, sl) => sum + sl.totalAmount, 0);
        const expected = active.openingCash + cashSalesInShift;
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
        const newAvgUnitCost =
          existingTotalQty + addedRecipeQty > 0
            ? Math.round(
                (existingTotalQty * mat.costPerRecipeUnit + totalPurchaseCost) /
                  (existingTotalQty + addedRecipeQty)
              )
            : Math.round(payload.pricePerPack / Math.max(1, mat.conversionFactor));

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
              recordedBy: 'Pengurus KMH',
            },
            ...prev.stockMutations,
          ],
        };
      }, true);
    },
    [commitState]
  );

  const addRawMaterial = useCallback(
    (mat: Omit<RawMaterial, 'id'>) => {
      commitState((prev) => ({
        ...prev,
        materials: [...prev.materials, { ...mat, id: makeUid('mat') }],
      }), true);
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
    }) => {
      const cleanAmount = Math.max(0, Math.round(params.amount || 0));
      if (cleanAmount <= 0) return;
      commitState((prev) => ({
        ...prev,
        equipmentAssetValue:
          params.direction === 'out' && params.category === 'pembelian_alat_aset'
            ? prev.equipmentAssetValue + cleanAmount
            : prev.equipmentAssetValue,
        cashLedger: [
          {
            id: makeUid('led'),
            createdAt: new Date().toISOString(),
            ...params,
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
    (unitFilter: string): SakReportSummary => {
      const isAll = !unitFilter || unitFilter === 'all';
      let grossRevenue = 0;
      let totalDiscounts = 0;
      let soldItemsHpp = 0;
      let operatorShareExpense = 0;
      let hasEstimatedOrUnsetHpp = false;

      state.sales.forEach((sale) => {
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

      const wasteMaterialCost = state.stockMutations
        .filter((m) => {
          if (m.mutationType !== 'stok_opname_waste' || m.quantityRecipeUnit >= 0) return false;
          if (isAll) return true;
          const mat = state.materials.find((x) => x.id === m.rawMaterialId);
          return mat?.unitId === unitFilter;
        })
        .reduce((acc, m) => acc + m.totalCostImpact, 0);

      const netRevenue = Math.max(0, grossRevenue - totalDiscounts);
      const totalCogsHpp = soldItemsHpp + wasteMaterialCost;
      const grossProfit = netRevenue - totalCogsHpp;

      // Beban operasional di luar HPP bahan baku, bagi hasil (sudah dihitung akrual per nota), dan pelunasan pokok utang
      const nonDoubleCountCategories = new Set<CashCategory>([
        'belanja_bahan_baku',
        'bagi_hasil_anggota',
        'pembayaran_utang_supplier',
        'pembelian_alat_aset',
        'transfer_antar_dompet',
      ]);

      const operatingExpenses = state.cashLedger
        .filter(
          (c) =>
            c.direction === 'out' &&
            c.activity === 'operasi' &&
            !c.isInternalTransfer &&
            !nonDoubleCountCategories.has(c.category) &&
            (isAll || c.unitId === unitFilter || c.unitId === 'all')
        )
        .reduce((acc, c) => acc + c.amount, 0);

      const netProfit = grossProfit - operatorShareExpense - operatingExpenses;

      // Arus Kas 3 Aktivitas (Riil Kas Masuk/Keluar)
      const filteredCash = state.cashLedger.filter(
        (c) => !c.isInternalTransfer && (isAll || c.unitId === unitFilter || c.unitId === 'all')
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

      // Posisi Keuangan (Neraca Sederhana)
      const totalCashAndBank = Object.values(walletBalances).reduce((a, b) => a + b, 0);
      const totalReceivablesPo = state.sales.reduce((acc, s) => acc + s.remainingDebt, 0);
      const rawMaterialInventory = state.materials.reduce(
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
        state.equipmentAssetValue;

      const totalPayablesSupplier = state.payables.reduce(
        (acc, p) => acc + Math.max(0, p.totalAmount - p.paidAmount),
        0
      );
      const netEquity = totalAssets - totalPayablesSupplier;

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
        equipmentAssetValue: state.equipmentAssetValue,
        totalAssets,
        totalPayablesSupplier,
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
      updateSheetsConfig({ lastSyncMessage: res.message });
    }
    return { ok: res.ok, message: res.message };
  }, [state, sheetsConfig, updateSheetsConfig]);

  const pullSyncFromGoogleSheets = useCallback(async () => {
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
      updateSheetsConfig({ lastSyncMessage: res.message });
    }
    return { ok: res.ok, message: res.message };
  }, [sheetsConfig, updateSheetsConfig]);

  const resetDemoOrEmpty = useCallback((mode: 'demo' | 'clean') => {
    const fresh = mode === 'demo' ? createInitialKmhState() : createCleanProductionState();
    setState(fresh);
    saveKmhState(fresh);
  }, []);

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
    ]
  );

  return <KmhContext.Provider value={value}>{children}</KmhContext.Provider>;
};

export function useKmhStore(): KmhContextValue {
  const ctx = useContext(KmhContext);
  if (!ctx) throw new Error('useKmhStore wajib dipakai di dalam KmhStoreProvider');
  return ctx;
}
