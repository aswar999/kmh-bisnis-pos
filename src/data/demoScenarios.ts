import {
  BusinessUnit,
  CashLedgerEntry,
  CatalogMenuItem,
  ChosenOption,
  FixedAsset,
  OptionGroup,
  KmhAppState,
  MemberOperator,
  CashierShift,
  OverheadSettings,
  PaymentMethod,
  PlannedEvent,
  Promo,
  PayableRecord,
  RawMaterial,
  RecipeSop,
  SaleLineRecord,
  SaleTransaction,
  StockMutation,
  Supplier,
  WalletAccount,
} from '../types/models';
import { isIntermediateMaterial } from '../utils/bom';
import { allocateRecipeHpp, applyProduction, consumeMaterials, ProductionPayload } from '../utils/production';
import { dueDateFromToday } from '../utils/orders';
import { applyMarkDelivered, splitByUnit } from '../utils/ledgerOps';
import { resolveMenuItemHppAndRecommendation } from '../utils/formatters';
import { computeEventProfit, DEFAULT_EVENT_SETTINGS } from '../utils/eventShare';
import { actorName } from '../utils/defaults';
import { reconcileStockFull } from '../utils/stockLedger';
import { computeDiscount, saleLineDiscounts, shareBaseAmount, specFromPromo } from '../utils/promo';

/**
 * Data simulasi untuk mencoba aplikasi: tiga jenis usaha, masing-masing skala kecil dan besar.
 * - produk / produk_besar      : kedai kopi; toko sembako eceran dan grosir
 * - jasa / jasa_besar          : laundry kiloan; salon dan spa dengan enam terapis
 * - campuran / campuran_besar  : pijat dan toko herbal; bengkel motor dan suku cadang
 *
 * Setiap simulasi berisi kegiatan 30 hari terakhir, kapan pun dibuka: penjualan harian,
 * belanja ulang stok, sewa, listrik, gaji, dan pencairan bagi hasil. Semua juga punya lokasi tetap,
 * satu acara (bazar atau pameran) dengan biaya, sisa barang, dan bagi hasil acara, pembelian karyawan
 * (harga karyawan atau jatah gratis), perbaikan alat, dan provinsi untuk Hitung Gaji. Kedai kopi, toko herbal,
 * toko sembako, dan salon untung; laundry kecil dan bengkel besar masih rugi.
 *
 * Penjualan dibuat dengan aturan yang sama seperti kasir:
 * stok bahan dipotong lewat resep (bahan olahan dipecah ke bahan dasar), uang masuk
 * ke dompet per unit, dan bagi hasil dihitung setelah diskon.
 */
export type DemoScenario = 'produk' | 'produk_besar' | 'jasa' | 'jasa_besar' | 'campuran' | 'campuran_besar';

export type DemoGroup = 'Usaha Produk' | 'Usaha Jasa' | 'Produk dan Jasa';
export const DEMO_GROUPS: DemoGroup[] = ['Usaha Produk', 'Usaha Jasa', 'Produk dan Jasa'];

/**
 * Enam simulasi: tiga jenis usaha, masing-masing skala kecil dan skala besar.
 * `label` dipakai setelah kata "Simulasi", mis. "Simulasi Produk Skala Kecil".
 */
export const DEMO_SCENARIOS: { id: DemoScenario; group: DemoGroup; label: string; description: string }[] = [
  {
    id: 'produk',
    group: 'Usaha Produk',
    label: 'Produk Skala Kecil',
    description: 'Kedai kopi dengan satu barista yang sudah untung: produk racikan dengan resep, bahan olahan seperti espresso, camilan titipan, dan bantuan usaha dari pemerintah. Ikut bazar tiga hari yang untung, dengan jatah kopi untuk barista.',
  },
  {
    id: 'produk_besar',
    group: 'Usaha Produk',
    label: 'Produk Skala Besar',
    description: 'Toko sembako dengan unit eceran dan grosir, tiga kasir, ratusan nota, warung langganan yang berutang, dan tagihan pemasok. Ikut pasar murah kelurahan; ada contoh pencairan bagi hasil yang dibatalkan.',
  },
  {
    id: 'jasa',
    group: 'Usaha Jasa',
    label: 'Jasa Skala Kecil',
    description: 'Laundry kiloan yang baru buka empat bulan: pelanggan belum banyak, sewa ruko dan listrik mesin besar, sehingga masih rugi. Banyak pelanggan membayar saat mengambil cucian. Promosi di Car Free Day justru rugi.',
  },
  {
    id: 'jasa_besar',
    group: 'Usaha Jasa',
    label: 'Jasa Skala Besar',
    description: 'Salon dan spa dengan tiga unit dan enam terapis: bagi hasil per terapis, bahan perawatan, dan uang muka rias pengantin. Punya gerai kedua di mal dan acara rias wisuda di kampus.',
  },
  {
    id: 'campuran',
    group: 'Produk dan Jasa',
    label: 'Produk dan Jasa Skala Kecil',
    description: 'Jasa pijat dan toko herbal: dua unit usaha, bagi hasil untuk terapis, dan produk yang dijual di tempat. Ikut pameran kesehatan dua hari, dengan jatah jamu untuk karyawan.',
  },
  {
    id: 'campuran_besar',
    group: 'Produk dan Jasa',
    label: 'Produk dan Jasa Skala Besar',
    description: 'Bengkel motor dan toko suku cadang yang baru pindah ke jalan raya: sewa mahal dan pelanggan belum kembali ramai, sehingga masih rugi. Empat mekanik dengan bagi hasil. Booth di pameran otomotif juga rugi karena sewanya mahal.',
  },
];

// ==================== Pembantu ====================

const DAY = 24 * 3600 * 1000;

interface Draft {
  businessName: string;
  units: BusinessUnit[];
  operators: MemberOperator[];
  suppliers: Supplier[];
  materials: RawMaterial[];
  recipes: RecipeSop[];
  catalog: CatalogMenuItem[];
  wallets: WalletAccount[];
  payables: PayableRecord[];
  fixedAssets: FixedAsset[];
  cashLedger: CashLedgerEntry[];
  stockMutations: StockMutation[];
  sales: SaleTransaction[];
  /** Tempat penjualan saat ini: lokasi tetap utama, atau nama acara saat ada bazar. */
  place: string;
  /** Daftar tempat (lokasi tetap dan acara) dan shift yang sudah ditutup. */
  events: PlannedEvent[];
  shifts: CashierShift[];
  businessLocation?: { provinceId: string; area: 'kota' | 'desa' };
  /** Promo contoh dan seberapa sering dipakai: tiap nota ke-"every" yang cocok. */
  promoPlan?: { promo: Promo; every: number }[];
}

/** Promo contoh. Nama dan besarnya hanya untuk simulasi, bukan bawaan aplikasi. */
function demoPromo(id: string, name: string, kind: Promo['kind'], value: number, opts: { itemIds?: string[]; maxDiscount?: number } = {}): Promo {
  return { id, name, kind, value, itemIds: opts.itemIds, maxDiscount: opts.maxDiscount, active: true, createdAt: '2026-01-01T00:00:00.000Z' };
}

/** Promo untuk nota ini menurut urutan nota, tanpa memakai angka acak simulasi. */
function pickPromo(d: Draft, n: number, lines: { catalogItemId: string; unitPrice: number; quantity: number; staffFree?: boolean }[]): Promo | undefined {
  for (const p of d.promoPlan || []) {
    if (n % p.every === 0 && computeDiscount(lines, specFromPromo(p.promo)).applies) return p.promo;
  }
  return undefined;
}

/** Waktu kejadian simulasi beberapa hari lalu, tidak pernah melewati jam sekarang. */
function at(daysAgo: number, hour: number, now: number): string {
  const d = new Date(now - daysAgo * DAY);
  d.setHours(hour, (daysAgo * 7 + hour * 3) % 60, 0, 0);
  if (d.getTime() > now) d.setTime(now - (daysAgo + 1) * 60_000);
  return d.toISOString();
}

/** Tanggal lampau tanpa batas bulan, mis. tanggal beli peralatan. */
function past(daysAgo: number, now: number): string {
  return new Date(now - daysAgo * DAY).toISOString();
}

function mat(
  id: string,
  code: string,
  name: string,
  unitId: string,
  purchaseUnit: string,
  recipeUnit: string,
  conversionFactor: number,
  packPrice: number,
  stock: number,
  minStock: number,
  extra: Partial<RawMaterial> = {}
): RawMaterial {
  return {
    id,
    code,
    name,
    unitId,
    category: 'bahan_utama',
    purchaseUnit,
    recipeUnit,
    conversionFactor,
    lastPurchasePackPrice: packPrice,
    costPerRecipeUnit: conversionFactor > 0 ? Math.round((packPrice / conversionFactor) * 10000) / 10000 : 0,
    stockBasecamp: Math.round(stock * 0.6),
    stockBooth: stock - Math.round(stock * 0.6),
    minStockAlert: minStock,
    ...extra,
  };
}

function olahan(id: string, name: string, unitId: string, recipeUnit: string, madeFrom: { rawMaterialId: string; amount: number }[], batchYield: number): RawMaterial {
  return {
    id,
    code: id.toUpperCase(),
    name,
    unitId,
    category: 'bahan_utama',
    purchaseUnit: '-',
    recipeUnit,
    conversionFactor: 1,
    lastPurchasePackPrice: 0,
    costPerRecipeUnit: 0,
    stockBasecamp: 0,
    stockBooth: 0,
    minStockAlert: 0,
    madeFrom,
    batchYield,
  };
}

function recipe(id: string, unitId: string, title: string, materials: RawMaterial[], ingredients: [string, number][]): RecipeSop {
  return {
    id,
    unitId,
    title,
    category: 'umum',
    yieldPortions: 1,
    prepMinutes: 0,
    equipment: [],
    ingredients: ingredients.map(([rawMaterialId, amount]) => {
      const m = materials.find((x) => x.id === rawMaterialId);
      return { rawMaterialId, rawMaterialName: m?.name || rawMaterialId, amount, recipeUnit: m?.recipeUnit || '' };
    }),
    overheadPerPortion: 0,
    steps: [],
    inclusiveTips: '',
    updatedAt: new Date().toISOString(),
  };
}

function item(
  id: string,
  sku: string,
  name: string,
  shortSpokenName: string,
  unitId: string,
  kind: CatalogMenuItem['kind'],
  sellingPrice: number,
  unitLabel: string,
  opts: Partial<CatalogMenuItem> = {}
): CatalogMenuItem {
  return {
    id,
    sku,
    name,
    shortSpokenName,
    unitId,
    kind,
    sellingPrice,
    hppMode: opts.recipeId ? 'recipe_auto' : opts.manualHpp ? 'manual' : 'unset',
    manualHpp: 0,
    autoDeductBom: Boolean(opts.recipeId),
    finishedStock: 0,
    minFinishedStock: kind === 'barang_jadi' ? 5 : 0,
    unitLabel,
    operatorSharePercent: 0,
    active: true,
    ...opts,
  };
}

/** Kelompok pilihan untuk data contoh. Pilihan: [nama, tambahan harga, bahan, lama kerja]. */
function group(
  id: string,
  name: string,
  mode: 'satu' | 'beberapa',
  options: [string, number, { rawMaterialId: string; amount: number }[]?, number?][]
): OptionGroup {
  return {
    id,
    name,
    multi: mode === 'beberapa',
    required: mode === 'satu',
    options: options.map(([n, price, materials, minutes], i) => ({
      id: `${id}-${i + 1}`,
      name: n,
      priceDelta: price,
      ...(materials?.length ? { materials } : {}),
      ...(minutes ? { durationMinutes: minutes } : {}),
    })),
  };
}

/** Permintaan cepat untuk data contoh: tanpa harga dan bahan. */
const requests = (...names: string[]): OptionGroup => group('permintaan', 'Permintaan', 'beberapa', names.map((n) => [n, 0]));

/**
 * Pilihan untuk nota contoh, bergiliran supaya Produk Terlaris dan Pilihan yang Terjual terisi:
 * kelompok wajib memakai pilihan kedua setiap nota ketiga, tambahan setiap nota kelima, dan
 * permintaan setiap nota keempat.
 */
function demoOptions(cat: CatalogMenuItem | undefined, n: number): ChosenOption[] | undefined {
  if (!cat?.optionGroups?.length) return undefined;
  const out: ChosenOption[] = [];
  cat.optionGroups.forEach((g) => {
    const pick = (i: number) => {
      const o = g.options[i];
      if (o) out.push({ group: g.name, name: o.name, priceDelta: o.priceDelta, ...(o.materials ? { materials: o.materials } : {}) });
    };
    if (g.required && !g.multi) pick(n % 3 === 0 && g.options.length > 1 ? 1 : 0);
    else if (g.id === 'permintaan') {
      if (n % 4 === 0) pick(n % 8 === 0 ? 1 : 0);
    } else if (n % 5 === 0) pick(0);
  });
  return out.length ? out : undefined;
}

/** Tambahkan pengaturan fitur baru ke produk yang sudah ada di katalog contoh, lalu produk baru. */
function patchCatalog(d: Draft, patches: Record<string, Partial<CatalogMenuItem>>, add: CatalogMenuItem[] = []): void {
  d.catalog = [...d.catalog.map((c) => (patches[c.id] ? { ...c, ...patches[c.id] } : c)), ...add];
}

/**
 * Catatan contoh untuk fitur 1.5.1 di semua usaha contoh: belanja bahan harian yang dibayar dengan
 * uang pribadi (dicatat sebagai setoran modal), dan satu penjualan yang lupa dicatat kemarin.
 */
function newFeatureRecords(d: Draft, now: number, unitId: string, shopping: string, amount: number): void {
  income(d, 'led-uangpribadi-1', at(2, 7, now), 'modal_dan_hibah', 'all', 'wal-tunai', amount, `Uang pribadi untuk belanja ${shopping}`);
  expense(d, 'led-belanjaharian-1', at(2, 7, now), 'belanja_harian', unitId, 'wal-tunai', amount, `Belanja ${shopping} di pasar`);
  const dayAgo = now - DAY;
  const forgotten = d.sales.find((s) => !s.fulfillment && !s.voidedAt && Date.parse(s.createdAt) < dayAgo && Date.parse(s.createdAt) > dayAgo - DAY);
  if (forgotten) {
    forgotten.recordedAt = new Date(Date.parse(forgotten.createdAt) + 20 * 3600 * 1000).toISOString();
    forgotten.notes = [forgotten.notes, 'Lupa dicatat, baru dicatat esok harinya'].filter(Boolean).join('. ');
  }
}

