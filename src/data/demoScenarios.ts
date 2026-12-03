import {
  BusinessUnit,
  CashLedgerEntry,
  CatalogMenuItem,
  FixedAsset,
  KmhAppState,
  MemberOperator,
  OverheadSettings,
  PaymentMethod,
  PayableRecord,
  RawMaterial,
  RecipeSop,
  SaleLineRecord,
  SaleTransaction,
  StockMutation,
  Supplier,
  WalletAccount,
} from '../types/models';
import { explodeMaterialUsage } from '../utils/bom';
import { resolveMenuItemHppAndRecommendation } from '../utils/formatters';

/**
 * Data simulasi untuk mencoba aplikasi: tiga jenis usaha, masing-masing skala kecil dan besar.
 * - produk / produk_besar      : kedai kopi; toko sembako eceran dan grosir
 * - jasa / jasa_besar          : laundry kiloan; salon dan spa dengan enam terapis
 * - campuran / campuran_besar  : pijat dan toko herbal; bengkel motor dan suku cadang
 *
 * Penjualan beberapa hari terakhir dibuat dengan aturan yang sama seperti kasir:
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
    description: 'Kedai kopi satu orang: menu racikan dengan resep, bahan olahan seperti espresso, dan camilan bersetok.',
  },
  {
    id: 'produk_besar',
    group: 'Usaha Produk',
    label: 'Produk Skala Besar',
    description: 'Toko sembako dengan unit eceran dan grosir, tiga kasir, ratusan nota, warung langganan yang berutang, dan tagihan pemasok.',
  },
  {
    id: 'jasa',
    group: 'Usaha Jasa',
    label: 'Jasa Skala Kecil',
    description: 'Laundry kiloan: jasa yang memakai bahan habis pakai, dan pelanggan membayar saat mengambil cucian.',
  },
  {
    id: 'jasa_besar',
    group: 'Usaha Jasa',
    label: 'Jasa Skala Besar',
    description: 'Salon dan spa dengan tiga unit dan enam terapis: bagi hasil per terapis, bahan perawatan, dan uang muka rias pengantin.',
  },
  {
    id: 'campuran',
    group: 'Produk dan Jasa',
    label: 'Produk dan Jasa Skala Kecil',
    description: 'Jasa pijat dan toko herbal: dua unit usaha, bagi hasil untuk terapis, dan produk yang dijual di tempat.',
  },
  {
    id: 'campuran_besar',
    group: 'Produk dan Jasa',
    label: 'Produk dan Jasa Skala Besar',
    description: 'Bengkel motor dan toko suku cadang: empat mekanik dengan bagi hasil, servis yang memakai oli, dan penjualan suku cadang.',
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
}

/**
 * Waktu transaksi simulasi. Selalu jatuh di bulan berjalan (laporan bawaannya "Bulan Ini"),
 * dan tidak melewati jam sekarang.
 */
function at(daysAgo: number, hour: number, now: number): string {
  const today = new Date(now);
  const days = Math.min(daysAgo, today.getDate() - 1);
  const d = new Date(now - days * DAY);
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

/** Membuat satu nota lengkap dengan potongan stok, kas per unit, dan bagi hasil. */
function sell(
  d: Draft,
  seq: { n: number },
  createdAt: string,
  lines: { itemId: string; qty: number; operatorId?: string }[],
  payment: { method: PaymentMethod; walletId: string; paid?: number; discount?: number; customer?: string; preorder?: boolean },
  cashierName: string
): void {
  const saleId = `sal-demo-${seq.n}`;
  const date = createdAt.slice(0, 10).replace(/-/g, '');
  // Nomor sementara; diurutkan ulang per tanggal lokal di finish()
  const invoiceNumber = `INV-${date}-${String(seq.n).padStart(3, '0')}`;
  seq.n += 1;

  const gross = lines.reduce((acc, l) => acc + (d.catalog.find((c) => c.id === l.itemId)?.sellingPrice || 0) * l.qty, 0);
  const discount = Math.min(gross, payment.discount || 0);
  const saleLines: SaleLineRecord[] = lines.map((l) => {
    const cat = d.catalog.find((c) => c.id === l.itemId) as CatalogMenuItem;
    const hpp = resolveMenuItemHppAndRecommendation(cat, d.recipes, d.materials);
    const op = d.operators.find((o) => o.id === l.operatorId);
    const subtotal = cat.sellingPrice * l.qty;
    const lineDiscount = gross > 0 ? (discount * subtotal) / gross : 0;
    return {
      catalogItemId: cat.id,
      sku: cat.sku,
      name: cat.name,
      shortSpokenName: cat.shortSpokenName,
      unitId: cat.unitId,
      kind: cat.kind,
      unitLabel: cat.unitLabel,
      unitPrice: cat.sellingPrice,
      effectiveUnitHpp: hpp.effectiveHpp,
      hppKnown: hpp.hppKnown,
      quantity: l.qty,
      operatorId: op?.id,
      operatorName: op?.name,
      operatorSharePercent: cat.operatorSharePercent,
      subtotal,
      totalHpp: hpp.hppKnown ? hpp.effectiveHpp * l.qty : 0,
      operatorShareAmount: Math.round(((subtotal - lineDiscount) * cat.operatorSharePercent) / 100),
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
    eventName: 'Toko',
    cashierName,
    lines: saleLines,
    subtotal: gross,
    discountAmount: discount,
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
    fulfillment: payment.preorder ? 'pesanan' : undefined,
    installments: isPo && cashIn > 0 ? [{ id: `inst-${saleId}`, paidAt: createdAt, amount: cashIn, walletId: payment.walletId, note: 'Uang muka' }] : [],
    syncedToSheets: false,
  });

  // Stok: barang jadi & bahan resep. Pesanan baru memotong stok saat diserahkan.
  const usage = new Map<string, number>();
  if (!payment.preorder)
  saleLines.forEach((sl) => {
    const cat = d.catalog.find((c) => c.id === sl.catalogItemId) as CatalogMenuItem;
    if (cat.kind === 'barang_jadi') cat.finishedStock = Math.max(0, cat.finishedStock - sl.quantity);
    const rcp = cat.autoDeductBom ? d.recipes.find((r) => r.id === cat.recipeId) : undefined;
    rcp?.ingredients.forEach((ing) => explodeMaterialUsage(ing.rawMaterialId, ing.amount * sl.quantity, d.materials, usage));
  });
  usage.forEach((qty, materialId) => {
    const m = d.materials.find((x) => x.id === materialId) as RawMaterial;
    const fromBooth = Math.min(m.stockBooth, qty);
    m.stockBooth = Math.round((m.stockBooth - fromBooth) * 100) / 100;
    m.stockBasecamp = Math.max(0, Math.round((m.stockBasecamp - (qty - fromBooth)) * 100) / 100);
    d.stockMutations.unshift({
      id: `mut-${saleId}-${materialId}`,
      createdAt,
      rawMaterialId: m.id,
      rawMaterialName: m.name,
      mutationType: 'pakai_kasir_resep',
      quantityRecipeUnit: -Math.round(qty * 100) / 100,
      recipeUnit: m.recipeUnit,
      totalCostImpact: Math.round(qty * m.costPerRecipeUnit),
      location: 'booth',
      note: `Pemakaian resep otomatis Nota ${invoiceNumber}`,
      recordedBy: cashierName,
      referenceId: saleId,
    });
  });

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

function finish(d: Draft, now: number, cashierName: string, openingCash: number, overhead?: OverheadSettings): KmhAppState {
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
        eventName: 'Toko',
        stockSource: 'booth',
        openingCash,
        status: 'open',
      },
    ],
    sales: d.sales,
    cashLedger: d.cashLedger,
    payables: d.payables,
    equipmentAssetValue: 0,
    fixedAssets: d.fixedAssets,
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
  };
}

