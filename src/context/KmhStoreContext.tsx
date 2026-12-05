import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import {
  AccessibilitySettings,
  BusinessUnitType,
  CatalogMenuItem,
  GoogleSheetsDirectConfig,
  HppMode,
  KmhAppState,
  OverheadSettings,
  PackUnit,
  DiscountShareBasis,
  PrinterSettings,
  RawMaterial,
  RecipeSop,
  SaleTransaction,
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
import { applyMarkDelivered, applyRestockGood, RestockGoodPayload } from '../utils/ledgerOps';
import { nextShopHeader } from '../utils/escpos';
import type { EventDraft, EventShareSettings } from '../utils/eventShare';
import { applyOpeningBalances, OpeningPayload } from '../utils/openingBalances';
import { setFeedbackPrefs } from '../services/sounds';
import { notify } from '../services/a11yFeedback';
import {
  loadA11ySettings,
  loadGoogleSheetsConfig,
  loadKmhState,
  loadDeviceCode,
  onStorageMigration,
  onStorageProblem,
  migrateKmhState,
  loadPrinterSettings,
  saveA11ySettings,
  saveGoogleSheetsConfig,
  saveKmhState,
  savePrinterSettings,
} from '../services/localSqliteStore';
import {
  makeInvoiceNo,
  nextInvoiceSeq,
  cleanDeviceCode,
  makeUid,
  formatWaktuSingkat,
} from '../utils/formatters';
import {
  isGoogleTokenExpired,
  syncPullFromGoogleSheetsV4,
  syncPushToGoogleSheetsV4,
} from '../services/googleSheetsDirectSync';
import { actorName } from '../utils/defaults';
import { reconcileStockChange, reconcileStockFull } from '../utils/stockLedger';
import { applyProduction, ProductionPayload } from '../utils/production';
import {
  applyAddBusinessUnit,
  applyAddCatalogItem,
  applyAddMaterial,
  applyAddPackUnit,
  applyRemovePackUnit,
  applyAddSupplier,
  applyBusinessLocation,
  applyBusinessName,
  applyCancelEventPayout,
  applyCatalogPricing,
  applyCheckoutSale,
  applyCloseShift,
  applyDeleteMenuItem,
  applyDeletePromo,
  applyDiscountShareBasis,
  applyEntryAttachments,
  applyEventDraft,
  applyEventPayout,
  applyEventShareSettings,
  applyLeftoverWaste,
  applyManualCashEntry,
  applyMakeProducedGood,
  applyMaterialMinStock,
  applyOpenShift,
  applyOrderSchedule,
  applyOverheadSettings,
  applyPlannedEvent,
  applyRecipe,
  applyRenameBusinessUnit,
  applyRestockMaterial,
  applySaveMenuItem,
  applySavePromo,
  applySettleOpeningReceivable,
  applySettlePayable,
  applySettleReceivable,
  applyStockOpname,
  applyTransferStock,
  applyUseOpeningDeposit,
  applyVoidSale,
  applyWalletTransfer,
  prepareCheckout,
  checkVoidSale,
  placeNameTaken,
} from '../store/ops';
import type { CheckoutPayload, LeftoverWastePayload, ManualCashPayload, MenuItemDraft, PromoDraft, RestockPayload } from '../store/ops';
/** Jeda kirim cadangan otomatis: transaksi dalam jeda ini digabung jadi satu kiriman. */
const AUTO_PUSH_DELAY_MS = 60_000;

export type { CheckoutPayload, MenuItemDraft, RestockPayload } from '../store/ops';

export type { ReportPeriod, SakReportSummary };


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
  // Resep & Katalog Produk (HPP Fleksibel)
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
  addManualCashEntry: (params: ManualCashPayload) => void;
  /** Menambah atau mengganti foto bukti pada catatan uang yang sudah ada. */
  setEntryAttachments: (entryId: string, attachments: string[]) => void;
  transferBetweenWallets: (fromWalletId: string, toWalletId: string, amount: number, note: string) => void;
  settleCustomerReceivable: (saleId: string, amount: number, walletId: string) => void;
  settleSupplierPayable: (payableId: string, amount: number, walletId: string) => void;
  // Laporan SAK EMKM & Google Sheets Sync
  computeSakReport: (unitFilter: string, period?: ReportPeriod) => SakReportSummary;
  pushSyncToGoogleSheets: () => Promise<{ ok: boolean; message: string }>;
  /** confirm menerima ringkasan isi cadangan; data HP hanya diganti bila jawabannya ya. */
  pullSyncFromGoogleSheets: (
    confirm?: (summary: string) => Promise<boolean>
  ) => Promise<{ ok: boolean; message: string; cancelled?: boolean }>;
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
  /** Potong sisa tagihan nota dengan uang muka pelanggan dari saldo awal. */
  spendOpeningDeposit: (depositId: string, saleId: string) => void;
  /** Membuat acara sebelum hari H. Mengembalikan false bila nama sudah ada. */
  addPlannedEvent: (name: string, opts?: { kind?: 'acara' | 'lokasi'; date?: string; endDate?: string }) => boolean;
  /** Sisa barang rusak, basi, atau dibuang: stok berkurang, modalnya jadi kerugian (dan beban acara bila ada). */
  recordLeftoverWaste: (p: LeftoverWastePayload) => { ok: boolean; message: string };
  /** Ubah jadwal ambil atau kirim satu pesanan. */
  updateOrderSchedule: (saleId: string, p: { dueAt: string; dueTime?: string; deliveryNote?: string }) => void;
  /** Batas stok menipis satu bahan (satuan resep). 0 = hanya diingatkan saat habis. */
  setMaterialMinStock: (materialId: string, qty: number) => void;
  /** Tambah atau ganti kemasan bahan, mis. dus berisi 24 botol. */
  addMaterialPackUnit: (materialId: string, pack: PackUnit) => void;
  removeMaterialPackUnit: (materialId: string, name: string) => void;
  /** Catat Produksi: racikan atau barang jadi buatan sendiri dibuat lebih dulu. */
  recordProduction: (p: ProductionPayload) => { ok: boolean; message: string };
  /** Simpan promo baru (tanpa id) atau ubah promo yang ada. */
  savePromo: (p: PromoDraft) => void;
  /** Hapus promo. Nota lama tetap menyimpan nama promonya. */
  deletePromo: (id: string) => void;
  /** Cara menghitung bagi hasil saat ada diskon, untuk nota berikutnya. */
  setDiscountShareBasis: (basis: DiscountShareBasis) => void;
  setBlockSaleWhenOut: (on: boolean) => void;
  /** Racikan dijadikan barang yang dibuat lebih dulu, supaya bisa dicatat lewat Catat Produksi. */
  makeProducedGood: (itemId: string) => void;
  saveEventDraft: (eventName: string, draft: EventDraft | null) => void;
  /** Membatalkan pencairan bagi hasil acara: uangnya dicatat kembali ke dompet asal. */
  cancelEventPayout: (ledgerId: string, recordedBy: string) => void;
  /** Mencatat pencairan bagi hasil acara: satu uang keluar per orang. */
  recordEventPayout: (eventName: string, walletId: string, rows: { name: string; amount: number }[], recordedBy: string) => void;
  addBusinessUnit: (name: string, type: BusinessUnitType) => string;
  renameBusinessUnit: (unitId: string, name: string) => void;
  // Produk + komposisi bahan (resep sederhana) dalam satu langkah
  saveMenuItem: (draft: MenuItemDraft) => string;
  /** Produk terbaru dari data yang sudah tersimpan, juga yang baru dibuat sebelum layar digambar ulang. */
  peekCatalogItem: (id: string) => CatalogMenuItem | undefined;
  deleteMenuItem: (itemId: string) => void;
}