/** Membuat satu nota lengkap dengan potongan stok, kas per unit, dan bagi hasil. */
function sell(
  d: Draft,
  seq: { n: number },
  createdAt: string,
  lines: Line[],
  payment: {
    method: PaymentMethod;
    walletId: string;
    paid?: number;
    discount?: number;
    customer?: string;
    preorder?: boolean;
    /** Pesanan: jadwal ambil atau kirim, nomor WhatsApp, dan catatan. */
    due?: { at: string; time?: string; note?: string; phone?: string };
    /** Pembeli karyawan: harga karyawan dan jatah gratis. */
    staff?: { id: string; name: string };
  },
  cashierName: string
): void {
  const saleId = `sal-demo-${seq.n}`;
  const date = createdAt.slice(0, 10).replace(/-/g, '');
  // Nomor sementara; diurutkan ulang per tanggal lokal di finish()
  const invoiceNumber = `INV-${date}-${String(seq.n).padStart(3, '0')}`;
  seq.n += 1;

  // Pilihan contoh (ukuran, tambahan, permintaan) untuk baris yang bukan jatah gratis.
  const optsOf = lines.map((l) => (l.staffFree || l.unitPrice !== undefined ? undefined : demoOptions(d.catalog.find((c) => c.id === l.itemId), seq.n)));
  const deltaOf = (i: number) => (optsOf[i] || []).reduce((a, o) => a + o.priceDelta, 0);
  const priceOf = (l: Line, i = lines.indexOf(l)) =>
    l.staffFree ? 0 : l.unitPrice ?? (d.catalog.find((c) => c.id === l.itemId)?.sellingPrice || 0) + deltaOf(i);
  const gross = lines.reduce((acc, l) => acc + priceOf(l) * l.qty, 0);
  const discLines = lines.map((l) => ({ catalogItemId: l.itemId, unitPrice: priceOf(l), quantity: l.qty, staffFree: l.staffFree }));
  const promo = payment.discount || payment.preorder || payment.staff ? undefined : pickPromo(d, seq.n, discLines);
  const promoCalc = promo ? computeDiscount(discLines, specFromPromo(promo)) : null;
  const discount = promoCalc ? promoCalc.total : Math.min(gross, payment.discount || 0);
  const lineDiscounts = promoCalc ? promoCalc.perLine : saleLineDiscounts({ discountAmount: discount, lines: discLines.map((l) => ({ subtotal: l.unitPrice * l.quantity })) as SaleLineRecord[] });
  const saleLines: SaleLineRecord[] = lines.map((l, i) => {
    const cat = d.catalog.find((c) => c.id === l.itemId) as CatalogMenuItem;
    const hpp = resolveMenuItemHppAndRecommendation(cat, d.recipes, d.materials);
    const op = d.operators.find((o) => o.id === l.operatorId);
    const unitPrice = priceOf(l);
    const subtotal = unitPrice * l.qty;
    const lineDiscount = lineDiscounts[i] || 0;
    return {
      catalogItemId: cat.id,
      sku: cat.sku,
      name: cat.name,
      shortSpokenName: cat.shortSpokenName,
      unitId: cat.unitId,
      kind: cat.kind,
      unitLabel: cat.unitLabel,
      unitPrice,
      listPrice: unitPrice < cat.sellingPrice + deltaOf(i) ? cat.sellingPrice + deltaOf(i) : undefined,
      staffFree: l.staffFree || undefined,
      effectiveUnitHpp: hpp.effectiveHpp,
      hppKnown: hpp.hppKnown,
      quantity: l.qty,
      operatorId: op?.id,
      operatorName: op?.name,
      operatorSharePercent: cat.operatorSharePercent,
      ...(optsOf[i] ? { options: optsOf[i] } : {}),
      subtotal,
      totalHpp: hpp.hppKnown ? hpp.effectiveHpp * l.qty : 0,
      operatorShareAmount: Math.round((shareBaseAmount(subtotal, lineDiscount, undefined) * cat.operatorSharePercent) / 100),
      ...(discount > 0 ? { discount: lineDiscount } : {}),
    };
  });

  const total = gross - discount;
  const isPo = payment.method === 'piutang_po';
  const cashIn = isPo ? Math.min(payment.paid || 0, total) : total;

  d.sales.unshift({
    id: saleId,
    invoiceNumber,
    createdAt,
    stockSource: 'booth',
    eventName: d.place,
    cashierName,
    lines: saleLines,
    subtotal: gross,
    discountAmount: discount,
    discountLabel: promo?.name,
    promoId: promo?.id,
    totalAmount: total,
    totalHpp: saleLines.reduce((a, l) => a + l.totalHpp, 0),
    hasUnsetHppItems: saleLines.some((l) => !l.hppKnown),
    totalOperatorShare: saleLines.reduce((a, l) => a + l.operatorShareAmount, 0),
    paymentMethod: payment.method,
    walletId: payment.walletId,
    amountPaid: isPo ? cashIn : Math.max(payment.paid || total, total),
    changeAmount: !isPo && (payment.paid || 0) > total ? (payment.paid || 0) - total : 0,
    remainingDebt: isPo ? total - cashIn : 0,
    paymentStatus: isPo && total - cashIn > 0 ? 'belum_lunas' : 'lunas',
    customerName: payment.customer,
    staffOperatorId: payment.staff?.id,
    staffName: payment.staff?.name,
    fulfillment: payment.preorder ? 'pesanan' : undefined,
    dueAt: payment.preorder ? payment.due?.at : undefined,
    dueTime: payment.preorder ? payment.due?.time : undefined,
    deliveryNote: payment.preorder ? payment.due?.note : undefined,
    customerPhone: payment.due?.phone,
    installments: isPo && cashIn > 0 ? [{ id: `inst-${saleId}`, paidAt: createdAt, amount: cashIn, walletId: payment.walletId, note: 'Uang muka' }] : [],
    syncedToSheets: false,
  });

  // Stok: barang jadi & bahan resep. Pesanan baru memotong stok saat diserahkan.
  const usage = new Map<string, number>();
  if (!payment.preorder)
  saleLines.forEach((sl) => {
    const cat = d.catalog.find((c) => c.id === sl.catalogItemId) as CatalogMenuItem;
    if (cat.kind === 'barang_jadi') {
      const taken = sl.quantity;
      cat.finishedStock -= taken;
      if (taken > 0)
        d.stockMutations.unshift({
          id: `mut-${saleId}-${cat.id}`, createdAt, rawMaterialId: cat.id, rawMaterialName: cat.name, catalogItemId: cat.id,
          mutationType: 'jual_barang_jadi', quantityRecipeUnit: -taken, recipeUnit: cat.unitLabel, totalCostImpact: 0,
          location: 'booth', note: `Terjual Nota ${invoiceNumber}`, recordedBy: cashierName, referenceId: saleId,
        });
    }
    const rcp = cat.autoDeductBom ? d.recipes.find((r) => r.id === cat.recipeId) : undefined;
    rcp?.ingredients.forEach((ing) => usage.set(ing.rawMaterialId, (usage.get(ing.rawMaterialId) || 0) + ing.amount * sl.quantity));
    // Bahan dari pilihan (mis. ukuran besar, extra shot). Di data contoh hanya produk berresep yang punya pilihan berbahan.
    (sl.options || []).forEach((o) => (o.materials || []).forEach((m) => usage.set(m.rawMaterialId, (usage.get(m.rawMaterialId) || 0) + m.amount * sl.quantity)));
  });
  usage.forEach((v, k) => {
    if (v <= 1e-9) usage.delete(k);
  });
  if (usage.size > 0) {
    // Sama seperti kasir di aplikasi: racikan hasil produksi dipakai dulu, toko dulu lalu gudang,
    // kekurangan tetap dicatat (stok minus), dan modal nota = nilai bahan yang terpotong.
    let k = 0;
    const used = consumeMaterials(d.materials, usage, 'booth', {
      nowIso: createdAt,
      by: cashierName,
      makeId: (prefix) => `${prefix}-${saleId}-${++k}`,
      mutationType: 'pakai_kasir_resep',
      note: `Pemakaian resep otomatis Nota ${invoiceNumber}`,
      referenceId: saleId,
    });
    d.materials = used.materials;
    d.stockMutations.unshift(...used.mutations);
    const sale = d.sales[0];
    const lines = allocateRecipeHpp(sale.lines, d.catalog, used.cost);
    if (lines !== sale.lines) d.sales[0] = { ...sale, lines, totalHpp: lines.reduce((acc, l) => acc + l.totalHpp, 0) };
  }

  // Kas masuk dipecah per unit
  if (cashIn > 0) {
    const perUnit = new Map<string, number>();
    saleLines.forEach((l) => perUnit.set(l.unitId, (perUnit.get(l.unitId) || 0) + l.subtotal));
    const entries = Array.from(perUnit.entries());
    let allocated = 0;
    entries.forEach(([unitId, sub], i) => {
      const share = i === entries.length - 1 ? cashIn - allocated : Math.round((cashIn * sub) / Math.max(1, gross));
      allocated += share;
      if (share <= 0) return;
      d.cashLedger.unshift({
        id: `led-${saleId}-${unitId}`,
        createdAt,
        direction: 'in',
        activity: 'operasi',
        category: 'penjualan_kasir',
        unitId,
        walletId: payment.walletId,
        amount: share,
        description: `${isPo ? 'Uang muka' : 'Penjualan Kasir'} ${invoiceNumber}`,
        referenceId: saleId,
        recordedBy: cashierName,
        syncedToSheets: false,
      });
    });
  }
}

function expense(
  d: Draft,
  id: string,
  createdAt: string,
  category: CashLedgerEntry['category'],
  unitId: string,
  walletId: string,
  amount: number,
  description: string,
  activity: CashLedgerEntry['activity'] = 'operasi'
): void {
  d.cashLedger.unshift({
    id,
    createdAt,
    direction: 'out',
    activity,
    category,
    unitId,
    walletId,
    amount,
    description,
    recordedBy: 'Pemilik',
    syncedToSheets: false,
  });
}

function income(
  d: Draft,
  id: string,
  createdAt: string,
  category: CashLedgerEntry['category'],
  unitId: string,
  walletId: string,
  amount: number,
  description: string,
  activity: CashLedgerEntry['activity'] = 'pendanaan'
): void {
  d.cashLedger.unshift({
    id,
    createdAt,
    direction: 'in',
    activity,
    category,
    unitId,
    walletId,
    amount,
    description,
    recordedBy: 'Pemilik',
    syncedToSheets: false,
  });
}

/** Nomor nota urut waktu, per tanggal lokal: INV-YYYYMMDD-001, -002, ... */
function renumberInvoices(d: Draft): void {
  const perDay = new Map<string, number>();
  const rename = new Map<string, string>();
  d.sales
    .slice()
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .forEach((s) => {
      const t = new Date(s.createdAt);
      const day = `${t.getFullYear()}${String(t.getMonth() + 1).padStart(2, '0')}${String(t.getDate()).padStart(2, '0')}`;
      const n = (perDay.get(day) || 0) + 1;
      perDay.set(day, n);
      const next = `INV-${day}-${String(n).padStart(3, '0')}`;
      rename.set(s.invoiceNumber, next);
      s.invoiceNumber = next;
    });
  const fix = (text: string) => text.replace(/INV-\d{8}-\d{3}/g, (old) => rename.get(old) || old);
  d.cashLedger.forEach((l) => (l.description = fix(l.description)));
  d.stockMutations.forEach((m) => (m.note = fix(m.note)));
}

function finish(d: Draft, now: number, cashierName: string, openingCash: number, overhead?: OverheadSettings, mainPlace = d.place): KmhAppState {
  renumberInvoices(d);
  d.cashLedger.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  d.stockMutations.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  d.sales.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return {
    schemaVersion: 1,
    businessName: d.businessName,
    units: d.units,
    operators: d.operators,
    suppliers: d.suppliers,
    materials: d.materials,
    stockMutations: d.stockMutations,
    recipes: d.recipes,
    catalog: d.catalog,
    wallets: d.wallets,
    shifts: [
      {
        id: 'shf-demo',
        openedAt: at(0, 8, now),
        cashierName,
        eventName: mainPlace,
        stockSource: 'booth',
        openingCash,
        status: 'open',
      },
      ...d.shifts.sort((a, b) => b.openedAt.localeCompare(a.openedAt)),
    ],
    events: d.events,
    businessLocation: d.businessLocation,
    sales: d.sales,
    cashLedger: d.cashLedger,
    payables: d.payables,
    equipmentAssetValue: 0,
    fixedAssets: d.fixedAssets,
    promos: d.promoPlan?.map((p) => p.promo),
    // Simulasi sudah menjawab halaman Hitung Biaya Lain, jadi modal penuh langsung tampil
    overheadSettings: overhead ? { method: 'otomatis', reviewedAt: past(1, now), ...overhead } : undefined,
  };
}

function emptyDraft(businessName: string): Draft {
  return {
    businessName,
    units: [],
    operators: [],
    suppliers: [],
    materials: [],
    recipes: [],
    catalog: [],
    wallets: [
      { id: 'wal-tunai', name: 'Kas Tunai', type: 'tunai', openingBalance: 0 },
      { id: 'wal-qris', name: 'Saldo QRIS', type: 'qris', openingBalance: 0 },
      { id: 'wal-bank', name: 'Rekening Bank', type: 'bank', openingBalance: 0 },
    ],
    payables: [],
    fixedAssets: [],
    cashLedger: [],
    stockMutations: [],
    sales: [],
    place: 'Toko',
    events: [],
    shifts: [],
  };
}

// ==================== Mesin simulasi 30 hari ====================
//
// Semua simulasi berisi kegiatan 30 hari terakhir, kapan pun dibuka, supaya Hitung Biaya
// Lain dan laporan tidak bergantung pada tanggal. Setiap hari: belanja pagi bila stok
// menipis, penjualan sesuai jam buka (akhir pekan lebih ramai), dan setor uang laci ke bank.

const SIM_DAYS = 30;

/** Angka acak yang selalu sama untuk benih yang sama, supaya simulasi bisa diuji. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Line = { itemId: string; qty: number; operatorId?: string; unitPrice?: number; staffFree?: boolean };

function walletFor(method: PaymentMethod): string {
  return method === 'tunai' ? 'wal-tunai' : method === 'qris' ? 'wal-qris' : method === 'transfer' ? 'wal-bank' : 'wal-tunai';
}

function choose<T>(r: () => number, arr: T[]): T {
  return arr[Math.floor(r() * arr.length)];
}

/** Pilih menurut bobot: [nilai, bobot][]. */
function weighted<T>(r: () => number, options: [T, number][]): T {
  const total = options.reduce((a, [, w]) => a + w, 0);
  let x = r() * total;
  for (const [v, w] of options) {
    x -= w;
    if (x <= 0) return v;
  }
  return options[options.length - 1][0];
}

interface Sim {
  d: Draft;
  now: number;
  r: () => number;
  seq: { n: number };
  ref: { n: number };
  /** Stok awal tiap bahan dan barang jadi: belanja mengisi kembali sampai jumlah ini. */
  target: Map<string, number>;
}

function newSim(d: Draft, now: number, seed: number): Sim {
  const target = new Map<string, number>();
  d.materials.forEach((m) => target.set(m.id, m.stockBasecamp + m.stockBooth));
  d.catalog.forEach((c) => c.kind === 'barang_jadi' && target.set(c.id, c.finishedStock));
  return { d, now, r: rng(seed), seq: { n: 1 }, ref: { n: 1 }, target };
}

const uid = (sim: Sim, p: string) => `${p}-demo-${sim.ref.n++}`;

const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

/**
 * Hari gajian contoh: hari terakhir bulan lalu (dihitung mundur dari hari ini), untuk gaji bulan
 * yang sudah dijalani. Gaji yang dibayar di awal bulan membuat laporan "Bulan Ini" tampak rugi.
 */
function payday(sim: Sim): number {
  return Math.min(new Date(sim.now).getDate(), SIM_DAYS - 1);
}

/** Nama bulan gaji (bulan lalu). */
function payMonth(sim: Sim): string {
  const d = new Date(sim.now);
  d.setDate(0);
  return MONTHS[d.getMonth()];
}

/** Catat Produksi di contoh, dengan aturan yang sama seperti di aplikasi. */
function produceAt(sim: Sim, daysAgo: number, hour: number, p: Omit<ProductionPayload, 'by'>, by: string): void {
  const t = when(sim, daysAgo, hour);
  if (!t) return;
  const r = applyProduction(sim.d as unknown as KmhAppState, { ...p, by }, t, (prefix) => uid(sim, prefix));
  if (!r.ok) return;
  sim.d.materials = r.state.materials;
  sim.d.catalog = r.state.catalog;
  sim.d.stockMutations = r.state.stockMutations;
}

/** Pesanan diserahkan: stok dipotong dan pendapatan diakui, sama seperti tombol Serahkan di aplikasi. */
function deliverAt(sim: Sim, daysAgo: number, hour: number, customer: string, by: string): void {
  const t = when(sim, daysAgo, hour);
  const sale = sim.d.sales.find((x) => x.fulfillment === 'pesanan' && x.customerName === customer);
  if (!t || !sale) return;
  const next = applyMarkDelivered(sim.d as unknown as KmhAppState, sale.id, by, t, (prefix) => uid(sim, prefix));
  sim.d.materials = next.materials;
  sim.d.catalog = next.catalog;
  sim.d.stockMutations = next.stockMutations;
  sim.d.sales = next.sales;
}

/** Waktu pada hari tertentu, atau null bila belum terjadi (hari ini, jam yang akan datang). */
function when(sim: Sim, daysAgo: number, hour: number, minute = 0): string | null {
  const t = new Date(sim.now - daysAgo * DAY);
  t.setHours(hour, minute, 0, 0);
  return t.getTime() <= sim.now ? t.toISOString() : null;
}