// ==================== 1. Usaha Produk: Kedai Kopi ====================

function buildProduk(now: number): KmhAppState {
  const d = emptyDraft('Kedai Kopi Sejahtera (Contoh)');
  const U = 'unit-utama';
  d.units = [{ id: U, code: 'KEDAI', name: 'Kedai Kopi', type: 'produk', description: 'Minuman kopi, teh, dan camilan', defaultSharePercent: 0 }];
  d.operators = [{ id: 'op-dina', name: 'Dina', role: 'barista', unitId: U }];
  d.suppliers = [
    { id: 'sup-kopi', name: 'Roastery Kopi Lokal', phone: '', materialsNote: 'Biji kopi' },
    { id: 'sup-grosir', name: 'Toko Grosir Bahan Minuman', phone: '', materialsNote: 'Susu, creamer, gula aren, teh, cup' },
  ];
  d.wallets[0].openingBalance = 300_000;
  d.wallets[1].openingBalance = 150_000;
  d.wallets[2].openingBalance = 2_500_000;

  d.materials = [
    mat('mat-kopi', 'BHN-01', 'Biji Kopi', U, 'kg (1.000 gram)', 'gram', 1000, 180_000, 2400, 500, { supplierId: 'sup-kopi' }),
    mat('mat-uht', 'BHN-02', 'Susu UHT', U, 'liter (1.000 ml)', 'ml', 1000, 18_000, 9000, 2000, { supplierId: 'sup-grosir' }),
    mat('mat-creamer', 'BHN-03', 'Creamer Bubuk', U, 'kg (1.000 gram)', 'gram', 1000, 60_000, 900, 200, { supplierId: 'sup-grosir' }),
    mat('mat-aren', 'BHN-04', 'Gula Aren Cair', U, 'liter (1.000 ml)', 'ml', 1000, 40_000, 1600, 300, { supplierId: 'sup-grosir' }),
    mat('mat-es', 'BHN-05', 'Es Batu', U, 'karung (10 kg)', 'gram', 10000, 15_000, 12000, 3000),
    mat('mat-teh', 'BHN-06', 'Teh Seduh', U, 'pak (100 kantong)', 'kantong', 100, 25_000, 60, 20, { supplierId: 'sup-grosir' }),
    mat('mat-gula', 'BHN-07', 'Gula Pasir', U, 'kg (1.000 gram)', 'gram', 1000, 17_000, 1500, 300),
    mat('mat-cup', 'KMS-01', 'Cup, Tutup, dan Sedotan', U, 'slop (50 pcs)', 'pcs', 50, 45_000, 180, 50, { category: 'kemasan', supplierId: 'sup-grosir' }),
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
  ];
  d.catalog = [
    item('cat-kopsuren', 'KD-01', 'Kopsuren (Kopi Susu Gula Aren)', 'Kopsuren', U, 'racikan_resep', 18_000, 'gelas', { recipeId: 'rcp-kopsuren' }),
    item('cat-americano', 'KD-02', 'Es Americano', 'Americano', U, 'racikan_resep', 15_000, 'gelas', { recipeId: 'rcp-americano' }),
    item('cat-esteh', 'KD-03', 'Es Teh Manis', 'Es Teh', U, 'racikan_resep', 6_000, 'gelas', { recipeId: 'rcp-esteh' }),
    item('cat-keripik', 'KD-04', 'Keripik Pisang 100 g', 'Keripik Pisang', U, 'barang_jadi', 12_000, 'bungkus', { hppMode: 'manual', manualHpp: 8_000, finishedStock: 30 }),
    item('cat-bubuk', 'KD-05', 'Kopi Bubuk 200 g', 'Kopi Bubuk', U, 'barang_jadi', 55_000, 'bungkus', { hppMode: 'manual', manualHpp: 38_000, finishedStock: 12 }),
  ];
  d.fixedAssets = [
    { id: 'ast-mesin', name: 'Mesin Espresso dan Grinder', unitId: U, purchasedAt: past(120, now), cost: 6_000_000, usefulLifeMonths: 48 },
  ];
  d.payables = [
    { id: 'pay-keripik', createdAt: at(6, 9, now), creditorName: 'Bu Ani (titip keripik)', unitId: U, description: '40 bungkus keripik pisang @ Rp 8.000', totalAmount: 320_000, paidAmount: 0, status: 'belum_lunas' },
  ];

  expense(d, 'led-belanja', at(6, 9, now), 'belanja_bahan_baku', U, 'wal-bank', 540_000, 'Belanja biji kopi 1 kg, susu UHT 12 liter, creamer, gula aren');
  expense(d, 'led-sewa', at(5, 10, now), 'sewa_dan_bazar', U, 'wal-bank', 750_000, 'Sewa tempat bulan ini');
  expense(d, 'led-listrik', at(3, 11, now), 'listrik_internet_air', U, 'wal-tunai', 150_000, 'Token listrik');
  income(d, 'led-hibah', at(4, 10, now), 'hibah_bantuan', U, 'wal-bank', 2_000_000, 'Bantuan usaha mikro dari Dinas Koperasi');

  const seq = { n: 1 };
  const plan: [number, number, [string, number][], PaymentMethod][] = [
    [5, 9, [['cat-kopsuren', 2], ['cat-keripik', 1]], 'tunai'],
    [5, 15, [['cat-americano', 1], ['cat-esteh', 2]], 'qris'],
    [4, 10, [['cat-kopsuren', 3]], 'qris'],
    [4, 16, [['cat-bubuk', 1]], 'transfer'],
    [3, 9, [['cat-esteh', 4], ['cat-keripik', 2]], 'tunai'],
    [2, 11, [['cat-kopsuren', 2], ['cat-americano', 2]], 'qris'],
    [1, 14, [['cat-kopsuren', 1], ['cat-esteh', 1]], 'tunai'],
    [0, 9, [['cat-kopsuren', 2]], 'qris'],
    [0, 10, [['cat-americano', 1], ['cat-keripik', 1]], 'tunai'],
  ];
  plan.forEach(([daysAgo, hour, lines, method]) =>
    sell(
      d,
      seq,
      at(daysAgo, hour, now),
      lines.map(([itemId, qty]) => ({ itemId, qty, operatorId: 'op-dina' })),
      { method, walletId: method === 'tunai' ? 'wal-tunai' : method === 'qris' ? 'wal-qris' : 'wal-bank' },
      'Dina'
    )
  );
  return finish(d, now, 'Dina', 200_000, {
    extraMonthly: { gaji: 1_800_000, lainnya: 100_000 },
    ownerWageMonthly: 3_000_000,
  });
}

