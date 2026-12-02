import {
  BusinessUnit,
  CashLedgerEntry,
  CatalogMenuItem,
  FixedAsset,
  KmhAppState,
  MemberOperator,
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
 * Data simulasi untuk mencoba aplikasi. Tiga pilihan:
 * - produk : kedai kopi & camilan (racikan, bahan olahan, barang jadi)
 * - jasa   : laundry kiloan (jasa yang memakai bahan habis pakai, bayar saat ambil)
 * - campuran: jasa pijat + toko herbal (dua unit, bagi hasil terapis)
 *
 * Penjualan beberapa hari terakhir dibuat dengan aturan yang sama seperti kasir:
 * stok bahan dipotong lewat resep (bahan olahan dipecah ke bahan dasar), uang masuk
 * ke dompet per unit, dan bagi hasil dihitung setelah diskon.
 */
export type DemoScenario = 'produk' | 'jasa' | 'campuran';

export const DEMO_SCENARIOS: { id: DemoScenario; label: string; description: string }[] = [
  {
    id: 'produk',
    label: 'Usaha Produk',
    description: 'Kedai kopi dan camilan: menu racikan dengan resep, bahan olahan seperti espresso, dan barang jadi bersetok.',
  },
  {
    id: 'jasa',
    label: 'Usaha Jasa',
    description: 'Laundry kiloan: jasa yang memakai bahan habis pakai, dan pelanggan membayar saat mengambil cucian.',
  },
  {
    id: 'campuran',
    label: 'Produk dan Jasa',
    description: 'Jasa pijat dan toko herbal: dua unit usaha, bagi hasil untuk terapis, dan produk yang dijual di tempat.',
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
  payment: { method: PaymentMethod; walletId: string; paid?: number; discount?: number; customer?: string },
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
    installments: isPo && cashIn > 0 ? [{ id: `inst-${saleId}`, paidAt: createdAt, amount: cashIn, walletId: payment.walletId, note: 'Uang muka' }] : [],
    syncedToSheets: false,
  });

  // Stok: barang jadi & bahan resep
  const usage = new Map<string, number>();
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

function finish(d: Draft, now: number, cashierName: string, openingCash: number): KmhAppState {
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
  return finish(d, now, 'Dina', 200_000);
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
  return finish(d, now, 'Rudi', 150_000);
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
    item('cat-pijat30', 'PJ-01', 'Pijat Kebugaran 30 Menit', 'Pijat 30', J, 'jasa_layanan', 50_000, 'sesi', { recipeId: 'rcp-pijat30', operatorSharePercent: 60 }),
    item('cat-pijat60', 'PJ-02', 'Pijat Kebugaran 60 Menit', 'Pijat 60', J, 'jasa_layanan', 90_000, 'sesi', { recipeId: 'rcp-pijat60', operatorSharePercent: 60 }),
    item('cat-refleksi', 'PJ-03', 'Refleksi Kaki 30 Menit', 'Refleksi', J, 'jasa_layanan', 45_000, 'sesi', { operatorSharePercent: 60 }),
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
  return finish(d, now, 'Bu Wati', 200_000);
}

export function createDemoState(scenario: DemoScenario, now = Date.now()): KmhAppState {
  if (scenario === 'jasa') return buildJasa(now);
  if (scenario === 'campuran') return buildCampuran(now);
  return buildProduk(now);
}