/** Sabtu dan Minggu lebih ramai. */
function isWeekend(sim: Sim, daysAgo: number): boolean {
  const day = new Date(sim.now - daysAgo * DAY).getDay();
  return day === 0 || day === 6;
}

function balanceOf(d: Draft, walletId: string): number {
  const w = d.wallets.find((x) => x.id === walletId);
  return d.cashLedger.reduce(
    (acc, l) => (l.walletId !== walletId ? acc : acc + (l.direction === 'in' ? l.amount : -l.amount)),
    w?.openingBalance || 0
  );
}

/** Dompet yang cukup untuk membayar: bank dulu, lalu QRIS, lalu laci. */
function payFrom(d: Draft, amount: number, order = ['wal-bank', 'wal-qris', 'wal-tunai']): string | null {
  return order.find((w) => balanceOf(d, w) >= amount) || null;
}

/**
 * Dompet untuk membayar. Bila tidak ada yang cukup, pemilik menyetor modal tambahan ke bank
 * lebih dulu, seperti yang terjadi pada usaha yang sedang rugi.
 */
function fund(sim: Sim, t: string, amount: number, what: string, order?: string[]): string {
  const wallet = payFrom(sim.d, amount, order);
  if (wallet) return wallet;
  const short = Math.ceil((amount - balanceOf(sim.d, 'wal-bank')) / 500_000) * 500_000;
  income(sim.d, uid(sim, 'led'), t, 'modal_dan_hibah', 'all', 'wal-bank', short, `Setoran modal pemilik: kas kurang untuk ${what}`);
  return 'wal-bank';
}

/** Tagihan rutin (sewa, listrik, gaji). */
function bill(
  sim: Sim,
  daysAgo: number,
  hour: number,
  category: CashLedgerEntry['category'],
  unitId: string,
  amount: number,
  description: string,
  activity: CashLedgerEntry['activity'] = 'operasi'
): void {
  const t = when(sim, daysAgo, hour);
  if (!t) return;
  const wallet = fund(sim, t, amount, description.toLowerCase());
  expense(sim.d, uid(sim, 'led'), t, category, unitId, wallet, amount, description, activity);
}

/** Belanja pagi: bahan dan barang jadi yang menipis dibeli lagi sampai stok awal. */
function restock(sim: Sim, daysAgo: number, by: string): void {
  const t = when(sim, daysAgo, 7, 30);
  if (!t) return;
  const { d } = sim;
  d.materials.forEach((m) => {
    if (isIntermediateMaterial(m)) return;
    const have = m.stockBasecamp + m.stockBooth;
    const full = sim.target.get(m.id) || 0;
    if (have >= Math.max(m.minStockAlert * 1.5, full * 0.4)) return;
    const packs = Math.ceil((full - have) / m.conversionFactor);
    const cost = packs * m.lastPurchasePackPrice;
    if (packs <= 0) return;
    const wallet = fund(sim, t, cost, 'belanja bahan');
    const added = packs * m.conversionFactor;
    m.costPerRecipeUnit = Math.round(((have * m.costPerRecipeUnit + cost) / (have + added)) * 10000) / 10000;
    m.stockBasecamp += added;
    const supplier = d.suppliers.find((s) => s.id === m.supplierId)?.name || 'Toko bahan';
    d.stockMutations.unshift({
      id: uid(sim, 'mut'),
      createdAt: t,
      rawMaterialId: m.id,
      rawMaterialName: m.name,
      mutationType: 'restock_beli',
      quantityRecipeUnit: added,
      recipeUnit: m.recipeUnit,
      totalCostImpact: cost,
      location: 'basecamp',
      note: `Restock ${packs} ${m.purchaseUnit} @ Rp ${m.lastPurchasePackPrice}`,
      recordedBy: by,
    });
    expense(d, uid(sim, 'led'), t, 'belanja_bahan_baku', m.unitId, wallet, cost, `Belanja ${packs}x ${m.name} (${supplier})`);
  });
  d.catalog.forEach((c) => {
    if (c.kind !== 'barang_jadi') return;
    const full = sim.target.get(c.id) || 0;
    if (c.finishedStock >= Math.max(c.minFinishedStock * 1.5, full * 0.4)) return;
    const qty = full - c.finishedStock;
    const cost = qty * c.manualHpp;
    if (qty <= 0) return;
    const wallet = fund(sim, t, cost, 'belanja barang');
    c.finishedStock = full;
    expense(d, uid(sim, 'led'), t, 'belanja_bahan_baku', c.unitId, wallet, cost, `Belanja ${qty} ${c.unitLabel} ${c.name}`);
    d.cashLedger[0].referenceId = c.id;
  });
}

/** Ambil barang jadi hanya bila stoknya cukup (seperti penjaga stok di kasir). */
function inStock(d: Draft, itemId: string, qty: number, cart: Line[]): boolean {
  const c = d.catalog.find((x) => x.id === itemId) as CatalogMenuItem;
  if (c.kind !== 'barang_jadi') return true;
  const already = cart.filter((l) => l.itemId === itemId).reduce((a, l) => a + l.qty, 0);
  return c.finishedStock >= already + qty;
}

/** Jam-jam transaksi dalam sehari, tersebar merata di jam buka dengan menit acak. */
function hoursOfDay(sim: Sim, count: number, open: number, close: number): [number, number][] {
  const out: [number, number][] = [];
  for (let k = 0; k < count; k++) {
    const pos = open + ((close - open) * (k + sim.r())) / count;
    out.push([Math.floor(pos), Math.floor((pos % 1) * 60)]);
  }
  return out;
}

/** Jumlah transaksi hari itu: rata-rata dikali ramai akhir pekan, naik turun sedikit. */
function dailyCount(sim: Sim, daysAgo: number, base: number, weekendBoost: number): number {
  return Math.max(0, Math.round(base * (isWeekend(sim, daysAgo) ? weekendBoost : 1) * (0.8 + sim.r() * 0.4)));
}

function moveMoney(sim: Sim, t: string, from: string, to: string, amount: number, description: string): void {
  if (amount <= 0) return;
  const base = { createdAt: t, activity: 'operasi' as const, category: 'transfer_antar_dompet' as const, unitId: 'all', amount, description, recordedBy: 'Pemilik', isInternalTransfer: true, syncedToSheets: false };
  sim.d.cashLedger.unshift(
    { ...base, id: uid(sim, 'led-out'), direction: 'out', walletId: from },
    { ...base, id: uid(sim, 'led-in'), direction: 'in', walletId: to }
  );
}

/** Malam hari: uang laci di atas modal kembalian disetor ke bank, saldo QRIS dicairkan ke bank. */
function depositCash(sim: Sim, daysAgo: number, keep: number): void {
  const t = when(sim, daysAgo, 21, 30);
  if (!t) return;
  moveMoney(sim, t, 'wal-tunai', 'wal-bank', Math.floor((balanceOf(sim.d, 'wal-tunai') - keep) / 50_000) * 50_000, 'Setor uang laci ke rekening bank');
  moveMoney(sim, t, 'wal-qris', 'wal-bank', balanceOf(sim.d, 'wal-qris'), 'Pencairan saldo QRIS ke rekening bank');
}

/** Pencairan bagi hasil: semua hak petugas sampai hari itu dibayar, dicatat per unit. */
function payShares(sim: Sim, daysAgo: number): void {
  const t = when(sim, daysAgo, 19);
  if (!t) return;
  const { d } = sim;
  const owed = new Map<string, number>();
  d.sales
    .filter((s) => s.createdAt <= t && s.fulfillment !== 'pesanan')
    .forEach((s) => s.lines.forEach((l) => owed.set(l.unitId, (owed.get(l.unitId) || 0) + l.operatorShareAmount)));
  d.cashLedger
    .filter((l) => l.category === 'bagi_hasil_anggota' && l.direction === 'out')
    .forEach((l) => owed.set(l.unitId, (owed.get(l.unitId) || 0) - l.amount));
  owed.forEach((amount, unitId) => {
    if (amount <= 0) return;
    const wallet = fund(sim, t, amount, 'bagi hasil', ['wal-tunai', 'wal-bank', 'wal-qris']);
    expense(d, uid(sim, 'led'), t, 'bagi_hasil_anggota', unitId, wallet, amount, 'Pencairan bagi hasil petugas minggu ini');
  });
}

/** Pelanggan melunasi utangnya beberapa hari setelah transaksi. */
function collectDebts(sim: Sim, daysAgo: number, afterDays: number): void {
  const t = when(sim, daysAgo, 16, 30);
  if (!t) return;
  const limit = new Date(new Date(t).getTime() - afterDays * DAY).toISOString();
  sim.d.sales
    .filter((s) => s.remainingDebt > 0 && s.fulfillment !== 'pesanan' && s.createdAt <= limit)
    .forEach((s) => {
      const pay = s.remainingDebt;
      const walletId = sim.r() < 0.5 ? 'wal-tunai' : 'wal-qris';
      s.amountPaid += pay;
      s.remainingDebt = 0;
      s.paymentStatus = 'lunas';
      s.installments.push({ id: uid(sim, 'inst'), paidAt: t, amount: pay, walletId, note: 'Pelunasan PO / Piutang' });
      splitByUnit(s.lines, pay).forEach(([unitId, share]) =>
        sim.d.cashLedger.unshift({
          id: uid(sim, 'led'),
          createdAt: t,
          direction: 'in',
          activity: 'operasi',
          category: 'pelunasan_piutang',
          unitId,
          walletId,
          amount: share,
          description: `Pelunasan Piutang Nota ${s.invoiceNumber} (${s.customerName || 'Pelanggan'})`,
          referenceId: s.id,
          recordedBy: 'Kasir',
          syncedToSheets: false,
        })
      );
    });
}

/** Satu nota pada jam tertentu; dilewati bila jamnya belum tiba. */
function sellAt(sim: Sim, daysAgo: number, hm: [number, number], cart: Line[], payment: Parameters<typeof sell>[4], cashier: string): void {
  const t = when(sim, daysAgo, hm[0], hm[1]);
  if (!t || !cart.length) return;
  sell(sim.d, sim.seq, t, cart, payment, cashier);
}

function randomPayment(sim: Sim, cash: number, qris: number): { method: PaymentMethod; walletId: string } {
  const x = sim.r();
  const method: PaymentMethod = x < cash ? 'tunai' : x < cash + qris ? 'qris' : 'transfer';
  return { method, walletId: walletFor(method) };
}


// ==================== Fitur tempat, acara, karyawan ====================

/** Lokasi tetap utama usaha (outlet). Penjualan biasa tercatat di sini. */
function mainLocation(d: Draft, name: string, now: number): void {
  d.place = name;
  d.events.push({ id: `evt-${d.events.length + 1}`, name, kind: 'lokasi', createdAt: past(SIM_DAYS + 30, now) });
}

/** Acara dengan tanggal mulai dan lama hari. daysAgo negatif = acara yang akan datang. */
function planEvent(d: Draft, name: string, startDaysAgo: number, days: number, now: number): void {
  const start = new Date(now - startDaysAgo * DAY);
  start.setHours(12, 0, 0, 0);
  const end = new Date(start.getTime() + (days - 1) * DAY);
  d.events.push({
    id: `evt-${d.events.length + 1}`,
    name,
    kind: 'acara',
    date: start.toISOString(),
    endDate: end.toISOString(),
    createdAt: past(Math.max(startDaysAgo + 14, 1), now),
  });
}

/** Satu hari acara: shift dibuka dengan nama acara, lalu ditutup. Penjualan di dalam `run` tercatat untuk acara itu. */
function eventDay(sim: Sim, daysAgo: number, name: string, cashier: string, open: number, close: number, run: () => void): void {
  const t0 = when(sim, daysAgo, open);
  const t1 = when(sim, daysAgo, close);
  if (!t0 || !t1) return;
  const prev = sim.d.place;
  sim.d.place = name;
  run();
  sim.d.place = prev;
  sim.d.shifts.push({
    id: uid(sim, 'shf'),
    openedAt: t0,
    closedAt: t1,
    cashierName: cashier,
    eventName: name,
    stockSource: 'booth',
    openingCash: 200_000,
    status: 'closed',
  });
}

/** Tagihan yang ditandai untuk satu tempat atau acara; oneOff untuk biaya sekali bayar. */
function billFor(
  sim: Sim,
  daysAgo: number,
  hour: number,
  category: CashLedgerEntry['category'],
  amount: number,
  description: string,
  opts: { eventName?: string; oneOff?: boolean; unitId?: string } = {}
): void {
  const before = sim.d.cashLedger.length;
  bill(sim, daysAgo, hour, category, opts.unitId || 'all', amount, description);
  if (sim.d.cashLedger.length === before) return;
  const e = sim.d.cashLedger[0];
  if (opts.eventName) e.eventName = opts.eventName;
  if (opts.oneOff) e.oneOff = true;
}

/** Sisa barang jadi atau bahan yang rusak atau dibuang, sama seperti lembar Sisa Barang di aplikasi. */
function wasteAt(sim: Sim, daysAgo: number, kind: 'item' | 'material', id: string, qty: number, reason: string, eventName?: string): void {
  const t = when(sim, daysAgo, 21);
  if (!t) return;
  const { d } = sim;
  if (kind === 'item') {
    const c = d.catalog.find((x) => x.id === id) as CatalogMenuItem;
    const q = Math.min(qty, c.finishedStock);
    if (q <= 0) return;
    c.finishedStock -= q;
    d.stockMutations.unshift({
      id: uid(sim, 'mut'), createdAt: t, rawMaterialId: c.id, rawMaterialName: c.name, catalogItemId: c.id,
      mutationType: 'stok_opname_waste', quantityRecipeUnit: -q, recipeUnit: c.unitLabel, totalCostImpact: Math.round(q * c.manualHpp),
      location: 'booth', note: `${reason}${eventName ? `, acara ${eventName}` : ''}`, recordedBy: 'Pemilik', eventName,
    });
    return;
  }
  const m = d.materials.find((x) => x.id === id) as RawMaterial;
  const q = Math.min(qty, m.stockBooth + m.stockBasecamp);
  if (q <= 0) return;
  const fromBooth = Math.min(q, Math.max(0, m.stockBooth));
  m.stockBooth -= fromBooth;
  m.stockBasecamp -= q - fromBooth;
  ([['booth', fromBooth], ['basecamp', q - fromBooth]] as const).forEach(([loc, part]) => {
    if (part <= 0) return;
    d.stockMutations.unshift({
      id: uid(sim, 'mut'), createdAt: t, rawMaterialId: m.id, rawMaterialName: m.name,
      mutationType: 'stok_opname_waste', quantityRecipeUnit: -part, recipeUnit: m.recipeUnit, totalCostImpact: Math.round(part * m.costPerRecipeUnit),
      location: loc, note: `${reason}${eventName ? `, acara ${eventName}` : ''}`, recordedBy: 'Pemilik', eventName,
    });
  });
}

/**
 * Pencairan bagi hasil acara, dengan aturan yang sama seperti Bagi Hasil Acara: laba acara dihitung dulu,
 * 30 persen untuk kas usaha, sisanya dibagi menurut bobot beban kerja. Acara rugi tidak dibagi.
 */