// ==================== 2. Usaha Jasa: Laundry ====================

function buildJasa(now: number): KmhAppState {
  const d = emptyDraft('Laundry Bersih Kilat (Contoh)');
  const U = 'unit-utama';
  d.units = [{ id: U, code: 'LAUNDRY', name: 'Laundry Kiloan', type: 'jasa', description: 'Cuci, setrika, dan cuci satuan', defaultSharePercent: 0 }];
  d.operators = [{ id: 'op-rudi', name: 'Rudi', role: 'kasir', unitId: U }];
  d.suppliers = [{ id: 'sup-sabun', name: 'Distributor Sabun Laundry', phone: '', materialsNote: 'Deterjen, pewangi, plastik' }];
  d.wallets[0].openingBalance = 200_000;
  d.wallets[2].openingBalance = 1_500_000;

  d.materials = [
    mat('mat-deterjen', 'BHN-01', 'Deterjen Cair', U, 'jeriken (5 liter)', 'ml', 5000, 85_000, 9000, 2000, { category: 'habis_pakai_jasa', supplierId: 'sup-sabun' }),
    mat('mat-pewangi', 'BHN-02', 'Pewangi Pakaian', U, 'jeriken (5 liter)', 'ml', 5000, 95_000, 4000, 1000, { category: 'habis_pakai_jasa', supplierId: 'sup-sabun' }),
    mat('mat-plastik', 'KMS-01', 'Plastik Kemasan Laundry', U, 'pak (100 lembar)', 'lembar', 100, 30_000, 140, 40, { category: 'kemasan', supplierId: 'sup-sabun' }),
  ];
  d.recipes = [
    recipe('rcp-ckl', U, 'Cuci Kering Lipat per kg', d.materials, [['mat-deterjen', 30], ['mat-pewangi', 15], ['mat-plastik', 0.25]]),
    recipe('rcp-cks', U, 'Cuci Kering Setrika per kg', d.materials, [['mat-deterjen', 30], ['mat-pewangi', 20], ['mat-plastik', 0.25]]),
    recipe('rcp-bedcover', U, 'Cuci Bedcover', d.materials, [['mat-deterjen', 120], ['mat-pewangi', 40], ['mat-plastik', 1]]),
  ];
  d.catalog = [
    item('cat-ckl', 'LD-01', 'Cuci Kering Lipat', 'Cuci Lipat', U, 'jasa_layanan', 6_000, 'kg', { recipeId: 'rcp-ckl' }),
    item('cat-cks', 'LD-02', 'Cuci Kering Setrika', 'Cuci Setrika', U, 'jasa_layanan', 8_000, 'kg', { recipeId: 'rcp-cks' }),
    item('cat-setrika', 'LD-03', 'Setrika Saja', 'Setrika', U, 'jasa_layanan', 5_000, 'kg'),
    item('cat-bedcover', 'LD-04', 'Cuci Bedcover', 'Bedcover', U, 'jasa_layanan', 30_000, 'buah', { recipeId: 'rcp-bedcover' }),
    item('cat-ekspres', 'LD-05', 'Tambahan Ekspres 6 Jam', 'Ekspres', U, 'jasa_layanan', 10_000, 'order'),
  ];
  d.fixedAssets = [
    { id: 'ast-mesincuci', name: 'Mesin Cuci dan Pengering', unitId: U, purchasedAt: past(200, now), cost: 9_600_000, usefulLifeMonths: 60 },
  ];
  expense(d, 'led-belanja', at(6, 9, now), 'belanja_bahan_baku', U, 'wal-bank', 310_000, 'Deterjen 5 liter, pewangi 5 liter, plastik 200 lembar');
  expense(d, 'led-sewa', at(5, 10, now), 'sewa_dan_bazar', U, 'wal-bank', 600_000, 'Sewa ruko bulan ini');
  expense(d, 'led-air', at(2, 11, now), 'listrik_internet_air', U, 'wal-tunai', 220_000, 'Listrik dan air');

  const seq = { n: 1 };
  // Laundry: sebagian bayar lunas saat antar, sebagian bayar saat ambil (piutang)
  const plan: [number, number, [string, number][], PaymentMethod, number | undefined, string | undefined][] = [
    [5, 8, [['cat-ckl', 4]], 'tunai', undefined, undefined],
    [5, 13, [['cat-cks', 3], ['cat-ekspres', 1]], 'qris', undefined, undefined],
    [4, 9, [['cat-bedcover', 2]], 'tunai', undefined, undefined],
    [3, 10, [['cat-ckl', 6]], 'piutang_po', 0, 'Pak Hendra'],
    [2, 15, [['cat-setrika', 3]], 'tunai', undefined, undefined],
    [1, 9, [['cat-cks', 5]], 'piutang_po', 10_000, 'Bu Lina'],
    [0, 8, [['cat-ckl', 3], ['cat-bedcover', 1]], 'qris', undefined, undefined],
  ];
  plan.forEach(([daysAgo, hour, lines, method, paid, customer]) =>
    sell(
      d,
      seq,
      at(daysAgo, hour, now),
      lines.map(([itemId, qty]) => ({ itemId, qty })),
      { method, walletId: method === 'qris' ? 'wal-qris' : 'wal-tunai', paid, customer },
      'Rudi'
    )
  );
  return finish(d, now, 'Rudi', 150_000, {
    extraMonthly: { gaji: 0, lainnya: 150_000 },
    ownerWageMonthly: 2_500_000,
  });
}