const KmhContext = createContext<KmhContextValue | null>(null);

/** Ringkasan isi cadangan dibandingkan data di HP, untuk konfirmasi sebelum Tarik Data. */
export function describePulledBackup(pulled: KmhAppState, current: KmhAppState): string {
  const count = (st: KmhAppState) => st.sales.filter((x) => !x.voidedAt).length;
  const latest = [...pulled.sales.map((x) => x.createdAt), ...pulled.cashLedger.map((c) => c.createdAt)]
    .filter(Boolean)
    .sort()
    .pop();
  return [
    `Cadangan di Spreadsheet: ${pulled.businessName || 'tanpa nama usaha'}, ${count(pulled)} nota${latest ? `, catatan terakhir ${formatWaktuSingkat(latest)}` : ''}.`,
    `Data di HP sekarang: ${count(current)} nota.`,
    'Semua data di HP akan diganti dengan isi cadangan. Catatan di HP yang belum ada di cadangan akan hilang.',
  ].join(' ');
}

export const KmhStoreProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [ready, setReady] = useState(false);
  const [preparingData, setPreparingData] = useState(false);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [state, setState] = useState<KmhAppState>(() => createCleanProductionState());
  // Sumber data terbaru yang bisa dibaca sinkron (mis. dua ketukan "Bayar" beruntun). Setiap
  // perubahan data menulis ke sini lebih dulu, lalu ke state React, supaya tidak pernah tertinggal.
  const stateRef = useRef(state);
  const replaceState = useCallback((next: KmhAppState) => {
    stateRef.current = next;
    setState(next);
  }, []);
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
    // Gagal simpan atau catatan rusak: tampil di layar dan diumumkan; pesan gagal tetap tampil sampai ditutup.
    onStorageProblem((p) => notify(p.message, p.tone, undefined, { sticky: p.tone !== 'success' }));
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
        replaceState(reconciled);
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
      onStorageProblem(null);
    };
  }, [replaceState]);


  // Kirim cadangan otomatis ke Google Sheets. Setiap transaksi hanya menandai "perlu dikirim";
  // pengiriman berjalan sekali setelah jeda, dengan data terbaru, atau saat aplikasi ditinggalkan.
  const sheetsConfigRef = useRef(sheetsConfig);
  useEffect(() => {
    sheetsConfigRef.current = sheetsConfig;
  }, [sheetsConfig]);
  const autoPushTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const commitsSincePush = useRef(0);

  const runAutoPush = useCallback(() => {
    autoPushTimer.current = null;
    const waiting = commitsSincePush.current;
    commitsSincePush.current = 0;
    if (waiting === 0) return;
    const cfg = sheetsConfigRef.current;
    const markPending = (message?: string, tokenExpired?: boolean) =>
      setSheetsConfig((c) => {
        const updated = {
          ...c,
          pendingSyncCount: (c.pendingSyncCount || 0) + waiting,
          ...(message ? { lastSyncMessage: message } : {}),
          ...(tokenExpired ? { accessTokenExpiresAt: new Date(0).toISOString() } : {}),
        };
        return updated;
      });
    const canPush =
      cfg.autoSyncBackground &&
      cfg.accessToken.trim() &&
      cfg.spreadsheetId.trim() &&
      cfg.drivePermissionRole !== 'reader' &&
      !isGoogleTokenExpired(cfg);
    if (!canPush) {
      markPending();
      return;
    }
    syncPushToGoogleSheetsV4(stateRef.current, cfg).then((res) => {
      if (!res.ok) {
        // Gagal kirim di latar: catat sebagai antrean, jangan hilang diam-diam.
        markPending(res.message, res.tokenExpired);
        return;
      }
      setSheetsConfig((c) => {
        const updated = { ...c, pendingSyncCount: 0, lastSyncedAt: res.syncedAt, lastSyncMessage: res.message };
        return updated;
      });
    });
  }, []);

  const scheduleAutoPush = useCallback(() => {
    commitsSincePush.current += 1;
    if (!autoPushTimer.current) autoPushTimer.current = setTimeout(runAutoPush, AUTO_PUSH_DELAY_MS);
  }, [runAutoPush]);

  // Aplikasi ditinggalkan: kirim yang masih menunggu sekarang, supaya cadangan tidak tertinggal.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => {
      if (st !== 'active' && autoPushTimer.current) {
        clearTimeout(autoPushTimer.current);
        runAutoPush();
      }
    });
    return () => sub.remove();
  }, [runAutoPush]);

  const commitState = useCallback(
    (updater: (prev: KmhAppState) => KmhAppState, triggerBgSync = false, stockNote?: string) => {
      // Dihitung dari data terbaru di stateRef, di luar pembaru state React: React boleh menjalankan
      // pembaru dua kali, sedangkan menyimpan dan mengirim tidak boleh terjadi dua kali.
      {
        const prev = stateRef.current;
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
        replaceState(next);
        saveKmhState(next);
      }
      // Kirim ke Google dijeda dan digabung: paling cepat semenit sekali, bukan setiap transaksi.
      if (triggerBgSync) scheduleAutoPush();
    },
    [scheduleAutoPush, replaceState]
  );

  // Pengaturan disimpan setiap berubah, di luar pembaru state React: React boleh menjalankan pembaru
  // dua kali, sedangkan menyimpan cukup sekali. Baru berjalan setelah data selesai dimuat.
  useEffect(() => {
    if (ready) savePrinterSettings(printer);
  }, [ready, printer]);
  useEffect(() => {
    if (ready) saveA11ySettings(a11y);
  }, [ready, a11y]);
  useEffect(() => {
    if (ready) saveGoogleSheetsConfig(sheetsConfig);
  }, [ready, sheetsConfig]);

  const updatePrinter = useCallback((patch: Partial<PrinterSettings>) => {
    setPrinter((prev) => {
      const next = { ...prev, ...patch };
      return next;
    });
  }, []);

  const updateA11y = useCallback((patch: Partial<AccessibilitySettings>) => {
    setA11y((prev) => {
      const next = { ...prev, ...patch };
      return next;
    });
  }, []);

  const updateSheetsConfig = useCallback((patch: Partial<GoogleSheetsDirectConfig>) => {
    setSheetsConfig((prev) => {
      const next = { ...prev, ...patch };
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
      // Penjualan yang lupa dicatat diberi tanggal kejadian; lihat prepareCheckout.
      const { sale: newSale, ctx } = prepareCheckout(stateRef.current, payload, {
        recordedNow: new Date().toISOString(),
        makeId: makeUid,
        invoiceNumber: nextInvoiceNumber(),
      });
      commitState((prev) => applyCheckoutSale(prev, newSale, payload, ctx), true);
      return newSale;
    },
    [commitState, nextInvoiceNumber]
  );

  /**
   * Membatalkan nota: stok dan uang dikembalikan, nota tetap tersimpan dengan tanda BATAL.
   * Lihat applyVoidSale di store/ops/sales.ts.
   */
  const voidSale = useCallback(
    (saleId: string, reason: string, voidedBy?: string): { ok: boolean; message: string } => {
      const check = checkVoidSale(stateRef.current, saleId);
      if (!check.ok) return { ok: false, message: check.message };
      const ctx = { nowIso: new Date().toISOString(), makeId: makeUid };
      commitState((prev) => applyVoidSale(prev, saleId, reason, voidedBy, ctx), true);
      return { ok: true, message: check.message };
    },
    [commitState]
  );

  const openNewShift = useCallback(
    (cashierName: string, eventName: string, openingCash: number, stockSource: 'booth' | 'basecamp') => {
      const ctx = { nowIso: new Date().toISOString(), makeId: makeUid };
      commitState((prev) => applyOpenShift(prev, { cashierName, eventName, openingCash, stockSource }, ctx));
    },
    [commitState]
  );

  const closeActiveShift = useCallback(
    (actualClosingCash: number, notes?: string) => {
      const ctx = { nowIso: new Date().toISOString(), makeId: makeUid };
      commitState((prev) => applyCloseShift(prev, actualClosingCash, notes, ctx), true);
    },
    [commitState]
  );

  const restockRawMaterial = useCallback(
    (payload: RestockPayload) => {
      const ctx = { nowIso: new Date().toISOString(), makeId: makeUid };
      commitState((prev) => applyRestockMaterial(prev, payload, ctx), true);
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
      if (Math.max(0, amountRecipeUnit) <= 0) return;
      const ctx = { nowIso: new Date().toISOString(), makeId: makeUid };
      commitState((prev) => applyTransferStock(prev, rawMaterialId, amountRecipeUnit, direction, ctx), true);
    },
    [commitState]
  );

  const recordStockOpnameAdjustment = useCallback(
    (rawMaterialId: string, actualBasecampQty: number, actualBoothQty: number, reason: string) => {
      const ctx = { nowIso: new Date().toISOString(), makeId: makeUid };
      commitState((prev) => applyStockOpname(prev, rawMaterialId, actualBasecampQty, actualBoothQty, reason, ctx), true);
    },
    [commitState]
  );

  const addRawMaterial = useCallback(
    (mat: Omit<RawMaterial, 'id'>): string => {
      const id = makeUid('mat');
      commitState((prev) => applyAddMaterial(prev, mat, id), true, 'Stok awal bahan baru');
      return id;
    },
    [commitState]
  );

  const addSupplier = useCallback(
    (sup: Omit<Supplier, 'id'>) => {
      const id = makeUid('sup');
      commitState((prev) => applyAddSupplier(prev, sup, id), true);
    },
    [commitState]
  );

  const addOrUpdateRecipe = useCallback(
    (recipe: RecipeSop) => {
      commitState((prev) => applyRecipe(prev, recipe), true);
    },
    [commitState]
  );

  const updateCatalogItemPricing = useCallback(
    (itemId: string, sellingPrice: number, hppMode: HppMode, manualHpp: number, finishedStock?: number) => {
      commitState(
        (prev) => applyCatalogPricing(prev, itemId, sellingPrice, hppMode, manualHpp, finishedStock),
        true,
        'Stok diubah lewat Ubah Produk'
      );
    },
    [commitState]
  );

  const addCatalogMenuItem = useCallback(
    (item: Omit<CatalogMenuItem, 'id'>) => {
      const id = makeUid('cat');
      commitState((prev) => applyAddCatalogItem(prev, item, id), true, 'Stok awal barang baru');
    },
    [commitState]
  );

  const addManualCashEntry = useCallback(
    (params: ManualCashPayload) => {
      if (Math.max(0, Math.round(params.amount || 0)) <= 0) return;
      const ctx = { nowIso: new Date().toISOString(), makeId: makeUid };
      commitState((prev) => applyManualCashEntry(prev, params, ctx), true);
    },
    [commitState]
  );

  const setEntryAttachments = useCallback(
    (entryId: string, attachments: string[]) => {
      commitState((prev) => applyEntryAttachments(prev, entryId, attachments), true);
    },
    [commitState]
  );

  const transferBetweenWallets = useCallback(
    (fromWalletId: string, toWalletId: string, amount: number, note: string) => {
      const ctx = { nowIso: new Date().toISOString(), makeId: makeUid };
      commitState((prev) => applyWalletTransfer(prev, fromWalletId, toWalletId, amount, note, ctx), true);
    },
    [commitState]
  );

  const settleCustomerReceivable = useCallback(
    (saleId: string, amount: number, walletId: string) => {
      const ctx = { nowIso: new Date().toISOString(), makeId: makeUid };
      commitState((prev) => applySettleReceivable(prev, saleId, amount, walletId, ctx), true);
    },
    [commitState]
  );

  const settleSupplierPayable = useCallback(
    (payableId: string, amount: number, walletId: string) => {
      const ctx = { nowIso: new Date().toISOString(), makeId: makeUid };
      commitState((prev) => applySettlePayable(prev, payableId, amount, walletId, ctx), true);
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

  const pullSyncFromGoogleSheets = useCallback(async (confirm?: (summary: string) => Promise<boolean>) => {
    if ((sheetsConfig.pendingSyncCount || 0) > 0 && sheetsConfig.drivePermissionRole !== 'reader') {
      return {
        ok: false,
        message: `Masih ada ${sheetsConfig.pendingSyncCount} perubahan di HP yang belum terkirim. Kirim ke Spreadsheet dulu supaya tidak tertimpa.`,
      };
    }
    const res = await syncPullFromGoogleSheetsV4(sheetsConfig);
    if (res.ok && res.state) {
      // Lewat jalur yang sama dengan memuat dari database: nilai bawaan dilengkapi, stok disamakan.
      const migrated = migrateKmhState(res.state);
      const pulled = reconcileStockFull(migrated, {
        nowIso: new Date().toISOString(),
        by: actorName(migrated),
        note: 'Penyesuaian awal: stok disamakan dengan catatan mutasi',
        makeId: makeUid,
      });
      if (confirm && !(await confirm(describePulledBackup(pulled, stateRef.current)))) {
        return { ok: false, cancelled: true, message: 'Tarik data dibatalkan. Data di HP tidak diubah.' };
      }
      replaceState(pulled);
      await saveKmhState(pulled);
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
  }, [sheetsConfig, updateSheetsConfig, replaceState]);

  /** Judul struk ikut nama usaha, kecuali pemilik mengisinya sendiri. */
  const followBusinessName = useCallback((oldName: string, newName: string) => {
    setPrinter((prev) => {
      const shopHeaderName = nextShopHeader(prev.shopHeaderName, oldName, newName);
      if (shopHeaderName === prev.shopHeaderName) return prev;
      const next = { ...prev, shopHeaderName };
      return next;
    });
  }, []);

  const resetDemoOrEmpty = useCallback((mode: 'demo' | 'clean', scenario: DemoScenario = 'produk') => {
    const oldName = stateRef.current.businessName || '';
    const fresh =
      mode === 'demo'
        ? createDemoState(scenario)
        : createCleanProductionState(oldName || 'Usaha Saya');
    replaceState(fresh);
    saveKmhState(fresh);
    followBusinessName(oldName, fresh.businessName);
  }, [followBusinessName, replaceState]);

  const completeBusinessSetup = useCallback(
    (businessName: string, mode: 'demo' | 'clean', scenario: DemoScenario = 'produk') => {
      const demo = mode === 'demo' ? createDemoState(scenario) : null;
      // Data contoh tanpa nama usaha tetap memakai nama contohnya.
      const name = businessName.trim() || demo?.businessName || 'Usaha Saya';
      const fresh = demo ? { ...demo, businessName: name } : createCleanProductionState(name);
      const oldName = stateRef.current.businessName || '';
      replaceState(fresh);
      saveKmhState(fresh);
      followBusinessName(oldName, name);
      setNeedsSetup(false);
    },
    [followBusinessName, replaceState]
  );

  const updateBusinessName = useCallback(
    (name: string) => {
      followBusinessName(stateRef.current.businessName || '', name);
      commitState((prev) => applyBusinessName(prev, name));
    },
    [commitState, followBusinessName]
  );

  const updateEventShareSettings = useCallback(
    (next: EventShareSettings) => {
      commitState((prev) => applyEventShareSettings(prev, next));
    },
    [commitState]
  );

  const updateBusinessLocation = useCallback(
    (loc: { provinceId: string; area: 'kota' | 'desa' }) => {
      commitState((prev) => applyBusinessLocation(prev, loc));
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
      const ctx = { nowIso: new Date().toISOString(), makeId: makeUid };
      commitState((prev) => applySettleOpeningReceivable(prev, id, amount, walletId, ctx), true);
    },
    [commitState]
  );

  const spendOpeningDeposit = useCallback(
    (depositId: string, saleId: string) => {
      const ctx = { nowIso: new Date().toISOString(), makeId: makeUid };
      commitState((prev) => applyUseOpeningDeposit(prev, depositId, saleId, ctx), true);
    },
    [commitState]
  );

  const addPlannedEvent = useCallback(
    (name: string, opts?: { kind?: 'acara' | 'lokasi'; date?: string; endDate?: string }): boolean => {
      const clean = name.trim();
      if (!clean || placeNameTaken(stateRef.current, clean)) return false;
      const ctx = { nowIso: new Date().toISOString(), makeId: makeUid };
      commitState((prev) => applyPlannedEvent(prev, { name: clean, ...opts }, ctx));
      return true;
    },
    [commitState]
  );

  const updateOrderSchedule = useCallback(
    (saleId: string, p: { dueAt: string; dueTime?: string; deliveryNote?: string }) => {
      commitState((prev) => applyOrderSchedule(prev, saleId, p), true);
    },
    [commitState]
  );

  const addMaterialPackUnit = useCallback(
    (materialId: string, pack: PackUnit) => {
      commitState((prev) => applyAddPackUnit(prev, materialId, pack), true);
    },
    [commitState]
  );

  const removeMaterialPackUnit = useCallback(
    (materialId: string, name: string) => {
      commitState((prev) => applyRemovePackUnit(prev, materialId, name), true);
    },
    [commitState]
  );

  const setMaterialMinStock = useCallback(
    (materialId: string, qty: number) => {
      commitState((prev) => applyMaterialMinStock(prev, materialId, qty), true);
    },
    [commitState]
  );

  const savePromo = useCallback(
    (p: PromoDraft) => {
      const ctx = { nowIso: new Date().toISOString(), makeId: makeUid };
      commitState((prev) => applySavePromo(prev, p, ctx), true);
    },
    [commitState]
  );

  const setDiscountShareBasis = useCallback(
    (basis: DiscountShareBasis) => {
      commitState((prev) => applyDiscountShareBasis(prev, basis), true);
    },
    [commitState]
  );

  const setBlockSaleWhenOut = useCallback(
    (on: boolean) => {
      commitState((prev) => ({ ...prev, blockSaleWhenOut: on || undefined }), true);
    },
    [commitState]
  );

  const makeProducedGood = useCallback(
    (itemId: string) => {
      commitState((prev) => applyMakeProducedGood(prev, itemId), true);
    },
    [commitState]
  );

  const deletePromo = useCallback(
    (id: string) => {
      commitState((prev) => applyDeletePromo(prev, id), true);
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
    (p: LeftoverWastePayload) => {
      const ctx = { nowIso: new Date().toISOString(), makeId: makeUid };
      const check = applyLeftoverWaste(stateRef.current, p, ctx);
      if (!check.ok) return { ok: false, message: check.message };
      commitState((prev) => applyLeftoverWaste(prev, p, ctx).state, true);
      return { ok: true, message: check.message };
    },
    [commitState]
  );

  const saveEventDraft = useCallback(
    (eventName: string, draft: EventDraft | null) => {
      commitState((prev) => applyEventDraft(prev, eventName, draft));
    },
    [commitState]
  );

  const cancelEventPayout = useCallback(
    (ledgerId: string, recordedBy: string) => {
      const ctx = { nowIso: new Date().toISOString(), makeId: makeUid };
      commitState((prev) => applyCancelEventPayout(prev, ledgerId, recordedBy, ctx), true);
    },
    [commitState]
  );

  const recordEventPayout = useCallback(
    (eventName: string, walletId: string, rows: { name: string; amount: number }[], recordedBy: string) => {
      if (!rows.some((r) => r.amount > 0)) return;
      const ctx = { nowIso: new Date().toISOString(), makeId: makeUid };
      commitState((prev) => applyEventPayout(prev, eventName, walletId, rows, recordedBy, ctx), true);
    },
    [commitState]
  );

  const updateOverheadSettings = useCallback(
    (patch: OverheadSettings) => {
      commitState((prev) => applyOverheadSettings(prev, patch));
    },
    [commitState]
  );

  const addBusinessUnit = useCallback(
    (name: string, type: BusinessUnitType): string => {
      const id = makeUid('unit');
      commitState((prev) => applyAddBusinessUnit(prev, name, type, id), true);
      return id;
    },
    [commitState]
  );

  const renameBusinessUnit = useCallback(
    (unitId: string, name: string) => {
      if (!name.trim()) return;
      commitState((prev) => applyRenameBusinessUnit(prev, unitId, name), true);
    },
    [commitState]
  );

  /** Menyimpan produk jual beserta komposisi bahannya sekaligus (lihat applySaveMenuItem). */
  const peekCatalogItem = useCallback((id: string) => stateRef.current.catalog.find((c) => c.id === id), []);

  const saveMenuItem = useCallback(
    (draft: MenuItemDraft): string => {
      const itemId = draft.id || makeUid('cat');
      const ctx = { nowIso: new Date().toISOString(), makeId: makeUid };
      commitState((prev) => applySaveMenuItem(prev, draft, itemId, ctx), true, 'Stok diubah lewat Ubah Produk');
      return itemId;
    },
    [commitState]
  );

  const deleteMenuItem = useCallback(
    (itemId: string) => {
      commitState((prev) => applyDeleteMenuItem(prev, itemId), true);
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
      spendOpeningDeposit,
      addPlannedEvent,
      recordLeftoverWaste,
      recordProduction,
      savePromo,
      deletePromo,
      setDiscountShareBasis,
      setBlockSaleWhenOut,
      makeProducedGood,
      setMaterialMinStock,
      addMaterialPackUnit,
      removeMaterialPackUnit,
      updateOrderSchedule,
      saveEventDraft,
      cancelEventPayout,
      addBusinessUnit,
      renameBusinessUnit,
      saveMenuItem,
      peekCatalogItem,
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
      spendOpeningDeposit,
      addPlannedEvent,
      recordLeftoverWaste,
      recordProduction,
      savePromo,
      deletePromo,
      setDiscountShareBasis,
      setBlockSaleWhenOut,
      makeProducedGood,
      setMaterialMinStock,
      addMaterialPackUnit,
      removeMaterialPackUnit,
      updateOrderSchedule,
      saveEventDraft,
      cancelEventPayout,
      addBusinessUnit,
      renameBusinessUnit,
      saveMenuItem,
      peekCatalogItem,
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