function payEvent(sim: Sim, daysAgo: number, eventName: string, weights: [string, number][], cancelFirst = false): void {
  const t = when(sim, daysAgo, 20);
  if (!t) return;
  const profit = computeEventProfit(sim.d as unknown as KmhAppState, eventName).profit;
  const pool = Math.floor((profit * (1 - DEFAULT_EVENT_SETTINGS.kasPercent / 100)) / 500) * 500;
  if (pool <= 0) return;
  const total = weights.reduce((a, [, w]) => a + w, 0);
  const rows = weights.map(([name, w]) => [name, Math.floor((pool * w) / total / 500) * 500] as [string, number]);
  rows.forEach(([name, amount], i) => {
    const wallet = fund(sim, t, amount, 'bagi hasil acara', ['wal-tunai', 'wal-bank', 'wal-qris']);
    const id = uid(sim, 'led');
    sim.d.cashLedger.unshift({
      id, createdAt: t, direction: 'out', activity: 'operasi', category: 'bagi_hasil_acara', unitId: 'all', walletId: wallet, amount,
      description: `Bagi hasil acara ${eventName} untuk ${name}`, recordedBy: 'Pemilik', eventName, syncedToSheets: false,
    });
    // Contoh salah catat yang dibatalkan, lalu dicatat ulang dengan jumlah yang benar.
    if (cancelFirst && i === 0) {
      const t2 = when(sim, daysAgo, 21) || t;
      sim.d.cashLedger.unshift({
        id: uid(sim, 'led'), createdAt: t2, direction: 'in', activity: 'operasi', category: 'bagi_hasil_acara', unitId: 'all', walletId: wallet,
        amount, description: `Batal: Bagi hasil acara ${eventName} untuk ${name}`, referenceId: id, recordedBy: 'Pemilik', eventName, syncedToSheets: false,
      });
      const fixed = Math.round(amount * 0.9 / 500) * 500;
      sim.d.cashLedger.unshift({
        id: uid(sim, 'led'), createdAt: t2, direction: 'out', activity: 'operasi', category: 'bagi_hasil_acara', unitId: 'all', walletId: wallet,
        amount: fixed, description: `Bagi hasil acara ${eventName} untuk ${name}`, recordedBy: 'Pemilik', eventName, syncedToSheets: false,
      });
    }
  });
}

/** Karyawan mengambil jatah gratis (dan kadang membeli dengan harga karyawan). */
function staffTake(sim: Sim, daysAgo: number, hour: number, staff: { id: string; name: string }, lines: Line[], cashier: string): void {
  sellAt(sim, daysAgo, [hour, 15], lines, { method: 'tunai', walletId: 'wal-tunai', staff }, cashier);
}

// ==================== 1. Usaha Produk: Kedai Kopi (untung) ====================

function buildProduk(now: number): KmhAppState {
  const d = emptyDraft('Kedai Kopi Sejahtera (Contoh)');
  d.promoPlan = [{ promo: demoPromo('promo-pelajar', 'Promo Pelajar', 'persen', 10, { maxDiscount: 10_000 }), every: 9 }];
  const U = 'unit-utama';
  d.units = [{ id: U, code: 'KEDAI', name: 'Kedai Kopi', type: 'produk', description: 'Minuman kopi, teh, dan camilan', defaultSharePercent: 0 }];
  d.operators = [{ id: 'op-dina', name: 'Dina', role: 'barista', unitId: U }];
  d.suppliers = [
    { id: 'sup-kopi', name: 'Roastery Kopi Lokal', phone: '', materialsNote: 'Biji kopi' },
    { id: 'sup-grosir', name: 'Toko Grosir Bahan Minuman', phone: '', materialsNote: 'Susu, creamer, gula aren, teh, cup' },
  ];
  d.wallets[0].openingBalance = 300_000;
  d.wallets[1].openingBalance = 150_000;
  d.wallets[2].openingBalance = 4_500_000;

  d.materials = [
    mat('mat-kopi', 'BHN-01', 'Biji Kopi', U, 'kg (1.000 gram)', 'gram', 1000, 180_000, 3000, 600, { supplierId: 'sup-kopi' }),
    mat('mat-uht', 'BHN-02', 'Susu UHT', U, 'liter (1.000 ml)', 'ml', 1000, 18_000, 24000, 5000, { supplierId: 'sup-grosir', packUnits: [{ name: 'dus', factor: 12_000, contains: 12, containsUnit: 'liter' }] }),
    mat('mat-creamer', 'BHN-03', 'Creamer Bubuk', U, 'kg (1.000 gram)', 'gram', 1000, 60_000, 2000, 400, { supplierId: 'sup-grosir' }),
    mat('mat-aren', 'BHN-04', 'Gula Aren Cair', U, 'liter (1.000 ml)', 'ml', 1000, 40_000, 4000, 800, { supplierId: 'sup-grosir' }),
    mat('mat-es', 'BHN-05', 'Es Batu', U, 'karung (10 kg)', 'gram', 10000, 15_000, 30000, 8000),
    mat('mat-teh', 'BHN-06', 'Teh Seduh', U, 'pak (100 kantong)', 'kantong', 100, 25_000, 200, 40, { supplierId: 'sup-grosir' }),
    mat('mat-gula', 'BHN-07', 'Gula Pasir', U, 'kg (1.000 gram)', 'gram', 1000, 17_000, 4000, 800),
    mat('mat-cup', 'KMS-01', 'Cup, Tutup, dan Sedotan', U, 'slop (50 pcs)', 'pcs', 50, 45_000, 400, 100, { category: 'kemasan', supplierId: 'sup-grosir' }),
    mat('mat-botol', 'KMS-02', 'Botol Plastik 250 ml', U, 'pak (25 botol)', 'botol', 25, 50_000, 100, 25, { category: 'kemasan', supplierId: 'sup-grosir' }),
    olahan('mat-espresso', 'Espresso', U, 'ml', [{ rawMaterialId: 'mat-kopi', amount: 13 }], 40),
    olahan('mat-susucreamer', 'Susu Creamer', U, 'ml', [
      { rawMaterialId: 'mat-uht', amount: 1000 },
      { rawMaterialId: 'mat-creamer', amount: 100 },
    ], 1050),
  ];
  d.recipes = [
    recipe('rcp-kopsuren', U, 'Kopsuren', d.materials, [['mat-espresso', 40], ['mat-susucreamer', 120], ['mat-es', 100], ['mat-aren', 20], ['mat-cup', 1]]),
    recipe('rcp-americano', U, 'Es Americano', d.materials, [['mat-espresso', 40], ['mat-es', 150], ['mat-cup', 1]]),
    recipe('rcp-esteh', U, 'Es Teh Manis', d.materials, [['mat-teh', 1], ['mat-gula', 20], ['mat-es', 150], ['mat-cup', 1]]),
    // Kopsuren botol: dibuat sendiri per botol, disimpan di kulkas paling lama seminggu
    recipe('rcp-kopsuren-botol', U, 'Kopsuren Botol', d.materials, [['mat-espresso', 40], ['mat-susucreamer', 180], ['mat-aren', 30], ['mat-botol', 1]]),
  ];
  d.catalog = [
    item('cat-kopsuren', 'KD-01', 'Kopsuren (Kopi Susu Gula Aren)', 'Kopsuren', U, 'racikan_resep', 18_000, 'gelas', {
      recipeId: 'rcp-kopsuren',
      optionGroups: [
        group('ukuran', 'Ukuran', 'satu', [['Sedang', 0], ['Besar', 5_000, [{ rawMaterialId: 'mat-susucreamer', amount: 60 }, { rawMaterialId: 'mat-es', amount: 50 }]]]),
        group('tambahan', 'Tambahan', 'beberapa', [['Extra shot', 5_000, [{ rawMaterialId: 'mat-espresso', amount: 40 }]], ['Gula aren ekstra', 2_000, [{ rawMaterialId: 'mat-aren', amount: 10 }]]]),
        requests('Kurang gula', 'Kurang es', 'Tanpa es'),
      ],
    }),
    item('cat-americano', 'KD-02', 'Es Americano', 'Americano', U, 'racikan_resep', 15_000, 'gelas', { recipeId: 'rcp-americano' }),
    item('cat-esteh', 'KD-03', 'Es Teh Manis', 'Es Teh', U, 'racikan_resep', 6_000, 'gelas', { recipeId: 'rcp-esteh', optionGroups: [requests('Kurang manis', 'Tanpa es')] }),
    item('cat-keripik', 'KD-04', 'Keripik Pisang 100 g', 'Keripik Pisang', U, 'barang_jadi', 12_000, 'bungkus', {
      hppMode: 'manual',
      manualHpp: 8_000,
      finishedStock: 40,
      // Harga grosir: mulai 5 bungkus lebih murah. Bisa dicoba di Kasir.
      tierPrices: [{ minQty: 5, price: 11_000 }, { minQty: 10, price: 10_000 }],
    }),
    item('cat-bubuk', 'KD-05', 'Kopi Bubuk 200 g', 'Kopi Bubuk', U, 'barang_jadi', 55_000, 'bungkus', { hppMode: 'manual', manualHpp: 38_000, finishedStock: 12 }),
    item('cat-botol', 'KD-06', 'Kopsuren Botol 250 ml', 'Kopsuren Botol', U, 'barang_jadi', 25_000, 'botol', {
      recipeId: 'rcp-kopsuren-botol',
      autoDeductBom: false,
      shelfLifeDays: 7,
      // Harga per kemasan: pak isi 6 lebih murah dari 6 botol satuan.
      sellPacks: [{ name: 'pak', contains: 6, price: 135_000 }],
    }),
    item('cat-ongkir', 'KD-07', 'Ongkos Kirim', 'Ongkir', U, 'jasa_layanan', 5_000, 'kali', { feeItem: true }),
  ];
  d.fixedAssets = [
    { id: 'ast-mesin', name: 'Mesin Espresso dan Grinder', unitId: U, purchasedAt: past(120, now), cost: 6_000_000, usefulLifeMonths: 48 },
  ];
  d.payables = [
    { id: 'pay-keripik', createdAt: at(6, 9, now), creditorName: 'Bu Ani (titip keripik)', unitId: U, description: '40 bungkus keripik pisang @ Rp 8.000', totalAmount: 320_000, paidAmount: 0, status: 'belum_lunas' },
  ];

  // Fitur tempat dan acara: kedai tetap, bazar tiga hari yang sudah lewat, festival yang akan datang
  mainLocation(d, 'Kedai Jalan Melati', now);
  const BAZAR = 'Bazar UMKM Alun-Alun';
  planEvent(d, BAZAR, 11, 3, now);
  planEvent(d, 'Festival Kopi Kota', -12, 2, now);
  d.businessLocation = { provinceId: 'jawa-timur', area: 'kota' };
  // Harga karyawan dan jatah: satu Kopsuren gratis per shift, Americano harga karyawan
  const kop = d.catalog.find((c) => c.id === 'cat-kopsuren') as CatalogMenuItem;
  kop.staffFreePerShift = 1;
  kop.staffPrice = 10_000;
  (d.catalog.find((c) => c.id === 'cat-americano') as CatalogMenuItem).staffPrice = 8_000;
  const dina = { id: 'op-dina', name: 'Dina' };
  const pelanggan = ['Mas Bayu', 'Kak Rani', 'Pak Gun', 'Mbak Sasa'];

  const sim = newSim(d, now, 3);
  for (let day = SIM_DAYS - 1; day >= 0; day--) {
    if (day === 26) bill(sim, day, 10, 'sewa_dan_bazar', U, 1_500_000, 'Sewa tempat bulan ini');
    if (day === 15) billFor(sim, day, 10, 'sewa_dan_bazar', 350_000, `Sewa stand ${BAZAR} tiga hari`, { eventName: BAZAR });
    if (day === 11) billFor(sim, day, 9, 'transport_logistik', 120_000, 'Sewa pikap angkut meja dan mesin ke alun-alun', { eventName: BAZAR });
    if (day === 10) billFor(sim, day, 16, 'perbaikan_alat', 85_000, 'Ganti kabel power sealer cup yang putus di stand', { eventName: BAZAR, oneOff: true });
    if (day === 17) billFor(sim, day, 14, 'perbaikan_alat', 250_000, 'Servis grinder kopi', { oneOff: true });
    if ([11, 10, 9].includes(day)) {
      eventDay(sim, day, BAZAR, 'Dina', 15, 22, () => {
        hoursOfDay(sim, dailyCount(sim, day, 30, 1.2), 15, 22).forEach((hm) => {
          const id = weighted(sim.r, [['cat-kopsuren', 50], ['cat-americano', 15], ['cat-esteh', 25], ['cat-botol', 10]]);
          const qty = sim.r() < 0.3 ? 2 : 1;
          if (inStock(d, id, qty, [])) sellAt(sim, day, hm, [{ itemId: id, qty, operatorId: 'op-dina' }], randomPayment(sim, 0.4, 0.6), 'Dina');
        });
      });
    }
    if (day === 9) wasteAt(sim, day, 'material', 'mat-uht', 2000, 'Susu UHT sisa bazar sudah dibuka dan basi', BAZAR);
    if (day === 8) payEvent(sim, day, BAZAR, [['Dina', 2], ['Raka (teman bantu jaga)', 1]]);
    // Produksi: kopi botol tiap minggu; sebelum bazar, susu creamer dan botolan disiapkan lebih dulu.
    if (day % 7 === 3) produceAt(sim, day, 6, { kind: 'item', id: 'cat-botol', quantity: 12, location: 'booth', shelfLifeDays: 7 }, 'Dina');
    if (day === 12) {
      produceAt(sim, day, 19, { kind: 'material', id: 'mat-susucreamer', quantity: 3150, location: 'basecamp' }, 'Dina');
      produceAt(sim, day, 20, { kind: 'item', id: 'cat-botol', quantity: 24, location: 'basecamp', shelfLifeDays: 7 }, 'Dina');
    }
    if (day === 9) wasteAt(sim, day, 'material', 'mat-susucreamer', 300, 'Sisa susu creamer bazar tidak habis, dibuang', BAZAR);
    // Pesanan PO kopi botol bulanan: dipesan dan dibayar dulu, diproduksi, lalu diserahkan.
    if (day === 6) sellAt(sim, day, [10, 0], [{ itemId: 'cat-botol', qty: 30 }], { method: 'transfer', walletId: 'wal-bank', customer: 'Kantor Kelurahan Melati', preorder: true, due: { at: dueDateFromToday(-5, sim.now), time: '09.00', note: 'Rapat bulanan kelurahan' } }, 'Dina');
    // Pesanan yang masih menunggu: lunas di depan untuk besok, dan uang muka untuk hari ini.
    if (day === 1) sellAt(sim, day, [19, 0], [{ itemId: 'cat-botol', qty: 20 }], { method: 'transfer', walletId: 'wal-bank', customer: 'Bu Rina', preorder: true, due: { at: dueDateFromToday(1, sim.now), time: '10.00', phone: '0812-3456-7890' } }, 'Dina');
    if (day === 0) sellAt(sim, day, [7, 30], [{ itemId: 'cat-kopsuren', qty: 15 }], { method: 'piutang_po', walletId: 'wal-tunai', paid: 100_000, customer: 'Arisan RT 05', preorder: true, due: { at: dueDateFromToday(0, sim.now), time: '15.00', note: 'Antar ke balai RT 05' } }, 'Dina');
    if (day === 5) produceAt(sim, day, 6, { kind: 'item', id: 'cat-botol', quantity: 30, location: 'basecamp', shelfLifeDays: 7 }, 'Dina');
    if (day === 5) deliverAt(sim, day, 9, 'Kantor Kelurahan Melati', 'Dina');
    staffTake(sim, day, 7, dina, [{ itemId: 'cat-kopsuren', qty: 1, staffFree: true }], 'Dina');
    if (day % 6 === 0) staffTake(sim, day, 16, dina, [{ itemId: 'cat-americano', qty: 1, unitPrice: 8_000 }], 'Dina');
    if (day === 20) bill(sim, day, 11, 'listrik_internet_air', U, 450_000, 'Listrik, air, dan internet');
    if (day === 12) {
      const t = when(sim, day, 10);
      if (t) income(d, 'led-hibah', t, 'hibah_bantuan', U, 'wal-bank', 2_000_000, 'Bantuan usaha mikro dari Dinas Koperasi');
    }
    if (day === 2) bill(sim, day, 20, 'prive_pemilik', 'all', 2_500_000, 'Ambil uang untuk kebutuhan rumah', 'pendanaan');
    if (day === payday(sim)) bill(sim, day, 21, 'gaji_karyawan', U, 2_000_000, `Gaji Dina bulan ${payMonth(sim)}`);
    restock(sim, day, 'Dina');
    hoursOfDay(sim, dailyCount(sim, day, 26, 1.35), 7, 21).forEach((hm) => {
      const cart: Line[] = [];
      const lines = sim.r() < 0.35 ? 2 : 1;
      for (let i = 0; i < lines; i++) {
        const id = weighted(sim.r, [['cat-kopsuren', 40], ['cat-americano', 15], ['cat-esteh', 25], ['cat-keripik', 11], ['cat-bubuk', 4], ['cat-botol', 5]]);
        const qty = id === 'cat-bubuk' ? 1 : sim.r() < 0.3 ? 2 : 1;
        if (inStock(d, id, qty, cart)) cart.push({ itemId: id, qty, operatorId: 'op-dina' });
      }
      const pay = randomPayment(sim, 0.45, 0.5);
      sellAt(sim, day, hm, cart, sim.r() < 0.1 ? { ...pay, customer: choose(sim.r, pelanggan) } : pay, 'Dina');
    });
    depositCash(sim, day, 300_000);
  }
  newFeatureRecords(d, now, U, 'es batu dan gula', 85000);
  return finish(d, now, 'Dina', 300_000, {
    extraMonthly: { lainnya: 100_000 },
    ownerWageMonthly: 3_000_000,
  });
}