// ==================== 3. Produk & Jasa: Pijat + Toko Herbal ====================

function buildCampuran(now: number): KmhAppState {
  const d = emptyDraft('Rumah Sehat Pijat dan Herbal (Contoh)');
  const J = 'unit-pijat';
  const P = 'unit-herbal';
  d.units = [
    { id: J, code: 'PIJAT', name: 'Jasa Pijat', type: 'jasa', description: 'Pijat kebugaran oleh terapis', defaultSharePercent: 60 },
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
  d.wallets[2].openingBalance = 1_800_000;

  d.materials = [
    mat('mat-minyak', 'BHN-01', 'Minyak Urut Curah', J, 'liter (1.000 ml)', 'ml', 1000, 90_000, 2500, 500, { category: 'habis_pakai_jasa', supplierId: 'sup-herbal' }),
    mat('mat-handuk', 'BHN-02', 'Handuk Sekali Pakai', J, 'pak (50 lembar)', 'lembar', 50, 60_000, 90, 30, { category: 'habis_pakai_jasa' }),
    mat('mat-kunyit', 'BHN-03', 'Kunyit Segar', P, 'kg (1.000 gram)', 'gram', 1000, 20_000, 1800, 400, { supplierId: 'sup-herbal' }),
    mat('mat-asam', 'BHN-04', 'Asam Jawa', P, 'kg (1.000 gram)', 'gram', 1000, 30_000, 900, 200, { supplierId: 'sup-herbal' }),
    mat('mat-gulamerah', 'BHN-05', 'Gula Merah', P, 'kg (1.000 gram)', 'gram', 1000, 22_000, 1500, 300, { supplierId: 'sup-herbal' }),
    mat('mat-botol', 'KMS-01', 'Botol Plastik 250 ml', P, 'pak (25 pcs)', 'pcs', 25, 37_500, 70, 25, { category: 'kemasan' }),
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
    item('cat-pijat30', 'PJ-01', 'Pijat Kebugaran 30 Menit', 'Pijat 30', J, 'jasa_layanan', 50_000, 'sesi', { durationMinutes: 30, recipeId: 'rcp-pijat30', operatorSharePercent: 60 }),
    item('cat-pijat60', 'PJ-02', 'Pijat Kebugaran 60 Menit', 'Pijat 60', J, 'jasa_layanan', 90_000, 'sesi', { durationMinutes: 60, recipeId: 'rcp-pijat60', operatorSharePercent: 60 }),
    item('cat-refleksi', 'PJ-03', 'Refleksi Kaki 30 Menit', 'Refleksi', J, 'jasa_layanan', 45_000, 'sesi', { durationMinutes: 30, operatorSharePercent: 60 }),
    item('cat-jamu', 'HB-01', 'Jamu Kunyit Asam 250 ml', 'Jamu', P, 'racikan_resep', 10_000, 'botol', { recipeId: 'rcp-jamu' }),
    item('cat-minyakbotol', 'HB-02', 'Minyak Urut Botol 60 ml', 'Minyak Urut', P, 'barang_jadi', 25_000, 'botol', { hppMode: 'manual', manualHpp: 13_000, finishedStock: 20 }),
    item('cat-koyo', 'HB-03', 'Koyo Herbal isi 10', 'Koyo', P, 'barang_jadi', 15_000, 'pak', { hppMode: 'manual', manualHpp: 9_000, finishedStock: 25 }),
  ];
  d.fixedAssets = [
    { id: 'ast-kasur', name: 'Kasur Pijat dan Kursi Refleksi', unitId: J, purchasedAt: past(150, now), cost: 4_800_000, usefulLifeMonths: 48 },
  ];
  d.payables = [
    { id: 'pay-koyo', createdAt: at(5, 9, now), creditorName: 'Pemasok Herbal', unitId: P, description: '30 pak koyo herbal, bayar akhir bulan', totalAmount: 270_000, paidAmount: 0, status: 'belum_lunas' },
  ];
  expense(d, 'led-belanja', at(6, 9, now), 'belanja_bahan_baku', 'all', 'wal-bank', 380_000, 'Minyak urut 3 liter, kunyit, asam jawa, gula merah, botol');
  expense(d, 'led-sewa', at(5, 10, now), 'sewa_dan_bazar', 'all', 'wal-bank', 800_000, 'Sewa tempat bulan ini');
  expense(d, 'led-listrik', at(3, 11, now), 'listrik_internet_air', 'all', 'wal-bank', 220_000, 'Listrik dan air');
  expense(d, 'led-bagihasil', at(1, 18, now), 'bagi_hasil_anggota', J, 'wal-tunai', 150_000, 'Pencairan bagi hasil terapis minggu lalu');

  const seq = { n: 1 };
  const plan: [number, number, { itemId: string; qty: number; operatorId?: string }[], PaymentMethod][] = [
    [5, 10, [{ itemId: 'cat-pijat60', qty: 1, operatorId: 'op-arif' }, { itemId: 'cat-jamu', qty: 1 }], 'tunai'],
    [5, 14, [{ itemId: 'cat-pijat30', qty: 2, operatorId: 'op-sinta' }], 'qris'],
    [4, 11, [{ itemId: 'cat-minyakbotol', qty: 2 }, { itemId: 'cat-koyo', qty: 1 }], 'tunai'],
    [3, 16, [{ itemId: 'cat-refleksi', qty: 1, operatorId: 'op-sinta' }, { itemId: 'cat-jamu', qty: 2 }], 'qris'],
    [2, 10, [{ itemId: 'cat-pijat60', qty: 1, operatorId: 'op-arif' }, { itemId: 'cat-minyakbotol', qty: 1 }], 'transfer'],
    [1, 15, [{ itemId: 'cat-pijat30', qty: 1, operatorId: 'op-arif' }, { itemId: 'cat-koyo', qty: 2 }], 'tunai'],
    [0, 10, [{ itemId: 'cat-pijat60', qty: 1, operatorId: 'op-sinta' }, { itemId: 'cat-jamu', qty: 1 }], 'qris'],
  ];
  plan.forEach(([daysAgo, hour, lines, method]) =>
    sell(
      d,
      seq,
      at(daysAgo, hour, now),
      lines,
      { method, walletId: method === 'tunai' ? 'wal-tunai' : method === 'qris' ? 'wal-qris' : 'wal-bank' },
      'Bu Wati'
    )
  );
  return finish(d, now, 'Bu Wati', 200_000, {
    extraMonthly: { gaji: 1_500_000, lainnya: 100_000 },
    ownerWageMonthly: 2_500_000,
  });
}

// ==================== Pembantu skala besar ====================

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

type Line = { itemId: string; qty: number; operatorId?: string };

/** Ambil barang jadi hanya bila stoknya cukup (seperti penjaga stok di kasir). */
function inStock(d: Draft, itemId: string, qty: number, cart: Line[]): boolean {
  const c = d.catalog.find((x) => x.id === itemId) as CatalogMenuItem;
  if (c.kind !== 'barang_jadi') return true;
  const already = cart.filter((l) => l.itemId === itemId).reduce((a, l) => a + l.qty, 0);
  return c.finishedStock >= already + qty;
}

function walletFor(method: PaymentMethod): string {
  return method === 'tunai' ? 'wal-tunai' : method === 'qris' ? 'wal-qris' : method === 'transfer' ? 'wal-bank' : 'wal-tunai';
}

function choose<T>(r: () => number, arr: T[]): T {
  return arr[Math.floor(r() * arr.length)];
}

// ==================== 4. Produk skala besar: Toko Sembako ====================

function buildProdukBesar(now: number): KmhAppState {
  const d = emptyDraft('Toko Sembako Makmur Jaya (Contoh)');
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
  d.wallets[2].openingBalance = 40_000_000;

  const bj = (id: string, sku: string, name: string, spoken: string, unit: string, price: number, hpp: number, stock: number, label: string) =>
    item(id, sku, name, spoken, unit, 'barang_jadi', price, label, { hppMode: 'manual', manualHpp: hpp, finishedStock: stock, minFinishedStock: Math.round(stock / 10) });
  d.catalog = [
    bj('cat-beras5', 'EC-01', 'Beras Premium 5 kg', 'Beras 5 kilo', R, 76_000, 69_000, 220, 'karung'),
    bj('cat-minyak1', 'EC-02', 'Minyak Goreng 1 liter', 'Minyak 1 liter', R, 18_500, 16_000, 450, 'pouch'),
    bj('cat-gula1', 'EC-03', 'Gula Pasir 1 kg', 'Gula 1 kilo', R, 17_500, 15_000, 320, 'bungkus'),
    bj('cat-telur', 'EC-04', 'Telur Ayam 1 kg', 'Telur', R, 29_000, 26_000, 160, 'kg'),
    bj('cat-mi', 'EC-05', 'Mi Instan Goreng', 'Mi goreng', R, 3_500, 2_900, 1600, 'bungkus'),
    bj('cat-kopi', 'EC-06', 'Kopi Sachet isi 10', 'Kopi sachet', R, 15_000, 12_500, 300, 'renceng'),
    bj('cat-sabun', 'EC-07', 'Sabun Mandi Batang', 'Sabun', R, 4_500, 3_600, 420, 'batang'),
    bj('cat-air', 'EC-08', 'Air Mineral 600 ml', 'Air mineral', R, 4_000, 2_800, 900, 'botol'),
    bj('cat-tehkotak', 'EC-09', 'Teh Kotak 300 ml', 'Teh kotak', R, 5_000, 3_800, 520, 'kotak'),
    bj('cat-gas', 'EC-10', 'Gas Elpiji 3 kg', 'Gas melon', R, 23_000, 19_500, 130, 'tabung'),
    bj('cat-berasK', 'GR-01', 'Beras Medium Karung 25 kg', 'Beras karung', G, 330_000, 305_000, 70, 'karung'),
    bj('cat-minyakD', 'GR-02', 'Minyak Goreng Dus 12 liter', 'Minyak dus', G, 205_000, 187_000, 90, 'dus'),
    bj('cat-gulaK', 'GR-03', 'Gula Pasir Karung 50 kg', 'Gula karung', G, 710_000, 665_000, 25, 'karung'),
    bj('cat-miD', 'GR-04', 'Mi Instan Dus isi 40', 'Mi dus', G, 116_000, 108_000, 120, 'dus'),
    bj('cat-airD', 'GR-05', 'Air Mineral Dus isi 24', 'Air dus', G, 48_000, 40_000, 140, 'dus'),
  ];
  d.fixedAssets = [
    { id: 'ast-pikap', name: 'Mobil Pikap Antar Barang', unitId: G, purchasedAt: past(400, now), cost: 135_000_000, usefulLifeMonths: 96 },
    { id: 'ast-kulkas', name: 'Kulkas Pajang Minuman', unitId: R, purchasedAt: past(300, now), cost: 7_500_000, usefulLifeMonths: 60 },
    { id: 'ast-rak', name: 'Rak Toko dan Meja Kasir', unitId: R, purchasedAt: past(500, now), cost: 9_000_000, usefulLifeMonths: 60 },
  ];
  d.payables = [
    { id: 'pay-beras', createdAt: at(8, 9, now), creditorName: 'Distributor Beras Sumber Rejeki', unitId: G, description: '20 karung beras 25 kg, tempo 14 hari', totalAmount: 6_100_000, paidAmount: 2_000_000, status: 'belum_lunas' },
    { id: 'pay-minyak', createdAt: at(4, 10, now), creditorName: 'Agen Minyak dan Gula', unitId: G, description: '30 dus minyak goreng, tempo 7 hari', totalAmount: 5_610_000, paidAmount: 0, status: 'belum_lunas' },
  ];

  expense(d, 'led-belanja1', at(9, 8, now), 'belanja_bahan_baku', R, 'wal-bank', 8_500_000, 'Belanja stok barang eceran dari sales distributor');
  expense(d, 'led-belanja2', at(7, 8, now), 'belanja_bahan_baku', G, 'wal-bank', 6_200_000, 'Belanja stok grosir: mi dus dan air mineral dus');
  expense(d, 'led-sewa', at(8, 10, now), 'sewa_dan_bazar', 'all', 'wal-bank', 4_000_000, 'Sewa ruko dua lantai bulan ini');
  expense(d, 'led-gaji', at(1, 17, now), 'gaji_karyawan', 'all', 'wal-bank', 7_500_000, 'Gaji tiga karyawan bulan ini');
  expense(d, 'led-listrik', at(5, 11, now), 'listrik_internet_air', 'all', 'wal-tunai', 950_000, 'Listrik, internet, dan air');
  expense(d, 'led-bensin', at(3, 15, now), 'transport_logistik', G, 'wal-tunai', 650_000, 'Bensin dan tol antar barang grosir');
  expense(d, 'led-cicil', at(6, 9, now), 'pembayaran_utang_supplier', G, 'wal-bank', 2_000_000, 'Cicilan pertama utang beras');
  income(d, 'led-kur', at(40, 10, now), 'pinjaman_masuk', 'all', 'wal-bank', 50_000_000, 'Pinjaman KUR Bank untuk tambah stok, 36 bulan');
  expense(d, 'led-kur-pokok', at(2, 10, now), 'cicilan_pinjaman', 'all', 'wal-bank', 1_389_000, 'Cicilan KUR bulan ke-1 (pokok)', 'pendanaan');
  expense(d, 'led-kur-bunga', at(2, 10, now), 'bunga_pinjaman', 'all', 'wal-bank', 250_000, 'Cicilan KUR bulan ke-1 (bunga)');

  const r = rng(11);
  const seq = { n: 1 };
  const eceran = d.catalog.filter((c) => c.unitId === R).map((c) => c.id);
  const grosir = d.catalog.filter((c) => c.unitId === G).map((c) => c.id);
  const warung = ['Warung Bu Sri', 'Warung Pak Darto', 'Toko Kelontong Barokah', 'Warung Mak Ijah'];
  for (let day = 9; day >= 0; day--) {
    for (let k = 0; k < 18; k++) {
      const cart: Line[] = [];
      const n = 1 + Math.floor(r() * 4);
      for (let i = 0; i < n; i++) {
        const id = choose(r, eceran);
        const qty = 1 + Math.floor(r() * 3);
        if (inStock(d, id, qty, cart)) cart.push({ itemId: id, qty });
      }
      if (!cart.length) continue;
      const roll = r();
      const method: PaymentMethod = roll < 0.55 ? 'tunai' : roll < 0.9 ? 'qris' : 'transfer';
      sell(d, seq, at(day, 7 + Math.floor((k * 13) / 18), now), cart, { method, walletId: walletFor(method) }, k % 2 ? 'Rina' : 'Doni');
    }
    for (let k = 0; k < 3; k++) {
      const cart: Line[] = [];
      const n = 1 + Math.floor(r() * 3);
      for (let i = 0; i < n; i++) {
        const id = choose(r, grosir);
        const qty = 1 + Math.floor(r() * 4);
        if (inStock(d, id, qty, cart)) cart.push({ itemId: id, qty });
      }
      if (!cart.length) continue;
      const roll = r();
      const method: PaymentMethod = roll < 0.55 ? 'transfer' : roll < 0.8 ? 'piutang_po' : 'tunai';
      const isDebt = method === 'piutang_po';
      sell(
        d,
        seq,
        at(day, 9 + k * 3, now),
        cart,
        { method, walletId: isDebt ? 'wal-tunai' : walletFor(method), paid: isDebt ? (r() < 0.5 ? 0 : 200_000) : undefined, customer: isDebt ? choose(r, warung) : undefined },
        'Pak Udin'
      );
    }
  }
  return finish(d, now, 'Rina', 500_000, {
    extraMonthly: { lainnya: 300_000 },
    ownerWageMonthly: 6_000_000,
  });
}

// ==================== 5. Jasa skala besar: Salon dan Spa ====================

function buildJasaBesar(now: number): KmhAppState {
  const d = emptyDraft('Salon dan Spa Cantik Ayu (Contoh)');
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
    hp('mat-handuk', 'BHN-09', 'Handuk Sekali Pakai', 'unit-spa', 'pak (100 lembar)', 'lembar', 100, 110_000, 600, 100),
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
  d.fixedAssets = [
    { id: 'ast-kursi', name: 'Kursi Salon dan Wastafel Keramas', unitId: S, purchasedAt: past(365, now), cost: 18_000_000, usefulLifeMonths: 60 },
    { id: 'ast-bed', name: 'Bed Spa dan Alat Steamer Wajah', unitId: K, purchasedAt: past(240, now), cost: 12_500_000, usefulLifeMonths: 60 },
  ];
  d.payables = [
    { id: 'pay-salon', createdAt: at(5, 10, now), creditorName: 'Toko Perlengkapan Salon', unitId: S, description: 'Cat rambut dan krim smoothing, tempo 30 hari', totalAmount: 2_200_000, paidAmount: 0, status: 'belum_lunas' },
  ];

  expense(d, 'led-belanja', at(9, 9, now), 'belanja_bahan_baku', 'all', 'wal-bank', 3_400_000, 'Belanja sampo, kondisioner, masker, lulur, dan handuk');
  expense(d, 'led-sewa', at(8, 10, now), 'sewa_dan_bazar', 'all', 'wal-bank', 5_500_000, 'Sewa ruko bulan ini');
  expense(d, 'led-listrik', at(4, 11, now), 'listrik_internet_air', 'all', 'wal-bank', 1_300_000, 'Listrik, AC, air, dan internet');
  expense(d, 'led-bagihasil', at(1, 19, now), 'bagi_hasil_anggota', 'all', 'wal-bank', 3_000_000, 'Pencairan bagi hasil terapis minggu lalu');

  const r = rng(23);
  const seq = { n: 1 };
  const byUnit: Record<string, string[]> = {
    [S]: ['cat-potongW', 'cat-potongW', 'cat-potongP', 'cat-potongP', 'cat-creambath', 'cat-cat', 'cat-smoothing'],
    [K]: ['cat-facial', 'cat-facial', 'cat-lulur', 'cat-spa'],
  };
  const ops: Record<string, string[]> = { [S]: ['op-maya', 'op-lisa', 'op-ayu'], [K]: ['op-dewi', 'op-nia'] };
  for (let day = 9; day >= 0; day--) {
    for (let k = 0; k < 12; k++) {
      const unit = r() < 0.65 ? S : K;
      const cart: Line[] = [{ itemId: choose(r, byUnit[unit]), qty: 1, operatorId: choose(r, ops[unit]) }];
      // Sebagian pelanggan menambah layanan kedua
      if (r() < 0.25) cart.push({ itemId: choose(r, byUnit[K]), qty: 1, operatorId: choose(r, ops[K]) });
      const roll = r();
      const method: PaymentMethod = roll < 0.4 ? 'tunai' : roll < 0.85 ? 'qris' : 'transfer';
      sell(d, seq, at(day, 9 + Math.floor((k * 11) / 12), now), cart, { method, walletId: walletFor(method) }, 'Kasir Salon');
    }
    if (day % 3 === 0) {
      sell(d, seq, at(day, 7, now), [{ itemId: 'cat-wisuda', qty: 2, operatorId: 'op-ratna' }], { method: 'qris', walletId: 'wal-qris' }, 'Kasir Salon');
    }
  }
  // Rias pengantin: dipesan dengan uang muka, sisanya dibayar saat acara
  sell(d, seq, at(7, 13, now), [{ itemId: 'cat-pengantin', qty: 1, operatorId: 'op-ratna' }], { method: 'piutang_po', walletId: 'wal-bank', paid: 1_000_000, customer: 'Keluarga Bapak Hartono' }, 'Kasir Salon');
  sell(d, seq, at(2, 14, now), [{ itemId: 'cat-pengantin', qty: 1, operatorId: 'op-ratna' }], { method: 'piutang_po', walletId: 'wal-bank', paid: 1_500_000, customer: 'Mbak Kirana', preorder: true }, 'Kasir Salon');
  return finish(d, now, 'Kasir Salon', 300_000, {
    extraMonthly: { gaji: 2_200_000, lainnya: 400_000 },
    ownerWageMonthly: 5_000_000,
  });
}

// ==================== 6. Produk dan jasa skala besar: Bengkel dan Suku Cadang ====================

function buildCampuranBesar(now: number): KmhAppState {
  const d = emptyDraft('Bengkel dan Suku Cadang Maju Motor (Contoh)');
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
  d.wallets[2].openingBalance = 22_000_000;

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
    bj('cat-kampas', 'SC-01', 'Kampas Rem Depan', 'Kampas rem', 45_000, 32_000, 90, 'set'),
    bj('cat-busi', 'SC-02', 'Busi', 'Busi', 25_000, 17_000, 140, 'pcs'),
    bj('cat-banluar', 'SC-03', 'Ban Luar Ring 14', 'Ban luar', 250_000, 205_000, 45, 'pcs'),
    bj('cat-bandalam', 'SC-04', 'Ban Dalam Ring 14', 'Ban dalam', 45_000, 33_000, 70, 'pcs'),
    bj('cat-aki', 'SC-05', 'Aki Kering', 'Aki', 280_000, 235_000, 30, 'pcs'),
    bj('cat-olibotol', 'SC-06', 'Oli Mesin Kemasan 1 liter', 'Oli botol', 60_000, 48_000, 120, 'botol'),
    bj('cat-rantai', 'SC-07', 'Rantai dan Gir Set', 'Rantai set', 180_000, 140_000, 35, 'set'),
    bj('cat-lampu', 'SC-08', 'Lampu Depan LED', 'Lampu depan', 35_000, 24_000, 60, 'pcs'),
  ];
  d.fixedAssets = [
    { id: 'ast-lift', name: 'Lift Motor Hidrolik (3 unit)', unitId: V, purchasedAt: past(420, now), cost: 21_000_000, usefulLifeMonths: 96 },
    { id: 'ast-kompresor', name: 'Kompresor dan Peralatan Bengkel', unitId: V, purchasedAt: past(300, now), cost: 14_000_000, usefulLifeMonths: 60 },
    { id: 'ast-etalase', name: 'Etalase dan Rak Suku Cadang', unitId: P, purchasedAt: past(420, now), cost: 6_500_000, usefulLifeMonths: 60 },
  ];
  d.payables = [
    { id: 'pay-part', createdAt: at(6, 9, now), creditorName: 'Distributor Suku Cadang Motor', unitId: P, description: 'Ban, aki, dan kampas rem, tempo 30 hari', totalAmount: 7_800_000, paidAmount: 3_000_000, status: 'belum_lunas' },
  ];

  expense(d, 'led-belanja', at(9, 8, now), 'belanja_bahan_baku', V, 'wal-bank', 7_900_000, 'Belanja oli curah satu drum, cairan pembersih, gemuk, majun');
  expense(d, 'led-sewa', at(8, 10, now), 'sewa_dan_bazar', 'all', 'wal-bank', 4_500_000, 'Sewa tempat bengkel bulan ini');
  expense(d, 'led-gaji', at(1, 17, now), 'gaji_karyawan', P, 'wal-bank', 2_800_000, 'Gaji kasir toko suku cadang');
  expense(d, 'led-listrik', at(4, 11, now), 'listrik_internet_air', 'all', 'wal-tunai', 850_000, 'Listrik kompresor dan lampu');
  expense(d, 'led-bagihasil', at(1, 18, now), 'bagi_hasil_anggota', V, 'wal-bank', 2_400_000, 'Pencairan bagi hasil mekanik minggu lalu');
  expense(d, 'led-cicil', at(5, 9, now), 'pembayaran_utang_supplier', P, 'wal-bank', 3_000_000, 'Cicilan utang suku cadang');

  const r = rng(37);
  const seq = { n: 1 };
  const services = ['cat-ringan', 'cat-ringan', 'cat-oli', 'cat-oli', 'cat-oli', 'cat-tambal', 'cat-injeksi', 'cat-besar'];
  const parts = d.catalog.filter((c) => c.unitId === P).map((c) => c.id);
  const mekanik = ['op-andi', 'op-budi', 'op-joko', 'op-rahmat'];
  for (let day = 9; day >= 0; day--) {
    for (let k = 0; k < 14; k++) {
      const cart: Line[] = [];
      if (r() < 0.75) {
        const mech = choose(r, mekanik);
        cart.push({ itemId: choose(r, services), qty: 1, operatorId: mech });
        if (r() < 0.4) {
          const part = choose(r, parts);
          if (inStock(d, part, 1, cart)) cart.push({ itemId: part, qty: 1 });
        }
      } else {
        const part = choose(r, parts);
        const qty = 1 + Math.floor(r() * 2);
        if (inStock(d, part, qty, cart)) cart.push({ itemId: part, qty });
      }
      if (!cart.length) continue;
      const roll = r();
      const method: PaymentMethod = roll < 0.5 ? 'tunai' : roll < 0.9 ? 'qris' : 'transfer';
      sell(d, seq, at(day, 8 + Math.floor((k * 9) / 14), now), cart, { method, walletId: walletFor(method) }, 'Sari');
    }
  }
  // Turun mesin: dikerjakan beberapa hari, pelanggan membayar uang muka
  sell(d, seq, at(4, 10, now), [{ itemId: 'cat-turunmesin', qty: 1, operatorId: 'op-rahmat' }, { itemId: 'cat-rantai', qty: 1 }], { method: 'piutang_po', walletId: 'wal-tunai', paid: 400_000, customer: 'Mas Fajar', preorder: true }, 'Sari');
  return finish(d, now, 'Sari', 400_000, {
    extraMonthly: { lainnya: 250_000 },
    ownerWageMonthly: 5_000_000,
  });
}

export function createDemoState(scenario: DemoScenario, now = Date.now()): KmhAppState {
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