// ==================== 2. Usaha Jasa: Laundry (rugi) ====================

function buildJasa(now: number): KmhAppState {
  const d = emptyDraft('Laundry Bersih Kilat (Contoh)');
  d.promoPlan = [{ promo: demoPromo('promo-langganan', 'Diskon Langganan', 'persen', 10, { maxDiscount: 15_000 }), every: 8 }];
  const U = 'unit-utama';
  d.units = [{ id: U, code: 'LAUNDRY', name: 'Laundry Kiloan', type: 'jasa', description: 'Cuci, setrika, dan cuci satuan', defaultSharePercent: 0 }];
  d.operators = [{ id: 'op-rudi', name: 'Rudi', role: 'kasir', unitId: U }];
  d.suppliers = [{ id: 'sup-sabun', name: 'Distributor Sabun Laundry', phone: '', materialsNote: 'Deterjen, pewangi, plastik' }];
  d.wallets[0].openingBalance = 200_000;
  d.wallets[2].openingBalance = 3_000_000;

  d.materials = [
    mat('mat-deterjen', 'BHN-01', 'Deterjen Cair', U, 'jeriken (5 liter)', 'ml', 5000, 85_000, 10000, 2000, { category: 'habis_pakai_jasa', supplierId: 'sup-sabun' }),
    mat('mat-pewangi', 'BHN-02', 'Pewangi Pakaian', U, 'jeriken (5 liter)', 'ml', 5000, 95_000, 5000, 1000, { category: 'habis_pakai_jasa', supplierId: 'sup-sabun' }),
    mat('mat-plastik', 'KMS-01', 'Plastik Kemasan Laundry', U, 'pak (100 lembar)', 'lembar', 100, 30_000, 200, 40, { category: 'kemasan', supplierId: 'sup-sabun' }),
  ];
  d.recipes = [
    recipe('rcp-ckl', U, 'Cuci Kering Lipat per kg', d.materials, [['mat-deterjen', 30], ['mat-pewangi', 15], ['mat-plastik', 0.25]]),
    recipe('rcp-cks', U, 'Cuci Kering Setrika per kg', d.materials, [['mat-deterjen', 30], ['mat-pewangi', 20], ['mat-plastik', 0.25]]),
    recipe('rcp-bedcover', U, 'Cuci Bedcover', d.materials, [['mat-deterjen', 120], ['mat-pewangi', 40], ['mat-plastik', 1]]),
  ];
  d.catalog = [
    item('cat-ckl', 'LD-01', 'Cuci Kering Lipat', 'Cuci Lipat', U, 'jasa_layanan', 6_000, 'kg', {
      recipeId: 'rcp-ckl',
      minQty: 3,
      optionGroups: [group('tambahan', 'Tambahan', 'beberapa', [['Pewangi ekstra', 1_000, [{ rawMaterialId: 'mat-pewangi', amount: 10 }]]]), requests('Pisahkan pakaian putih', 'Lipat terpisah per orang')],
    }),
    item('cat-cks', 'LD-02', 'Cuci Kering Setrika', 'Cuci Setrika', U, 'jasa_layanan', 8_000, 'kg', { recipeId: 'rcp-cks', minQty: 3, optionGroups: [requests('Pisahkan pakaian putih', 'Gantung, jangan dilipat')] }),
    item('cat-setrika', 'LD-03', 'Setrika Saja', 'Setrika', U, 'jasa_layanan', 5_000, 'kg'),
    item('cat-bedcover', 'LD-04', 'Cuci Bedcover', 'Bedcover', U, 'jasa_layanan', 30_000, 'buah', { recipeId: 'rcp-bedcover' }),
    item('cat-ekspres', 'LD-05', 'Tambahan Ekspres 6 Jam', 'Ekspres', U, 'jasa_layanan', 10_000, 'order'),
    item('cat-antar', 'LD-06', 'Antar Jemput', 'Antar Jemput', U, 'jasa_layanan', 10_000, 'kali', { feeItem: true }),
  ];
  d.fixedAssets = [
    { id: 'ast-mesincuci', name: 'Mesin Cuci dan Pengering', unitId: U, purchasedAt: past(120, now), cost: 9_600_000, usefulLifeMonths: 60 },
  ];

  // Laundry tetap di ruko, ikut satu acara promosi yang ternyata rugi
  mainLocation(d, 'Ruko Laundry Perumahan', now);
  const CFD = 'Stand Promo Car Free Day';
  planEvent(d, CFD, 13, 1, now);
  d.businessLocation = { provinceId: 'jawa-barat', area: 'kota' };
  (d.catalog.find((c) => c.id === 'cat-cks') as CatalogMenuItem).staffPrice = 5_000;
  const rudi = { id: 'op-rudi', name: 'Rudi' };

  const sim = newSim(d, now, 5);
  const customers = ['Pak Hendra', 'Bu Lina', 'Mbak Tari', 'Mas Yoga', 'Bu Endang', 'Kos Melati'];
  for (let day = SIM_DAYS - 1; day >= 0; day--) {
    if (day === 25) bill(sim, day, 10, 'sewa_dan_bazar', U, 2_500_000, 'Sewa ruko bulan ini');
    if (day === 18) bill(sim, day, 11, 'listrik_internet_air', U, 1_100_000, 'Listrik mesin cuci dan pengering, air PDAM');
    if (day === 14) bill(sim, day, 10, 'kemasan_umum', U, 150_000, 'Hanger, kertas nota, dan kantong besar');
    if (day === 10) {
      const t = when(sim, day, 9);
      if (t) income(d, 'led-modal', t, 'modal_dan_hibah', U, 'wal-bank', 2_000_000, 'Tambahan modal pemilik untuk menutup sewa dan gaji');
    }
    if (day === payday(sim)) bill(sim, day, 20, 'gaji_karyawan', U, 1_800_000, `Gaji Rudi bulan ${payMonth(sim)}`);
    if (day === 16) billFor(sim, day, 10, 'sewa_dan_bazar', 200_000, `Sewa lapak ${CFD}`, { eventName: CFD });
    if (day === 14) billFor(sim, day, 15, 'kemasan_umum', 175_000, 'Cetak brosur dan banner promo', { eventName: CFD });
    if (day === 21) billFor(sim, day, 13, 'perbaikan_alat', 175_000, 'Ganti selang pembuangan mesin cuci yang bocor', { oneOff: true });
    if (day === 13) {
      eventDay(sim, day, CFD, 'Rudi', 6, 10, () => {
        // Promo: cuci bedcover diskon, pelanggan baru sedikit
        hoursOfDay(sim, 4, 6, 10).forEach((hm) =>
          sellAt(sim, day, hm, [{ itemId: 'cat-bedcover', qty: 1 }], { ...randomPayment(sim, 0.7, 0.3), discount: 5_000, customer: choose(sim.r, customers) }, 'Rudi')
        );
      });
    }
    if (day === 8) staffTake(sim, day, 19, rudi, [{ itemId: 'cat-cks', qty: 3, unitPrice: 5_000 }], 'Rudi');
    restock(sim, day, 'Rudi');
    hoursOfDay(sim, dailyCount(sim, day, 5, 1.3), 7, 20).forEach((hm) => {
      const id = weighted(sim.r, [['cat-ckl', 45], ['cat-cks', 35], ['cat-setrika', 8], ['cat-bedcover', 12]]);
      const qty = id === 'cat-bedcover' ? 1 + Math.floor(sim.r() * 2) : 2 + Math.floor(sim.r() * 5);
      const cart: Line[] = [{ itemId: id, qty }];
      if (sim.r() < 0.15) cart.push({ itemId: 'cat-ekspres', qty: 1 });
      // Lebih dari separuh pelanggan membayar saat mengambil cucian
      const payment = sim.r() < 0.55
        ? { method: 'piutang_po' as PaymentMethod, walletId: 'wal-tunai', paid: 0, customer: choose(sim.r, customers) }
        : randomPayment(sim, 0.6, 0.4);
      sellAt(sim, day, hm, cart, payment, 'Rudi');
    });
    collectDebts(sim, day, 2);
    depositCash(sim, day, 200_000);
  }
  newFeatureRecords(d, now, U, 'pewangi dan plastik', 60000);
  return finish(d, now, 'Rudi', 150_000, {
    extraMonthly: { lainnya: 150_000 },
    ownerWageMonthly: 2_500_000,
  });
}

// ==================== 3. Produk & Jasa: Pijat + Toko Herbal (untung tipis) ====================

function buildCampuran(now: number): KmhAppState {
  const d = emptyDraft('Rumah Sehat Pijat dan Herbal (Contoh)');
  d.promoPlan = [
    { promo: demoPromo('promo-member', 'Gratis Member', 'persen', 100, { itemIds: ['cat-pijat60'] }), every: 13 },
    { promo: demoPromo('promo-lansia', 'Diskon Lansia', 'persen', 20), every: 10 },
  ];
  const J = 'unit-pijat';
  const P = 'unit-herbal';
  d.units = [
    { id: J, code: 'PIJAT', name: 'Jasa Pijat', type: 'jasa', description: 'Pijat kebugaran oleh terapis', defaultSharePercent: 50 },
    { id: P, code: 'HERBAL', name: 'Toko Herbal', type: 'produk', description: 'Minyak urut, jamu, dan produk herbal', defaultSharePercent: 0 },
  ];
  d.operators = [
    { id: 'op-arif', name: 'Arif', role: 'terapis', unitId: J },
    { id: 'op-sinta', name: 'Sinta', role: 'terapis', unitId: J },
    { id: 'op-wati', name: 'Bu Wati', role: 'kasir', unitId: P },
  ];
  d.suppliers = [{ id: 'sup-herbal', name: 'Pemasok Herbal', phone: '', materialsNote: 'Minyak urut, kunyit, asam jawa, gula merah, botol' }];
  d.wallets[0].openingBalance = 250_000;
  d.wallets[1].openingBalance = 100_000;
  d.wallets[2].openingBalance = 3_000_000;

  d.materials = [
    mat('mat-minyak', 'BHN-01', 'Minyak Urut Curah', J, 'liter (1.000 ml)', 'ml', 1000, 90_000, 4000, 800, { category: 'habis_pakai_jasa', supplierId: 'sup-herbal' }),
    mat('mat-handuk', 'BHN-02', 'Handuk Sekali Pakai', J, 'pak (50 lembar)', 'lembar', 50, 60_000, 200, 40, { category: 'habis_pakai_jasa' }),
    mat('mat-kunyit', 'BHN-03', 'Kunyit Segar', P, 'kg (1.000 gram)', 'gram', 1000, 20_000, 3000, 600, { supplierId: 'sup-herbal' }),
    mat('mat-asam', 'BHN-04', 'Asam Jawa', P, 'kg (1.000 gram)', 'gram', 1000, 30_000, 1500, 300, { supplierId: 'sup-herbal' }),
    mat('mat-gulamerah', 'BHN-05', 'Gula Merah', P, 'kg (1.000 gram)', 'gram', 1000, 22_000, 2500, 500, { supplierId: 'sup-herbal' }),
    mat('mat-botol', 'KMS-01', 'Botol Plastik 250 ml', P, 'pak (25 pcs)', 'pcs', 25, 37_500, 100, 25, { category: 'kemasan' }),
    olahan('mat-jamu', 'Sari Kunyit Asam', P, 'ml', [
      { rawMaterialId: 'mat-kunyit', amount: 250 },
      { rawMaterialId: 'mat-asam', amount: 100 },
      { rawMaterialId: 'mat-gulamerah', amount: 200 },
    ], 1500),
  ];
  d.recipes = [
    recipe('rcp-pijat30', J, 'Pijat 30 Menit', d.materials, [['mat-minyak', 15], ['mat-handuk', 1]]),
    recipe('rcp-pijat60', J, 'Pijat 60 Menit', d.materials, [['mat-minyak', 30], ['mat-handuk', 1]]),
    recipe('rcp-jamu', P, 'Jamu Kunyit Asam 250 ml', d.materials, [['mat-jamu', 250], ['mat-botol', 1]]),
  ];
  d.catalog = [
    item('cat-pijat30', 'PJ-01', 'Pijat Kebugaran 30 Menit', 'Pijat 30', J, 'jasa_layanan', 50_000, 'sesi', { durationMinutes: 30, recipeId: 'rcp-pijat30', operatorSharePercent: 50 }),
    item('cat-pijat60', 'PJ-02', 'Pijat Kebugaran 60 Menit', 'Pijat 60', J, 'jasa_layanan', 90_000, 'sesi', { durationMinutes: 60, recipeId: 'rcp-pijat60', operatorSharePercent: 50 }),
    item('cat-refleksi', 'PJ-03', 'Refleksi Kaki 30 Menit', 'Refleksi', J, 'jasa_layanan', 45_000, 'sesi', {
      durationMinutes: 30,
      operatorSharePercent: 50,
      optionGroups: [requests('Tekanan lembut', 'Tekanan kuat')],
    }),
    // Satu jasa dengan pilihan durasi: harga, minyak, dan lama kerja mengikuti pilihannya.
    item('cat-tradisional', 'PJ-04', 'Pijat Tradisional', 'Pijat Tradisional', J, 'jasa_layanan', 100_000, 'sesi', {
      durationMinutes: 60,
      recipeId: 'rcp-pijat60',
      operatorSharePercent: 50,
      optionGroups: [
        group('durasi', 'Durasi', 'satu', [['60 menit', 0, undefined, 60], ['90 menit', 40_000, [{ rawMaterialId: 'mat-minyak', amount: 15 }], 90]]),
        requests('Tekanan lembut', 'Tekanan kuat'),
      ],
    }),
    item('cat-panggilan', 'PJ-05', 'Ongkos Jalan Panggilan', 'Ongkos Jalan', J, 'jasa_layanan', 20_000, 'kali', { feeItem: true, operatorSharePercent: 100 }),
    item('cat-jamu', 'HB-01', 'Jamu Kunyit Asam 250 ml', 'Jamu', P, 'racikan_resep', 10_000, 'botol', { recipeId: 'rcp-jamu' }),
    item('cat-minyakbotol', 'HB-02', 'Minyak Urut Botol 60 ml', 'Minyak Urut', P, 'barang_jadi', 25_000, 'botol', { hppMode: 'manual', manualHpp: 13_000, finishedStock: 30 }),
    item('cat-koyo', 'HB-03', 'Koyo Herbal isi 10', 'Koyo', P, 'barang_jadi', 15_000, 'pak', { hppMode: 'manual', manualHpp: 9_000, finishedStock: 30 }),
  ];
  d.fixedAssets = [
    { id: 'ast-kasur', name: 'Kasur Pijat dan Kursi Refleksi', unitId: J, purchasedAt: past(150, now), cost: 4_800_000, usefulLifeMonths: 48 },
  ];
  d.payables = [
    { id: 'pay-koyo', createdAt: at(5, 9, now), creditorName: 'Pemasok Herbal', unitId: P, description: '30 pak koyo herbal, bayar akhir bulan', totalAmount: 270_000, paidAmount: 0, status: 'belum_lunas' },
  ];

  // Rumah pijat tetap, ikut pameran kesehatan dua hari
  mainLocation(d, 'Rumah Sehat Jalan Kenanga', now);
  const PAMERAN = 'Pameran Kesehatan Balai Kota';
  planEvent(d, PAMERAN, 6, 2, now);
  d.businessLocation = { provinceId: 'jawa-tengah', area: 'kota' };
  const jamu = d.catalog.find((c) => c.id === 'cat-jamu') as CatalogMenuItem;
  jamu.staffFreePerShift = 1;
  (d.catalog.find((c) => c.id === 'cat-koyo') as CatalogMenuItem).staffPrice = 11_000;
  const staffs = [{ id: 'op-arif', name: 'Arif' }, { id: 'op-sinta', name: 'Sinta' }, { id: 'op-wati', name: 'Bu Wati' }];

  const sim = newSim(d, now, 7);
  const therapists = ['op-arif', 'op-sinta'];
  const herbal = (): Line => {
    const id = weighted(sim.r, [['cat-jamu', 50], ['cat-minyakbotol', 25], ['cat-koyo', 25]]);
    return { itemId: id, qty: id === 'cat-minyakbotol' ? 1 : 1 + Math.floor(sim.r() * 2) };
  };
  for (let day = SIM_DAYS - 1; day >= 0; day--) {
    if (day === 26) bill(sim, day, 10, 'sewa_dan_bazar', 'all', 1_200_000, 'Sewa tempat bulan ini');
    if (day === 19) bill(sim, day, 11, 'listrik_internet_air', 'all', 350_000, 'Listrik dan air');
    if (day === 2) bill(sim, day, 20, 'prive_pemilik', 'all', 1_500_000, 'Ambil uang untuk kebutuhan rumah', 'pendanaan');
    if (day === payday(sim)) bill(sim, day, 20, 'gaji_karyawan', P, 1_500_000, `Gaji Bu Wati bulan ${payMonth(sim)}`);
    if (day === 9) billFor(sim, day, 10, 'sewa_dan_bazar', 300_000, `Sewa stand ${PAMERAN} dua hari`, { eventName: PAMERAN });
    if (day === 6) billFor(sim, day, 8, 'transport_logistik', 80_000, 'Angkut kursi refleksi ke balai kota', { eventName: PAMERAN });
    if (day === 22) billFor(sim, day, 11, 'perbaikan_alat', 350_000, 'Servis AC ruang pijat', { oneOff: true });
    if (day === 6 || day === 5) {
      eventDay(sim, day, PAMERAN, 'Bu Wati', 9, 16, () => {
        hoursOfDay(sim, 15, 9, 16).forEach((hm) => {
          const cart: Line[] = [{ itemId: weighted(sim.r, [['cat-refleksi', 60], ['cat-pijat30', 40]]), qty: 1, operatorId: choose(sim.r, therapists) }];
          if (sim.r() < 0.5) cart.push({ itemId: 'cat-jamu', qty: 1 + Math.floor(sim.r() * 2) });
          sellAt(sim, day, hm, cart, randomPayment(sim, 0.6, 0.4), 'Bu Wati');
        });
      });
    }
    if (day === 5) wasteAt(sim, day, 'material', 'mat-kunyit', 400, 'Sari kunyit tidak habis di pameran, dibuang', PAMERAN);
    if (day === 4) payEvent(sim, day, PAMERAN, [['Arif', 4], ['Sinta', 4], ['Bu Wati', 3]]);
    staffTake(sim, day, 12, staffs[day % 3], [{ itemId: 'cat-jamu', qty: 1, staffFree: true }], 'Bu Wati');
    restock(sim, day, 'Bu Wati');
    hoursOfDay(sim, dailyCount(sim, day, 6, 1.4), 9, 20).forEach((hm) => {
      const cart: Line[] = [{ itemId: weighted(sim.r, [['cat-pijat60', 30], ['cat-pijat30', 30], ['cat-refleksi', 25], ['cat-tradisional', 15]]), qty: 1, operatorId: choose(sim.r, therapists) }];
      if (sim.r() < 0.3) {
        const h = herbal();
        if (inStock(d, h.itemId, h.qty, cart)) cart.push(h);
      }
      sellAt(sim, day, hm, cart, randomPayment(sim, 0.55, 0.4), 'Bu Wati');
    });
    hoursOfDay(sim, dailyCount(sim, day, 4, 1.2), 9, 20).forEach((hm) => {
      const h = herbal();
      sellAt(sim, day, hm, inStock(d, h.itemId, h.qty, []) ? [h] : [], randomPayment(sim, 0.6, 0.4), 'Bu Wati');
    });
    if (day % 7 === 1) payShares(sim, day);
    depositCash(sim, day, 250_000);
  }
  newFeatureRecords(d, now, d.units[0].id, 'kunyit dan gula merah', 70000);
  return finish(d, now, 'Bu Wati', 200_000, {
    extraMonthly: { lainnya: 100_000 },
    ownerWageMonthly: 2_500_000,
  });
}

// ==================== 4. Produk skala besar: Toko Sembako (untung) ====================

function buildProdukBesar(now: number): KmhAppState {
  const d = emptyDraft('Toko Sembako Makmur Jaya (Contoh)');
  d.promoPlan = [{ promo: demoPromo('promo-belanja', 'Potongan Belanja Banyak', 'rupiah', 5_000), every: 12 }];
  const R = 'unit-eceran';
  const G = 'unit-grosir';
  d.units = [
    { id: R, code: 'ECER', name: 'Toko Eceran', type: 'produk', description: 'Penjualan satuan ke pembeli rumah tangga', defaultSharePercent: 0 },
    { id: G, code: 'GROSIR', name: 'Grosir', type: 'produk', description: 'Penjualan partai ke warung dan pedagang', defaultSharePercent: 0 },
  ];
  d.operators = [
    { id: 'op-rina', name: 'Rina', role: 'kasir', unitId: R },
    { id: 'op-doni', name: 'Doni', role: 'kasir', unitId: R },
    { id: 'op-udin', name: 'Pak Udin', role: 'logistik', unitId: G },
  ];
  d.suppliers = [
    { id: 'sup-beras', name: 'Distributor Beras Sumber Rejeki', phone: '', materialsNote: 'Beras karung dan kemasan 5 kg' },
    { id: 'sup-minyak', name: 'Agen Minyak dan Gula', phone: '', materialsNote: 'Minyak goreng, gula pasir' },
    { id: 'sup-pt', name: 'Sales Distributor Makanan dan Minuman', phone: '', materialsNote: 'Mi instan, kopi sachet, air mineral, teh kotak, sabun' },
  ];
  d.wallets[0].openingBalance = 3_000_000;
  d.wallets[1].openingBalance = 800_000;
  d.wallets[2].openingBalance = 25_000_000;

  const bj = (id: string, sku: string, name: string, spoken: string, unit: string, price: number, hpp: number, stock: number, label: string) =>
    item(id, sku, name, spoken, unit, 'barang_jadi', price, label, { hppMode: 'manual', manualHpp: hpp, finishedStock: stock, minFinishedStock: Math.round(stock / 10) });
  d.catalog = [
    bj('cat-beras5', 'EC-01', 'Beras Premium 5 kg', 'Beras 5 kilo', R, 76_000, 69_000, 150, 'karung'),
    bj('cat-minyak1', 'EC-02', 'Minyak Goreng 1 liter', 'Minyak 1 liter', R, 18_500, 16_000, 300, 'pouch'),
    bj('cat-gula1', 'EC-03', 'Gula Pasir 1 kg', 'Gula 1 kilo', R, 17_500, 15_000, 250, 'bungkus'),
    bj('cat-telur', 'EC-04', 'Telur Ayam 1 kg', 'Telur', R, 29_000, 26_000, 120, 'kg'),
    bj('cat-mi', 'EC-05', 'Mi Instan Goreng', 'Mi goreng', R, 3_500, 2_900, 1000, 'bungkus'),
    bj('cat-kopi', 'EC-06', 'Kopi Sachet isi 10', 'Kopi sachet', R, 15_000, 12_500, 200, 'renceng'),
    bj('cat-sabun', 'EC-07', 'Sabun Mandi Batang', 'Sabun', R, 4_500, 3_600, 300, 'batang'),
    bj('cat-air', 'EC-08', 'Air Mineral 600 ml', 'Air mineral', R, 4_000, 2_800, 600, 'botol'),
    bj('cat-tehkotak', 'EC-09', 'Teh Kotak 300 ml', 'Teh kotak', R, 5_000, 3_800, 400, 'kotak'),
    bj('cat-gas', 'EC-10', 'Gas Elpiji 3 kg', 'Gas melon', R, 23_000, 19_500, 80, 'tabung'),
    bj('cat-berasK', 'GR-01', 'Beras Medium Karung 25 kg', 'Beras karung', G, 330_000, 305_000, 40, 'karung'),
    bj('cat-minyakD', 'GR-02', 'Minyak Goreng Dus 12 liter', 'Minyak dus', G, 205_000, 187_000, 40, 'dus'),
    bj('cat-gulaK', 'GR-03', 'Gula Pasir Karung 50 kg', 'Gula karung', G, 710_000, 665_000, 12, 'karung'),
    bj('cat-miD', 'GR-04', 'Mi Instan Dus isi 40', 'Mi dus', G, 116_000, 108_000, 60, 'dus'),
    bj('cat-airD', 'GR-05', 'Air Mineral Dus isi 24', 'Air dus', G, 48_000, 40_000, 60, 'dus'),
  ];
  // Fitur 1.5.1: harga grosir per jumlah, harga per kemasan, dan ongkos antar.
  patchCatalog(
    d,
    {
      'cat-mi': { tierPrices: [{ minQty: 10, price: 3_300 }], sellPacks: [{ name: 'dus', contains: 40, price: 120_000 }] },
      'cat-air': { tierPrices: [{ minQty: 12, price: 3_700 }], sellPacks: [{ name: 'dus', contains: 24, price: 85_000 }] },
      'cat-telur': { tierPrices: [{ minQty: 5, price: 28_000 }] },
      'cat-sabun': { tierPrices: [{ minQty: 6, price: 4_200 }] },
    },
    [item('cat-antar', 'EC-11', 'Ongkos Antar', 'Ongkos antar', R, 'jasa_layanan', 10_000, 'kali', { feeItem: true })]
  );
  d.fixedAssets = [
    { id: 'ast-pikap', name: 'Mobil Pikap Antar Barang', unitId: G, purchasedAt: past(400, now), cost: 135_000_000, usefulLifeMonths: 96 },
    { id: 'ast-kulkas', name: 'Kulkas Pajang Minuman', unitId: R, purchasedAt: past(300, now), cost: 7_500_000, usefulLifeMonths: 60 },
    { id: 'ast-rak', name: 'Rak Toko dan Meja Kasir', unitId: R, purchasedAt: past(500, now), cost: 9_000_000, usefulLifeMonths: 60 },
  ];
  d.payables = [
    { id: 'pay-beras', createdAt: at(8, 9, now), creditorName: 'Distributor Beras Sumber Rejeki', unitId: G, description: '20 karung beras 25 kg, tempo 14 hari', totalAmount: 6_100_000, paidAmount: 2_000_000, status: 'belum_lunas' },
    { id: 'pay-minyak', createdAt: at(4, 10, now), creditorName: 'Agen Minyak dan Gula', unitId: G, description: '30 dus minyak goreng, tempo 7 hari', totalAmount: 5_610_000, paidAmount: 0, status: 'belum_lunas' },
  ];
  income(d, 'led-kur', past(40, now), 'pinjaman_masuk', 'all', 'wal-bank', 50_000_000, 'Pinjaman KUR Bank untuk tambah stok, 36 bulan');

  // Toko tetap, pasar murah kelurahan satu hari, dan bazar Ramadan seminggu yang akan datang
  mainLocation(d, 'Toko Jalan Raya Pasar', now);
  const PASAR = 'Pasar Murah Kelurahan';
  planEvent(d, PASAR, 12, 1, now);
  planEvent(d, 'Bazar Ramadan Masjid Raya', -20, 7, now);
  d.businessLocation = { provinceId: 'jawa-timur', area: 'kota' };
  const air = d.catalog.find((c) => c.id === 'cat-air') as CatalogMenuItem;
  air.staffFreePerShift = 2;
  (d.catalog.find((c) => c.id === 'cat-beras5') as CatalogMenuItem).staffPrice = 71_000;
  const crew = [{ id: 'op-rina', name: 'Rina' }, { id: 'op-doni', name: 'Doni' }, { id: 'op-udin', name: 'Pak Udin' }];

  const sim = newSim(d, now, 11);
  const eceran = d.catalog.filter((c) => c.unitId === R).map((c) => c.id);
  const grosir = d.catalog.filter((c) => c.unitId === G).map((c) => c.id);
  const warung = ['Warung Bu Sri', 'Warung Pak Darto', 'Toko Kelontong Barokah', 'Warung Mak Ijah'];
  for (let day = SIM_DAYS - 1; day >= 0; day--) {
    if (day === 27) bill(sim, day, 10, 'sewa_dan_bazar', 'all', 4_000_000, 'Sewa ruko dua lantai bulan ini');
    if (day === 20) bill(sim, day, 11, 'listrik_internet_air', 'all', 950_000, 'Listrik, internet, dan air');
    if (day % 7 === 3) bill(sim, day, 15, 'transport_logistik', G, 300_000, 'Bensin dan tol antar barang grosir');
    if (day === 6) bill(sim, day, 9, 'pembayaran_utang_supplier', G, 2_000_000, 'Cicilan pertama utang beras');
    if (day === 2) {
      bill(sim, day, 10, 'cicilan_pinjaman', 'all', 1_389_000, 'Cicilan KUR (pokok)', 'pendanaan');
      bill(sim, day, 10, 'bunga_pinjaman', 'all', 250_000, 'Cicilan KUR (bunga)');
      bill(sim, day, 20, 'prive_pemilik', 'all', 5_000_000, 'Ambil uang untuk kebutuhan keluarga', 'pendanaan');
    }
    if (day === payday(sim)) bill(sim, day, 17, 'gaji_karyawan', 'all', 7_500_000, `Gaji tiga karyawan bulan ${payMonth(sim)}`);
    if (day === 14) billFor(sim, day, 10, 'sewa_dan_bazar', 150_000, `Sewa tenda ${PASAR}`, { eventName: PASAR });
    if (day === 12) billFor(sim, day, 7, 'transport_logistik', 120_000, 'Bensin pikap dan uang makan angkut barang', { eventName: PASAR });
    if (day === 19) billFor(sim, day, 9, 'perbaikan_alat', 650_000, 'Ganti ban dan servis rem mobil pikap', { oneOff: true });
    if (day === 12) {
      eventDay(sim, day, PASAR, 'Rina', 7, 13, () => {
        hoursOfDay(sim, 75, 7, 13).forEach((hm) => {
          const id = weighted(sim.r, [['cat-beras5', 40], ['cat-minyak1', 30], ['cat-gula1', 20], ['cat-telur', 10]]);
          const qty = 1 + Math.floor(sim.r() * 3);
          const cart: Line[] = inStock(d, id, qty, []) ? [{ itemId: id, qty }] : [];
          sellAt(sim, day, hm, cart, randomPayment(sim, 0.75, 0.25), 'Rina');
        });
      });
    }
    if (day === 12) wasteAt(sim, day, 'item', 'cat-telur', 3, 'Telur pecah saat diangkut', PASAR);
    if (day === 11) payEvent(sim, day, PASAR, [['Doni', 3], ['Rina', 3], ['Pak Udin', 4]], true);
    staffTake(sim, day, 12, crew[day % 3], [{ itemId: 'cat-air', qty: 2, staffFree: true }], 'Rina');
    if (day % 10 === 4) staffTake(sim, day, 18, crew[(day + 1) % 3], [{ itemId: 'cat-beras5', qty: 1, unitPrice: 71_000 }], 'Rina');
    restock(sim, day, 'Pak Udin');
    const cashier = (k: number) => (k % 2 ? 'Rina' : 'Doni');
    hoursOfDay(sim, dailyCount(sim, day, 45, 1.2), 7, 21).forEach((hm, k) => {
      const cart: Line[] = [];
      const n = 1 + Math.floor(sim.r() * 4);
      for (let i = 0; i < n; i++) {
        const id = choose(sim.r, eceran);
        const qty = 1 + Math.floor(sim.r() * 3);
        if (inStock(d, id, qty, cart)) cart.push({ itemId: id, qty });
      }
      sellAt(sim, day, hm, cart, randomPayment(sim, 0.55, 0.35), cashier(k));
    });
    hoursOfDay(sim, dailyCount(sim, day, 3, 1), 8, 16).forEach((hm) => {
      const cart: Line[] = [];
      const n = 1 + Math.floor(sim.r() * 3);
      for (let i = 0; i < n; i++) {
        const id = choose(sim.r, grosir);
        const qty = 1 + Math.floor(sim.r() * 4);
        if (inStock(d, id, qty, cart)) cart.push({ itemId: id, qty });
      }
      const debt = sim.r() < 0.3;
      const payment = debt
        ? { method: 'piutang_po' as PaymentMethod, walletId: 'wal-tunai', paid: sim.r() < 0.5 ? 0 : 200_000, customer: choose(sim.r, warung) }
        : randomPayment(sim, 0.25, 0.15);
      sellAt(sim, day, hm, cart, payment, 'Pak Udin');
    });
    collectDebts(sim, day, 7);
    depositCash(sim, day, 1_000_000);
  }
  newFeatureRecords(d, now, R, 'kantong plastik dan karet', 50000);
  return finish(d, now, 'Rina', 1_000_000, {
    extraMonthly: { lainnya: 300_000 },
    ownerWageMonthly: 6_000_000,
  });
}

// ==================== 5. Jasa skala besar: Salon dan Spa (untung) ====================

function buildJasaBesar(now: number): KmhAppState {
  const d = emptyDraft('Salon dan Spa Cantik Ayu (Contoh)');
  d.promoPlan = [
    { promo: demoPromo('promo-member', 'Gratis Member', 'persen', 100, { itemIds: ['cat-creambath'] }), every: 11 },
    { promo: demoPromo('promo-wisuda', 'Diskon Wisuda', 'persen', 15, { itemIds: ['cat-wisuda'] }), every: 3 },
  ];
  const S = 'unit-salon';
  const K = 'unit-spa';
  const W = 'unit-rias';
  d.units = [
    { id: S, code: 'SALON', name: 'Salon Rambut', type: 'jasa', description: 'Potong, cat, creambath, dan perawatan rambut', defaultSharePercent: 40 },
    { id: K, code: 'SPA', name: 'Perawatan Wajah dan Spa', type: 'jasa', description: 'Facial, lulur, dan spa badan', defaultSharePercent: 40 },
    { id: W, code: 'RIAS', name: 'Rias Pengantin dan Acara', type: 'jasa', description: 'Rias pengantin, wisuda, dan acara', defaultSharePercent: 30 },
  ];
  d.operators = [
    { id: 'op-maya', name: 'Maya', role: 'terapis', unitId: S },
    { id: 'op-lisa', name: 'Lisa', role: 'terapis', unitId: S },
    { id: 'op-ayu', name: 'Ayu', role: 'terapis', unitId: S },
    { id: 'op-dewi', name: 'Dewi', role: 'terapis', unitId: K },
    { id: 'op-nia', name: 'Nia', role: 'terapis', unitId: K },
    { id: 'op-ratna', name: 'Bu Ratna', role: 'terapis', unitId: W },
  ];
  d.suppliers = [
    { id: 'sup-salon', name: 'Toko Perlengkapan Salon', phone: '', materialsNote: 'Sampo, kondisioner, cat rambut, krim' },
    { id: 'sup-spa', name: 'Distributor Produk Spa', phone: '', materialsNote: 'Masker, lulur, minyak aromaterapi' },
  ];
  d.wallets[0].openingBalance = 1_500_000;
  d.wallets[1].openingBalance = 500_000;
  d.wallets[2].openingBalance = 18_000_000;

  const hp = (id: string, code: string, name: string, unit: string, pu: string, ru: string, conv: number, price: number, stock: number, min: number, sup?: string) =>
    mat(id, code, name, unit, pu, ru, conv, price, stock, min, { category: 'habis_pakai_jasa', supplierId: sup });
  d.materials = [
    hp('mat-sampo', 'BHN-01', 'Sampo Salon', S, 'jeriken (5 liter)', 'ml', 5000, 275_000, 12000, 2000, 'sup-salon'),
    hp('mat-kondisioner', 'BHN-02', 'Kondisioner', S, 'jeriken (5 liter)', 'ml', 5000, 300_000, 9000, 1500, 'sup-salon'),
    hp('mat-krim', 'BHN-03', 'Krim Creambath', S, 'pot (1 kg)', 'gram', 1000, 120_000, 6000, 1000, 'sup-salon'),
    hp('mat-cat', 'BHN-04', 'Cat Rambut', S, 'kotak (10 tube 60 g)', 'gram', 600, 450_000, 4200, 600, 'sup-salon'),
    hp('mat-smoothing', 'BHN-05', 'Krim Smoothing', S, 'botol (1 liter)', 'ml', 1000, 650_000, 3000, 500, 'sup-salon'),
    hp('mat-masker', 'BHN-06', 'Masker Wajah', K, 'pot (500 gram)', 'gram', 500, 180_000, 3000, 500, 'sup-spa'),
    hp('mat-lulur', 'BHN-07', 'Lulur Tradisional', K, 'pot (1 kg)', 'gram', 1000, 95_000, 6000, 1000, 'sup-spa'),
    hp('mat-aroma', 'BHN-08', 'Minyak Aromaterapi', K, 'botol (1 liter)', 'ml', 1000, 210_000, 4000, 800, 'sup-spa'),
    hp('mat-handuk', 'BHN-09', 'Handuk Sekali Pakai', K, 'pak (100 lembar)', 'lembar', 100, 110_000, 600, 100),
    hp('mat-kosmetik', 'BHN-10', 'Kosmetik Rias (per wajah)', W, 'paket (20 wajah)', 'wajah', 20, 1_600_000, 60, 10),
  ];
  d.recipes = [
    recipe('rcp-potongW', S, 'Potong Rambut Wanita', d.materials, [['mat-sampo', 20], ['mat-kondisioner', 10]]),
    recipe('rcp-creambath', S, 'Creambath', d.materials, [['mat-sampo', 25], ['mat-krim', 60]]),
    recipe('rcp-cat', S, 'Cat Rambut', d.materials, [['mat-cat', 120], ['mat-sampo', 25], ['mat-kondisioner', 20]]),
    recipe('rcp-smoothing', S, 'Smoothing', d.materials, [['mat-smoothing', 150], ['mat-sampo', 30]]),
    recipe('rcp-facial', K, 'Facial', d.materials, [['mat-masker', 30], ['mat-handuk', 1]]),
    recipe('rcp-lulur', K, 'Lulur Badan', d.materials, [['mat-lulur', 150], ['mat-handuk', 2]]),
    recipe('rcp-spa', K, 'Spa Badan 90 Menit', d.materials, [['mat-aroma', 40], ['mat-lulur', 100], ['mat-handuk', 2]]),
    recipe('rcp-rias', W, 'Rias Wajah', d.materials, [['mat-kosmetik', 1]]),
  ];
  const js = (id: string, sku: string, name: string, spoken: string, unit: string, price: number, label: string, share: number, recipeId: string | undefined, durationMinutes: number) =>
    item(id, sku, name, spoken, unit, 'jasa_layanan', price, label, { recipeId, operatorSharePercent: share, durationMinutes });
  d.catalog = [
    js('cat-potongW', 'SL-01', 'Potong Rambut Wanita', 'Potong wanita', S, 50_000, 'orang', 40, 'rcp-potongW', 45),
    js('cat-potongP', 'SL-02', 'Potong Rambut Pria', 'Potong pria', S, 35_000, 'orang', 40, undefined, 30),
    js('cat-creambath', 'SL-03', 'Creambath', 'Creambath', S, 85_000, 'orang', 40, 'rcp-creambath', 60),
    js('cat-cat', 'SL-04', 'Cat Rambut', 'Cat rambut', S, 250_000, 'orang', 40, 'rcp-cat', 120),
    js('cat-smoothing', 'SL-05', 'Smoothing', 'Smoothing', S, 450_000, 'orang', 40, 'rcp-smoothing', 180),
    js('cat-facial', 'SP-01', 'Facial Wajah', 'Facial', K, 150_000, 'orang', 40, 'rcp-facial', 60),
    js('cat-lulur', 'SP-02', 'Lulur Badan', 'Lulur', K, 120_000, 'orang', 40, 'rcp-lulur', 60),
    js('cat-spa', 'SP-03', 'Spa Badan 90 Menit', 'Spa badan', K, 220_000, 'orang', 40, 'rcp-spa', 90),
    js('cat-wisuda', 'RS-01', 'Rias Wisuda', 'Rias wisuda', W, 350_000, 'orang', 30, 'rcp-rias', 60),
    js('cat-pengantin', 'RS-02', 'Paket Rias Pengantin', 'Rias pengantin', W, 3_500_000, 'paket', 30, 'rcp-rias', 240),
  ];
  // Fitur 1.5.1: durasi sebagai pilihan, permintaan cepat, dan biaya transport rias.
  patchCatalog(
    d,
    {
      'cat-facial': { optionGroups: [group('durasi', 'Durasi', 'satu', [['60 menit', 0, undefined, 60], ['90 menit', 60_000, undefined, 90]]), requests('Kulit sensitif', 'Tanpa pijat wajah')] },
      'cat-potongW': { optionGroups: [group('tambahan', 'Tambahan', 'beberapa', [['Cuci dan blow', 25_000]]), requests('Rapikan poni saja', 'Jangan terlalu pendek')] },
      'cat-creambath': { optionGroups: [requests('Tekanan lembut', 'Tanpa pijat bahu')] },
    },
    [item('cat-transportrias', 'RS-03', 'Transport Rias ke Rumah', 'Transport rias', W, 'jasa_layanan', 150_000, 'kali', { feeItem: true, operatorSharePercent: 50 })]
  );
  d.fixedAssets = [
    { id: 'ast-kursi', name: 'Kursi Salon dan Wastafel Keramas', unitId: S, purchasedAt: past(365, now), cost: 18_000_000, usefulLifeMonths: 60 },
    { id: 'ast-bed', name: 'Bed Spa dan Alat Steamer Wajah', unitId: K, purchasedAt: past(240, now), cost: 12_500_000, usefulLifeMonths: 60 },
  ];
  d.payables = [
    { id: 'pay-salon', createdAt: at(5, 10, now), creditorName: 'Toko Perlengkapan Salon', unitId: S, description: 'Cat rambut dan krim smoothing, tempo 30 hari', totalAmount: 2_200_000, paidAmount: 0, status: 'belum_lunas' },
  ];

  // Dua lokasi tetap (salon pusat dan gerai mal) dan satu acara rias wisuda di kampus
  mainLocation(d, 'Salon Pusat', now);
  const MAL = 'Gerai Mal Kota';
  d.events.push({ id: 'evt-mal', name: MAL, kind: 'lokasi', createdAt: past(90, now) });
  const WISUDA = 'Rias Wisuda Kampus Negeri';
  planEvent(d, WISUDA, 8, 1, now);
  d.businessLocation = { provinceId: 'dki-jakarta', area: 'kota' };
  (d.catalog.find((c) => c.id === 'cat-creambath') as CatalogMenuItem).staffPrice = 40_000;
  (d.catalog.find((c) => c.id === 'cat-potongW') as CatalogMenuItem).staffPrice = 25_000;

  const sim = newSim(d, now, 23);
  const byUnit: Record<string, string[]> = {
    [S]: ['cat-potongW', 'cat-potongW', 'cat-potongP', 'cat-potongP', 'cat-creambath', 'cat-cat', 'cat-smoothing'],
    [K]: ['cat-facial', 'cat-facial', 'cat-lulur', 'cat-spa'],
  };
  const ops: Record<string, string[]> = { [S]: ['op-maya', 'op-lisa', 'op-ayu'], [K]: ['op-dewi', 'op-nia'] };
  for (let day = SIM_DAYS - 1; day >= 0; day--) {
    if (day === 26) bill(sim, day, 10, 'sewa_dan_bazar', 'all', 8_000_000, 'Sewa ruko tiga lantai bulan ini');
    if (day === 19) bill(sim, day, 11, 'listrik_internet_air', 'all', 1_300_000, 'Listrik, AC, air, dan internet');
    if (day === 2) bill(sim, day, 20, 'prive_pemilik', 'all', 4_000_000, 'Ambil uang untuk kebutuhan keluarga', 'pendanaan');
    if (day === payday(sim)) bill(sim, day, 19, 'gaji_karyawan', 'all', 6_600_000, `Gaji dua resepsionis dan satu petugas kebersihan bulan ${payMonth(sim)}`);
    if (day === 25) billFor(sim, day, 10, 'sewa_dan_bazar', 3_500_000, `Sewa ${MAL} bulan ini`, { eventName: MAL });
    if (day === 10) billFor(sim, day, 9, 'transport_logistik', 250_000, 'Taksi online bawa perlengkapan rias ke kampus', { eventName: WISUDA });
    if (day === 23) billFor(sim, day, 12, 'perbaikan_alat', 450_000, 'Servis hair dryer dan steamer wajah', { oneOff: true });
    // Gerai mal: potong rambut dan creambath, buka setiap hari
    {
      const prev = d.place;
      d.place = MAL;
      hoursOfDay(sim, dailyCount(sim, day, 4, 1.5), 10, 21).forEach((hm) =>
        sellAt(sim, day, hm, [{ itemId: choose(sim.r, ['cat-potongW', 'cat-potongP', 'cat-creambath']), qty: 1, operatorId: 'op-ayu' }], randomPayment(sim, 0.2, 0.7), 'Kasir Mal')
      );
      d.place = prev;
    }
    if (day === 8) {
      eventDay(sim, day, WISUDA, 'Bu Ratna', 5, 11, () => {
        hoursOfDay(sim, 9, 5, 11).forEach((hm) =>
          sellAt(sim, day, hm, [{ itemId: 'cat-wisuda', qty: 1, operatorId: choose(sim.r, ['op-ratna', 'op-maya']) }], randomPayment(sim, 0.3, 0.7), 'Bu Ratna')
        );
      });
    }
    if (day === 7) payEvent(sim, day, WISUDA, [['Bu Ratna', 3], ['Maya', 2]]);
    if (day % 9 === 3) staffTake(sim, day, 18, { id: 'op-dewi', name: 'Dewi' }, [{ itemId: 'cat-creambath', qty: 1, unitPrice: 40_000, operatorId: 'op-lisa' }], 'Kasir Salon');
    restock(sim, day, 'Kasir Salon');
    hoursOfDay(sim, dailyCount(sim, day, 11, 1.4), 9, 20).forEach((hm) => {
      const unit = sim.r() < 0.65 ? S : K;
      const cart: Line[] = [{ itemId: choose(sim.r, byUnit[unit]), qty: 1, operatorId: choose(sim.r, ops[unit]) }];
      // Sebagian pelanggan menambah layanan kedua
      if (sim.r() < 0.25) cart.push({ itemId: choose(sim.r, byUnit[K]), qty: 1, operatorId: choose(sim.r, ops[K]) });
      sellAt(sim, day, hm, cart, randomPayment(sim, 0.4, 0.45), 'Kasir Salon');
    });
    if (day % 4 === 0) sellAt(sim, day, [7, 0], [{ itemId: 'cat-wisuda', qty: 2, operatorId: 'op-ratna' }], { method: 'qris', walletId: 'wal-qris' }, 'Kasir Salon');
    // Rias pengantin: dipesan dengan uang muka, sisanya dibayar saat acara
    if (day === 7) sellAt(sim, day, [13, 0], [{ itemId: 'cat-pengantin', qty: 1, operatorId: 'op-ratna' }], { method: 'piutang_po', walletId: 'wal-bank', paid: 1_000_000, customer: 'Keluarga Bapak Hartono' }, 'Kasir Salon');
    if (day === 2) sellAt(sim, day, [14, 0], [{ itemId: 'cat-pengantin', qty: 1, operatorId: 'op-ratna' }], { method: 'piutang_po', walletId: 'wal-bank', paid: 1_500_000, customer: 'Mbak Kirana', preorder: true, due: { at: dueDateFromToday(5, sim.now), time: '06.00', note: 'Rias di rumah mempelai' } }, 'Kasir Salon');
    if (day === 12) sellAt(sim, day, [14, 0], [{ itemId: 'cat-pengantin', qty: 1, operatorId: 'op-ratna' }], { method: 'piutang_po', walletId: 'wal-bank', paid: 1_000_000, customer: 'Mbak Laras', preorder: true, due: { at: dueDateFromToday(95, sim.now), time: '05.00', note: 'Rias akad di gedung, termasuk ibu mempelai' } }, 'Kasir Salon');
    if (day % 7 === 1) payShares(sim, day);
    depositCash(sim, day, 500_000);
  }
  newFeatureRecords(d, now, S, 'handuk kecil dan masker', 120000);
  return finish(d, now, 'Kasir Salon', 300_000, {
    extraMonthly: { lainnya: 400_000 },
    ownerWageMonthly: 5_000_000,
  });
}

// ==================== 6. Produk dan jasa skala besar: Bengkel (rugi) ====================

function buildCampuranBesar(now: number): KmhAppState {
  const d = emptyDraft('Bengkel dan Suku Cadang Maju Motor (Contoh)');
  d.promoPlan = [{ promo: demoPromo('promo-servis', 'Diskon Servis Rutin', 'rupiah_per_barang', 10_000, { itemIds: ['cat-ringan'] }), every: 4 }];
  const V = 'unit-servis';
  const P = 'unit-sparepart';
  d.units = [
    { id: V, code: 'SERVIS', name: 'Servis Motor', type: 'jasa', description: 'Servis, ganti oli, tambal ban, dan perbaikan mesin', defaultSharePercent: 30 },
    { id: P, code: 'PART', name: 'Toko Suku Cadang', type: 'produk', description: 'Suku cadang dan oli kemasan', defaultSharePercent: 0 },
  ];
  d.operators = [
    { id: 'op-andi', name: 'Andi', role: 'anggota', unitId: V },
    { id: 'op-budi', name: 'Budi', role: 'anggota', unitId: V },
    { id: 'op-joko', name: 'Joko', role: 'anggota', unitId: V },
    { id: 'op-rahmat', name: 'Rahmat', role: 'anggota', unitId: V },
    { id: 'op-sari', name: 'Sari', role: 'kasir', unitId: P },
  ];
  d.suppliers = [
    { id: 'sup-part', name: 'Distributor Suku Cadang Motor', phone: '', materialsNote: 'Kampas rem, busi, ban, aki, rantai' },
    { id: 'sup-oli', name: 'Agen Oli', phone: '', materialsNote: 'Oli curah dan oli kemasan' },
  ];
  d.wallets[0].openingBalance = 2_000_000;
  d.wallets[1].openingBalance = 500_000;
  d.wallets[2].openingBalance = 30_000_000;

  d.materials = [
    mat('mat-olicurah', 'BHN-01', 'Oli Mesin Curah', V, 'drum (200 liter)', 'ml', 200000, 7_600_000, 150000, 30000, { category: 'habis_pakai_jasa', supplierId: 'sup-oli' }),
    mat('mat-cleaner', 'BHN-02', 'Cairan Pembersih Injeksi', V, 'kaleng (500 ml)', 'ml', 500, 45_000, 6000, 1000, { category: 'habis_pakai_jasa' }),
    mat('mat-gemuk', 'BHN-03', 'Gemuk', V, 'kaleng (1 kg)', 'gram', 1000, 55_000, 4000, 800, { category: 'habis_pakai_jasa' }),
    mat('mat-majun', 'BHN-04', 'Kain Majun', V, 'karung (5 kg)', 'gram', 5000, 50_000, 15000, 3000, { category: 'habis_pakai_jasa' }),
    mat('mat-tambal', 'BHN-05', 'Karet Tambal Ban', V, 'kotak (50 pcs)', 'pcs', 50, 60_000, 250, 50, { category: 'habis_pakai_jasa' }),
  ];
  d.recipes = [
    recipe('rcp-ringan', V, 'Servis Ringan', d.materials, [['mat-cleaner', 40], ['mat-gemuk', 10], ['mat-majun', 50]]),
    recipe('rcp-besar', V, 'Servis Besar', d.materials, [['mat-cleaner', 80], ['mat-gemuk', 30], ['mat-majun', 150]]),
    recipe('rcp-oli', V, 'Ganti Oli Curah', d.materials, [['mat-olicurah', 800], ['mat-majun', 20]]),
    recipe('rcp-injeksi', V, 'Servis Injeksi', d.materials, [['mat-cleaner', 120], ['mat-majun', 30]]),
    recipe('rcp-tambal', V, 'Tambal Ban', d.materials, [['mat-tambal', 1]]),
  ];
  const js = (id: string, sku: string, name: string, spoken: string, price: number, durationMinutes: number, recipeId?: string) =>
    item(id, sku, name, spoken, V, 'jasa_layanan', price, 'motor', { recipeId, operatorSharePercent: 30, durationMinutes });
  const bj = (id: string, sku: string, name: string, spoken: string, price: number, hpp: number, stock: number, label: string) =>
    item(id, sku, name, spoken, P, 'barang_jadi', price, label, { hppMode: 'manual', manualHpp: hpp, finishedStock: stock, minFinishedStock: Math.round(stock / 8) });
  d.catalog = [
    js('cat-ringan', 'SV-01', 'Servis Ringan', 'Servis ringan', 65_000, 45, 'rcp-ringan'),
    js('cat-besar', 'SV-02', 'Servis Besar', 'Servis besar', 150_000, 120, 'rcp-besar'),
    js('cat-oli', 'SV-03', 'Ganti Oli (Oli Curah 0,8 liter)', 'Ganti oli', 55_000, 15, 'rcp-oli'),
    js('cat-injeksi', 'SV-04', 'Servis Injeksi', 'Servis injeksi', 85_000, 60, 'rcp-injeksi'),
    js('cat-tambal', 'SV-05', 'Tambal Ban', 'Tambal ban', 15_000, 20, 'rcp-tambal'),
    js('cat-turunmesin', 'SV-06', 'Turun Mesin', 'Turun mesin', 750_000, 480),
    bj('cat-kampas', 'SC-01', 'Kampas Rem Depan', 'Kampas rem', 45_000, 32_000, 60, 'set'),
    bj('cat-busi', 'SC-02', 'Busi', 'Busi', 25_000, 17_000, 80, 'pcs'),
    bj('cat-banluar', 'SC-03', 'Ban Luar Ring 14', 'Ban luar', 250_000, 205_000, 30, 'pcs'),
    bj('cat-bandalam', 'SC-04', 'Ban Dalam Ring 14', 'Ban dalam', 45_000, 33_000, 50, 'pcs'),
    bj('cat-aki', 'SC-05', 'Aki Kering', 'Aki', 280_000, 235_000, 20, 'pcs'),
    bj('cat-olibotol', 'SC-06', 'Oli Mesin Kemasan 1 liter', 'Oli botol', 60_000, 48_000, 80, 'botol'),
    bj('cat-rantai', 'SC-07', 'Rantai dan Gir Set', 'Rantai set', 180_000, 140_000, 25, 'set'),
    bj('cat-lampu', 'SC-08', 'Lampu Depan LED', 'Lampu depan', 35_000, 24_000, 40, 'pcs'),
  ];
  // Fitur 1.5.1: pilihan oli, permintaan cepat, harga grosir busi, oli per dus, dan jasa panggilan.
  patchCatalog(
    d,
    {
      'cat-oli': { optionGroups: [group('jenis', 'Jenis Oli', 'satu', [['Oli curah', 0], ['Oli sintetis', 40_000]])] },
      'cat-ringan': { optionGroups: [requests('Cek rem juga', 'Cuci motor', 'Ditunggu')] },
      'cat-busi': { tierPrices: [{ minQty: 4, price: 22_500 }] },
      'cat-olibotol': { sellPacks: [{ name: 'dus', contains: 12, price: 680_000 }] },
    },
    [item('cat-panggilanmogok', 'SV-07', 'Jasa Panggilan Motor Mogok', 'Panggilan mogok', V, 'jasa_layanan', 50_000, 'kali', { feeItem: true, operatorSharePercent: 50 })]
  );
  d.fixedAssets = [
    { id: 'ast-lift', name: 'Lift Motor Hidrolik (3 unit)', unitId: V, purchasedAt: past(120, now), cost: 21_000_000, usefulLifeMonths: 96 },
    { id: 'ast-kompresor', name: 'Kompresor dan Peralatan Bengkel', unitId: V, purchasedAt: past(120, now), cost: 14_000_000, usefulLifeMonths: 60 },
    { id: 'ast-etalase', name: 'Etalase dan Rak Suku Cadang', unitId: P, purchasedAt: past(120, now), cost: 6_500_000, usefulLifeMonths: 60 },
  ];
  d.payables = [
    { id: 'pay-part', createdAt: at(6, 9, now), creditorName: 'Distributor Suku Cadang Motor', unitId: P, description: 'Ban, aki, dan kampas rem, tempo 30 hari', totalAmount: 7_800_000, paidAmount: 3_000_000, status: 'belum_lunas' },
  ];

  // Bengkel tetap, ikut pameran otomotif dua hari yang ternyata rugi
  mainLocation(d, 'Bengkel Jalan Raya', now);
  const OTO = 'Pameran Otomotif Lapangan Kota';
  planEvent(d, OTO, 15, 2, now);
  d.businessLocation = { provinceId: 'jawa-timur', area: 'kota' };
  (d.catalog.find((c) => c.id === 'cat-olibotol') as CatalogMenuItem).staffPrice = 50_000;

  const sim = newSim(d, now, 37);
  const services: [string, number][] = [['cat-ringan', 25], ['cat-oli', 38], ['cat-tambal', 12], ['cat-injeksi', 15], ['cat-besar', 10]];
  const parts = d.catalog.filter((c) => c.unitId === P).map((c) => c.id);
  const mekanik = ['op-andi', 'op-budi', 'op-joko', 'op-rahmat'];
  for (let day = SIM_DAYS - 1; day >= 0; day--) {
    if (day === 27) bill(sim, day, 10, 'sewa_dan_bazar', 'all', 7_500_000, 'Sewa tempat bengkel di jalan raya bulan ini');
    if (day === 18) bill(sim, day, 11, 'listrik_internet_air', 'all', 1_100_000, 'Listrik kompresor, lampu, dan internet');
    if (day === 12) {
      // Biaya sekali bayar: masuk laba rugi, tidak dihitung sebagai biaya bulanan
      bill(sim, day, 10, 'lainnya', 'all', 1_200_000, 'Pasang spanduk dan iklan media sosial lokasi baru');
      const ad = d.cashLedger.find((l) => l.description.startsWith('Pasang spanduk'));
      if (ad) ad.oneOff = true;
    }
    if (day === 5) bill(sim, day, 9, 'pembayaran_utang_supplier', P, 3_000_000, 'Cicilan utang suku cadang');
    if (day === 18) billFor(sim, day, 10, 'sewa_dan_bazar', 1_000_000, `Sewa booth ${OTO} dua hari`, { eventName: OTO });
    if (day === 15) billFor(sim, day, 8, 'transport_logistik', 300_000, 'Angkut kompresor dan rak contoh ke lapangan', { eventName: OTO });
    if (day === 20) billFor(sim, day, 14, 'perbaikan_alat', 900_000, 'Perbaikan kompresor bocor', { oneOff: true });
    if (day === 15 || day === 14) {
      eventDay(sim, day, OTO, 'Sari', 9, 17, () => {
        hoursOfDay(sim, 5, 9, 17).forEach((hm) => {
          const cart: Line[] = [{ itemId: 'cat-oli', qty: 1, operatorId: choose(sim.r, mekanik) }];
          if (sim.r() < 0.4 && inStock(d, 'cat-olibotol', 1, cart)) cart.push({ itemId: 'cat-olibotol', qty: 1 });
          sellAt(sim, day, hm, cart, randomPayment(sim, 0.5, 0.5), 'Sari');
        });
      });
    }
    if (day % 8 === 2) staffTake(sim, day, 16, { id: 'op-budi', name: 'Budi' }, [{ itemId: 'cat-olibotol', qty: 1, unitPrice: 50_000 }], 'Sari');
    if (day === payday(sim)) {
      bill(sim, day, 17, 'gaji_karyawan', P, 2_800_000, `Gaji Sari, kasir toko suku cadang, bulan ${payMonth(sim)}`);
      bill(sim, day, 17, 'gaji_karyawan', 'all', 2_500_000, `Gaji admin dan tukang parkir bulan ${payMonth(sim)}`);
    }
    restock(sim, day, 'Sari');
    hoursOfDay(sim, dailyCount(sim, day, 11, 1.3), 8, 17).forEach((hm) => {
      const cart: Line[] = [];
      if (sim.r() < 0.75) {
        cart.push({ itemId: weighted(sim.r, services), qty: 1, operatorId: choose(sim.r, mekanik) });
        if (sim.r() < 0.35) {
          const part = choose(sim.r, parts);
          if (inStock(d, part, 1, cart)) cart.push({ itemId: part, qty: 1 });
        }
      } else {
        const part = choose(sim.r, parts);
        const qty = 1 + Math.floor(sim.r() * 2);
        if (inStock(d, part, qty, cart)) cart.push({ itemId: part, qty });
      }
      sellAt(sim, day, hm, cart, randomPayment(sim, 0.5, 0.4), 'Sari');
    });
    // Turun mesin: dikerjakan beberapa hari, pelanggan membayar uang muka
    if (day === 4) sellAt(sim, day, [10, 0], [{ itemId: 'cat-turunmesin', qty: 1, operatorId: 'op-rahmat' }, { itemId: 'cat-rantai', qty: 1 }], { method: 'piutang_po', walletId: 'wal-tunai', paid: 400_000, customer: 'Mas Fajar', preorder: true, due: { at: dueDateFromToday(0, sim.now), time: '16.00' } }, 'Sari');
    if (day === 9) sellAt(sim, day, [9, 30], [{ itemId: 'cat-besar', qty: 1, operatorId: 'op-joko' }, { itemId: 'cat-aki', qty: 1 }], { method: 'piutang_po', walletId: 'wal-tunai', paid: 100_000, customer: 'Pak RT Slamet' }, 'Sari');
    if (day % 7 === 1) payShares(sim, day);
    depositCash(sim, day, 500_000);
  }
  newFeatureRecords(d, now, V, 'majun dan sabun cuci tangan', 75000);
  return finish(d, now, 'Sari', 400_000, {
    extraMonthly: { lainnya: 250_000 },
    ownerWageMonthly: 5_000_000,
  });
}

export function createDemoState(scenario: DemoScenario, now = Date.now()): KmhAppState {
  const state = buildScenario(scenario, now);
  // Stok awal contoh dicatat sebagai mutasi penyesuaian di awal periode, supaya jumlah stok
  // bisa dihitung ulang dari mutasi seperti data sungguhan.
  const times = [...state.stockMutations.map((m) => m.createdAt), ...state.sales.map((x) => x.createdAt)].sort();
  const start = times.length ? new Date(new Date(times[0]).getTime() - 60_000).toISOString() : new Date(now).toISOString();
  let n = 0;
  return reconcileStockFull(state, {
    nowIso: start,
    by: actorName(state),
    note: 'Stok awal contoh',
    makeId: (prefix) => `${prefix}-awal-${++n}`,
  });
}

function buildScenario(scenario: DemoScenario, now: number): KmhAppState {
  switch (scenario) {
    case 'produk_besar':
      return buildProdukBesar(now);
    case 'jasa':
      return buildJasa(now);
    case 'jasa_besar':
      return buildJasaBesar(now);
    case 'campuran':
      return buildCampuran(now);
    case 'campuran_besar':
      return buildCampuranBesar(now);
    default:
      return buildProduk(now);
  }
}
