/**
 * Jenis unit usaha. Secara garis besar usaha hanya "produk" atau "jasa";
 * "campuran" untuk unit yang menjual keduanya. Nilai lama (kuliner, umkm_anggota)
 * tetap diterima agar data yang sudah tersimpan tidak rusak.
 */
export type BusinessUnitType = 'produk' | 'jasa' | 'campuran' | 'kuliner' | 'umkm_anggota';

export interface BusinessUnit {
  id: string;
  code: string;
  name: string;
  type: BusinessUnitType;
  description: string;
  defaultSharePercent: number;
}

export type MemberRole = 'barista' | 'terapis' | 'kasir' | 'logistik' | 'bendahara' | 'anggota';

export interface MemberOperator {
  id: string;
  name: string;
  role: MemberRole;
  unitId: string;
  phone?: string;
}

// ==================== PILAR 1: SUPPLY CHAIN ====================
export interface Supplier {
  id: string;
  name: string;
  phone: string;
  materialsNote: string;
  address?: string;
  isBackupSupplier?: boolean;
}

export type MaterialCategory = 'bahan_utama' | 'kemasan' | 'habis_pakai_jasa';

/** Kemasan bahan, mis. dus berisi 24 botol. Isi selalu disimpan dalam satuan dasar bahan. */
export interface PackUnit {
  name: string;
  /** Banyaknya satuan dasar dalam 1 kemasan. */
  factor: number;
  /** Isi seperti yang ditulis pengguna, mis. 4 (pak), untuk keterangan. */
  contains?: number;
  containsUnit?: string;
}

export interface RawMaterial {
  id: string;
  code: string;
  name: string;
  unitId: string;
  category: MaterialCategory;
  purchaseUnit: string; // mis. "kg", "liter", "slop (50 pcs)"
  recipeUnit: string; // mis. "gram", "ml", "pcs"
  conversionFactor: number; // mis. 1 kg = 1000 gram
  lastPurchasePackPrice: number; // mis. Rp 160.000 per kg
  costPerRecipeUnit: number; // mis. Rp 160 per gram (Moving Average)
  stockBasecamp: number; // Stok di gudang (dalam recipeUnit)
  stockBooth: number; // Stok dibawa ke Stan Bazar (dalam recipeUnit)
  minStockAlert: number; // Reorder point (dalam recipeUnit)
  fifoBatchInfo?: string; // mis. "Batch Roast 25 Nov — Exp Mei 2027"
  supplierId?: string;
  /**
   * Diisi bila ini BAHAN OLAHAN (mis. Espresso dari biji kopi, Susu Creamer dari UHT + creamer).
   * Bahan olahan bisa diproduksi lebih dulu (lihat utils/production.ts) sehingga punya stok.
   * Bila stoknya habis, pemakaiannya dipecah ke bahan dasar saat menu terjual.
   */
  madeFrom?: { rawMaterialId: string; amount: number }[];
  batchYield?: number; // hasil jadi dari takaran madeFrom, dalam recipeUnit (mis. 40 ml)
  /** Batas simpan hasil produksi dalam hari, diisi pengguna. Kosong = tidak diingatkan. */
  shelfLifeDays?: number;
  /** Kemasan tambahan selain satuan beli lama, mis. pak dan dus. */
  packUnits?: PackUnit[];
}

export type StockMutationType =
  | 'restock_beli'
  | 'pakai_kasir_resep'
  | 'kirim_ke_bazar'
  | 'kembali_dari_bazar'
  | 'stok_opname_waste'
  | 'batal_penjualan'
  /** Barang jadi terjual lewat kasir. */
  | 'jual_barang_jadi'
  /** Barang jadi dibeli untuk dijual lagi. */
  | 'beli_barang_jadi'
  /** Stok diisi atau diubah langsung (saldo awal, ubah menu, data lama). Tidak masuk laba rugi. */
  | 'penyesuaian_stok'
  /** Bahan terpakai untuk produksi racikan atau barang jadi buatan sendiri. */
  | 'produksi_bahan'
  /** Hasil produksi masuk stok. */
  | 'produksi_hasil';

export interface StockMutation {
  id: string;
  createdAt: string;
  rawMaterialId: string;
  rawMaterialName: string;
  mutationType: StockMutationType;
  quantityRecipeUnit: number; // positif = masuk, negatif = keluar/susut
  recipeUnit: string;
  totalCostImpact: number; // Nilai rupiah (penting untuk beban waste di Laba Rugi)
  location: 'basecamp' | 'booth' | 'transfer';
  note: string;
  recordedBy: string;
  referenceId?: string; // ID nota penjualan yang memotong stok ini
  /** Barang jadi (bukan bahan) yang rusak atau dibuang: rawMaterialId berisi ID menu ini. */
  catalogItemId?: string;
  /** Acara tempat barang rusak atau dibuang, untuk Bagi Hasil Acara. */
  eventName?: string;
}

// ==================== PILAR 2: RESEP & SOP SEMUA USER + HPP ====================
export interface RecipeIngredientLine {
  rawMaterialId: string;
  rawMaterialName: string;
  amount: number; // dalam recipeUnit (gram/ml/pcs)
  recipeUnit: string;
  note?: string;
}

export interface RecipeStep {
  stepNumber: number;
  title: string;
  instruction: string;
  durationSeconds?: number; // opsional panduan timer seduh/pijat
}

export interface RecipeSop {
  id: string;
  unitId: string;
  title: string;
  category: 'umum' | 'minuman_kopi' | 'makanan_umkm' | 'sop_jasa_pijat';
  yieldPortions: number; // Jumlah porsi yang dihasilkan dari 1 resep ini
  prepMinutes: number;
  equipment: string[];
  ingredients: RecipeIngredientLine[];
  overheadPerPortion: number; // Alokasi gas/listrik/air per porsi (opsional, boleh 0)
  steps: RecipeStep[];
  inclusiveTips: string; // Panduan taktil / ketukan metronom / audio untuk teman netra
  updatedAt: string;
}

/**
 * 3 Mode HPP Fleksibel:
 * - 'unset': Belum pernah dihitung (Rp 0), tetap bebas dijual dengan harga perkiraan!
 * - 'manual': Perkiraan kasar yang diketik pengurus (mis. Rp 7.000)
 * - 'recipe_auto': Dihitung otomatis secara real-time dari Daftar Resep & harga bahan Supply Chain
 */
export type HppMode = 'unset' | 'manual' | 'recipe_auto';

export type CatalogItemKind = 'racikan_resep' | 'barang_jadi' | 'jasa_layanan';

export interface CatalogMenuItem {
  id: string;
  sku: string;
  name: string;
  shortSpokenName: string; // Nama singkat padat untuk pengumuman TalkBack Kasir Live (mis. "Kopi Susu")
  unitId: string;
  kind: CatalogItemKind;
  sellingPrice: number; // 100% bebas ditentukan pengurus, tidak dikunci HPP
  hppMode: HppMode;
  manualHpp: number; // Dipakai jika hppMode === 'manual'
  recipeId?: string; // Terhubung ke Daftar Resep untuk BOM & HPP otomatis
  autoDeductBom: boolean; // Potong bahan baku otomatis saat terjual
  finishedStock: number; // Dipakai jika kind === 'barang_jadi' (kopi kemasan / kaos / keripik)
  minFinishedStock: number;
  unitLabel: string; // gelas, bungkus, sesi, pcs
  operatorSharePercent: number; // Bagi hasil barista / terapis / mitra (%)
  active: boolean;
  /** Lama pengerjaan jasa dalam menit, untuk membagi biaya lain sesuai waktu kerja. */
  durationMinutes?: number;
  /** Jumlah paling sedikit yang ditagih, mis. laundry minimal 3 kg. Kosong = tanpa minimal. */
  minQty?: number;
  /** Harga jual per kemasan untuk barang jadi, mis. air mineral per dus isi 24 seharga Rp85.000. */
  sellPacks?: SellPack[];
  /**
   * Pilihan produk, mis. Permintaan: kurang gula, tanpa es. Untuk sekarang hanya pilihan tanpa harga
   * dan tanpa bahan (catatan cepat); bentuknya sudah siap untuk ukuran, tambahan, dan durasi.
   */
  optionGroups?: OptionGroup[];
  /**
   * Harga grosir: harga per satuan turun bila jumlah beli mencapai batas, mis. mulai 10 botol Rp3.500.
   * Dihitung dari jumlah produk ini di seluruh keranjang (tidak termasuk baris per kemasan).
   */
  tierPrices?: TierPrice[];
  /** Biaya lain, mis. ongkos jalan atau ongkos kirim: jasa tanpa stok, tampil lewat Tambah Biaya Lain, bukan di daftar produk. */
  feeItem?: boolean;
  /** Harga tetap untuk karyawan. Kosong = tidak ada harga karyawan. */
  staffPrice?: number;
  /** Jatah gratis karyawan per shift (per hari bila tidak ada shift). 0 atau kosong = tidak ada. */
  staffFreePerShift?: number;
  /** Batas simpan dalam hari untuk barang jadi buatan sendiri, diisi pengguna. Kosong = tidak diingatkan. */
  shelfLifeDays?: number;
}

// ==================== PILAR 3: KASIR LIVE & PRINTER BLUETOOTH ====================
export type PaymentMethod = 'tunai' | 'qris' | 'transfer' | 'piutang_po';

export interface CartLine {
  /** Kunci baris di keranjang: satu produk boleh punya beberapa baris dengan permintaan berbeda. */
  lineKey?: string;
  catalogItemId: string;
  sku: string;
  name: string;
  shortSpokenName: string;
  unitId: string;
  kind: CatalogItemKind;
  unitLabel: string;
  unitPrice: number;
  effectiveUnitHpp: number;
  hppKnown: boolean;
  quantity: number;
  operatorId?: string;
  operatorName?: string;
  operatorSharePercent: number;
  note?: string;
  /** Harga normal saat baris ini memakai harga karyawan atau jatah gratis. */
  listPrice?: number;
  /** Jatah gratis karyawan: bukan penjualan; modalnya dicatat sebagai biaya karyawan. */
  staffFree?: boolean;
  /** Diskon khusus produk ini, diatur kasir lewat Pilihan di keranjang. Rupiah berarti per satu barang. */
  itemDiscount?: ItemDiscount;
  /** Dijual per kemasan: quantity dihitung dalam kemasan, stok berkurang quantity x packContains. */
  packName?: string;
  packContains?: number;
  /** Pilihan produk yang dipilih kasir, mis. kurang gula. */
  options?: ChosenOption[];
}

export interface TierPrice {
  /** Mulai jumlah ini (dalam satuan jual). */
  minQty: number;
  /** Harga per satuan untuk jumlah ini ke atas. */
  price: number;
}

/** Perubahan bahan karena pilihan, per satu satuan jual. Jumlah minus mengurangi bahan resep. */
export interface MaterialDelta {
  rawMaterialId: string;
  amount: number;
}

export interface ProductOption {
  id: string;
  name: string;
  /** Perubahan harga per satuan, mis. +5.000 untuk ukuran besar. Permintaan cepat selalu 0. */
  priceDelta: number;
  /** Perubahan bahan per satuan, mis. extra shot menambah 18 gram biji kopi. */
  materials?: MaterialDelta[];
  /** Lama kerja jasa untuk pilihan ini (menit), mis. pijat 90 menit. Menggantikan lama kerja produk. */
  durationMinutes?: number;
}

export interface OptionGroup {
  id: string;
  name: string;
  /** Boleh memilih beberapa (permintaan, tambahan) atau hanya satu (ukuran, durasi). */
  multi: boolean;
  required: boolean;
  options: ProductOption[];
}

/** Pilihan yang dipilih untuk satu baris nota. Disimpan apa adanya, supaya nota lama tetap benar bila menu diubah. */
export interface ChosenOption {
  group: string;
  name: string;
  priceDelta: number;
  /** Salinan perubahan bahan saat dijual, supaya stok dan modal tetap benar bila menu diubah kemudian. */
  materials?: MaterialDelta[];
}

export interface SellPack {
  name: string;
  /** Isi dalam satuan barang (unitLabel), mis. 24 botol. */
  contains: number;
  price: number;
}

export interface ItemDiscount {
  kind: 'rupiah' | 'persen';
  value: number;
}

export interface SaleLineRecord extends CartLine {
  subtotal: number;
  totalHpp: number;
  operatorShareAmount: number;
  /** Bagian diskon nota untuk baris ini. Kosong pada nota lama: dibagi menurut subtotal. */
  discount?: number;
}

export interface DebtInstallment {
  id: string;
  paidAt: string;
  amount: number;
  walletId: string;
  note?: string;
}

export interface SaleTransaction {
  /** Kapan nota ini benar-benar dicatat, bila tanggal penjualannya diisi mundur (lupa dicatat). */
  recordedAt?: string;
  id: string;
  invoiceNumber: string;
  createdAt: string;
  shiftId?: string;
  stockSource: 'booth' | 'basecamp';
  eventName: string;
  cashierName: string;
  lines: SaleLineRecord[];
  subtotal: number;
  discountAmount: number;
  /** Nama promo atau diskon, mis. "Promo Pelajar". Kosong = diskon tanpa nama. */
  discountLabel?: string;
  /** Promo tersimpan yang dipakai, bila ada. */
  promoId?: string;
  totalAmount: number;
  totalHpp: number;
  hasUnsetHppItems: boolean;
  totalOperatorShare: number;
  paymentMethod: PaymentMethod;
  walletId: string;
  amountPaid: number;
  changeAmount: number;
  remainingDebt: number;
  paymentStatus: 'lunas' | 'belum_lunas';
  customerName?: string;
  customerPhone?: string;
  /** Pembelian oleh karyawan (harga karyawan atau jatah gratis). */
  staffOperatorId?: string;
  staffName?: string;
  notes?: string;
  installments: DebtInstallment[];
  syncedToSheets?: boolean;
  /**
   * Pesanan yang barang atau jasanya diserahkan nanti (mis. rias pengantin, katering).
   * Sebelum diserahkan, uang muka adalah utang ke pelanggan: belum ada pendapatan, stok belum dipotong.
   * Kosong = diserahkan saat transaksi.
   */
  fulfillment?: 'pesanan' | 'diserahkan';
  deliveredAt?: string;
  /** Pesanan: tanggal ambil atau kirim (pukul 12 waktu HP bila jam tidak diisi). */
  dueAt?: string;
  /** Pesanan: jam ambil atau kirim, mis. "14.00". Boleh kosong. */
  dueTime?: string;
  /** Pesanan: alamat kirim atau catatan lain. */
  deliveryNote?: string;
  /** Nota dibatalkan: stok dikembalikan, uang dikembalikan, tidak dihitung di laporan. */
  voidedAt?: string;
  voidReason?: string;
  voidedBy?: string;
}

export interface CashierShift {
  id: string;
  openedAt: string;
  closedAt?: string;
  cashierName: string;
  eventName: string;
  stockSource: 'booth' | 'basecamp';
  openingCash: number;
  expectedClosingCash?: number;
  actualClosingCash?: number;
  differenceCash?: number;
  status: 'open' | 'closed';
  notes?: string;
}

export interface PrinterSettings {
  paperWidth: 58 | 80;
  printerName: string;
  printerAddress: string;
  autoPrintOnCheckout: boolean;
  useRawBtIntentFallback: boolean;
  shopHeaderName: string;
  shopSubtitle: string;
  shopPhone: string;
  footerMessage: string;
  /** Logo usaha, PNG base64 tanpa awalan data:, sudah diperkecil (lebar maksimal 384 piksel). */
  logoBase64?: string;
}

// ==================== PILAR 4, 5, 6: BUKU KAS, ARUS KAS & LABA RUGI ====================
export interface WalletAccount {
  id: string;
  name: string;
  type: 'tunai' | 'qris' | 'bank';
  openingBalance: number;
}

export type CashFlowActivity = 'operasi' | 'investasi' | 'pendanaan';

export type CashCategory =
  | 'penjualan_kasir'
  | 'pelunasan_piutang'
  | 'belanja_bahan_baku'
  /** Belanja bahan yang langsung habis dan tidak dicatat stoknya, mis. belanja pasar tiap pagi. Biaya. */
  | 'belanja_harian'
  | 'sewa_dan_bazar'
  | 'transport_logistik'
  | 'bagi_hasil_anggota'
  | 'bagi_hasil_acara'
  | 'listrik_internet_air'
  | 'gaji_karyawan'
  | 'selisih_kas'
  | 'prive_pemilik'
  | 'kemasan_umum'
  | 'perbaikan_alat'
  | 'pembelian_alat_aset'
  | 'modal_dan_hibah' // setoran modal pemilik (nama lama dipertahankan agar data lama tetap terbaca)
  | 'hibah_bantuan'
  | 'pinjaman_masuk'
  | 'cicilan_pinjaman'
  | 'bunga_pinjaman'
  | 'pembayaran_utang_supplier'
  | 'transfer_antar_dompet'
  | 'lainnya';

export interface CashLedgerEntry {
  id: string;
  createdAt: string;
  direction: 'in' | 'out';
  activity: CashFlowActivity;
  category: CashCategory;
  unitId: string; // 'all' atau ID unit usaha
  walletId: string;
  amount: number;
  description: string;
  referenceId?: string;
  recordedBy: string;
  isInternalTransfer?: boolean; // Tidak dihitung sebagai omzet/beban di Laba Rugi
  /** Biaya yang dibayar di muka untuk beberapa bulan (mis. sewa setahun); dibebankan rata per bulan. */
  coversMonths?: number;
  /** Biaya sekali bayar (renovasi, perbaikan besar): masuk laba rugi, tidak dihitung sebagai biaya bulanan. */
  oneOff?: boolean;
  /** Nama acara (bazar, pernikahan) bila biaya ini untuk acara tertentu. */
  eventName?: string;
  /** Foto bukti transaksi (nota, kuitansi): uri file di folder aplikasi. */
  attachments?: string[];
  /** Kapan catatan ini benar-benar dibuat, bila tanggal kejadiannya (createdAt) diisi mundur. */
  recordedAt?: string;
  syncedToSheets?: boolean;
}

/** Aset tetap (mesin kopi, etalase, motor) yang disusutkan garis lurus. */
export interface FixedAsset {
  id: string;
  name: string;
  unitId: string;
  purchasedAt: string;
  cost: number;
  usefulLifeMonths: number; // 0 = tidak disusutkan
  residualValue?: number;
  ledgerEntryId?: string;
  /** Alat yang sudah dimiliki saat mulai memakai PeKa (dari Saldo Awal). */
  opening?: boolean;
}

export interface PayableRecord {
  id: string;
  createdAt: string;
  creditorName: string; // Nama supplier atau anggota pemilik barang konsinyasi
  unitId: string;
  description: string;
  totalAmount: number;
  paidAmount: number;
  status: 'belum_lunas' | 'lunas';
  /** Utang yang sudah ada saat mulai memakai PeKa (dari Saldo Awal). */
  opening?: boolean;
  /**
   * Biaya yang belum dibayar (mis. kabel sealer dipesan, dibayar saat datang). Biayanya diakui
   * pada tanggal kejadian; pembayarannya nanti hanya melunasi utang, bukan biaya lagi.
   */
  expense?: {
    activity: CashFlowActivity;
    category: CashCategory;
    eventName?: string;
    oneOff?: boolean;
    attachments?: string[];
    /** Biaya untuk beberapa bulan sekaligus, dibebankan rata seperti biaya yang dibayar di muka. */
    coversMonths?: number;
  };
  recordedBy?: string;
  /** Kapan catatan ini benar-benar dibuat, bila tanggal kejadiannya diisi mundur. */
  recordedAt?: string;
}

/** Piutang pelanggan yang sudah ada saat mulai memakai PeKa (tanpa nota di aplikasi). */
export interface OpeningReceivable {
  id: string;
  createdAt: string;
  customerName: string;
  description: string;
  totalAmount: number;
  paidAmount: number;
  status: 'belum_lunas' | 'lunas';
}

/**
 * Uang muka pelanggan yang diterima sebelum memakai PeKa, untuk barang atau layanan yang belum
 * diserahkan. Selama belum dipakai, uang ini utang ke pelanggan. Dipakai dengan memotong sisa
 * tagihan nota pelanggan itu, tanpa uang masuk lagi.
 */
export interface OpeningDeposit {
  id: string;
  createdAt: string;
  customerName: string;
  totalAmount: number;
  usedAmount: number;
}

/** Saldo awal usaha yang sudah berjalan sebelum memakai PeKa. */
export interface OpeningBalances {
  /** Tanggal mulai pembukuan di PeKa (ISO). */
  date: string;
  /** Sisa pokok pinjaman saat mulai. */
  loan: number;
  /** Modal awal = harta awal - utang awal, untuk cek rumus modal. */
  equity: number;
  savedAt: string;
}

// ==================== AKSESIBILITAS & SINKRONISASI GOOGLE SHEETS REST API v4 ====================
export type ContrastTheme = 'kmh_light' | 'high_dark' | 'yellow_black';
export type FontScaleChoice = 'normal' | 'large' | 'xlarge';

export interface AccessibilitySettings {
  theme: ContrastTheme;
  fontScale: FontScaleChoice;
  useDyslexicFont: boolean;
  hapticFeedback: boolean;
  /** Suara pendek untuk hasil tindakan (berhasil, gagal, lunas). */
  soundEffects: boolean;
}

export interface GoogleSheetsDirectConfig {
  oauthClientIdAndroid: string;
  oauthClientIdWeb: string;
  accessToken: string;
  accessTokenExpiresAt?: string; // token login Google berlaku sekitar 1 jam
  spreadsheetId: string;
  spreadsheetUrl: string;
  userEmail?: string;
  drivePermissionRole: 'editor' | 'reader' | 'unknown';
  autoSyncBackground: boolean;
  pendingSyncCount: number;
  lastSyncedAt?: string;
  lastSyncMessage?: string;
}

export interface KmhAppState {
  schemaVersion: number;
  businessName: string; // Nama usaha yang tampil di header aplikasi & laporan
  units: BusinessUnit[];
  operators: MemberOperator[];
  suppliers: Supplier[];
  materials: RawMaterial[];
  stockMutations: StockMutation[];
  recipes: RecipeSop[];
  catalog: CatalogMenuItem[];
  wallets: WalletAccount[];
  shifts: CashierShift[];
  sales: SaleTransaction[];
  cashLedger: CashLedgerEntry[];
  payables: PayableRecord[];
  /** Nilai peralatan lama yang dicatat sebelum fitur penyusutan (tidak disusutkan). */
  equipmentAssetValue: number;
  fixedAssets?: FixedAsset[];
  /** Jawaban pengguna di halaman Hitung Biaya Lain. */
  overheadSettings?: OverheadSettings;
  /** Pengaturan bagi hasil acara: porsi kas dan bobot peran. */
  eventShareSettings?: import('../utils/eventShare').EventShareSettings;
  /** Acara yang dibuat sebelum hari H, supaya biaya persiapan bisa ditandai. */
  events?: PlannedEvent[];
  /** Saldo awal usaha yang sudah berjalan (uang, stok, alat, piutang, utang, pinjaman). */
  openingBalances?: OpeningBalances;
  openingReceivables?: OpeningReceivable[];
  openingDeposits?: OpeningDeposit[];
  /** Tolak penjualan bila bahan atau barang tercatat habis. Bawaannya mati: penjualan tetap dicatat. */
  blockSaleWhenOut?: boolean;
  /** Provinsi dan daerah usaha, dipakai Hitung Gaji Karyawan. */
  businessLocation?: { provinceId: string; area: 'kota' | 'desa' };
  /** Isian tim Bagi Hasil Acara yang belum dicatat, per nama acara. */
  eventDrafts?: Record<string, import('../utils/eventShare').EventDraft>;
  /** Diskon dan promo yang disimpan, supaya kasir tinggal memilih. */
  promos?: Promo[];
  /**
   * Bagi hasil terapis atau barista saat ada diskon:
   * harga_normal = dihitung dari harga sebelum diskon (diskon ditanggung usaha),
   * diterima = dihitung dari uang yang diterima (diskon ditanggung bersama). Kosong = harga_normal.
   */
  discountShareBasis?: DiscountShareBasis;
}

export type DiscountShareBasis = 'harga_normal' | 'diterima';

/**
 * Cara menghitung diskon:
 * - persen: persen dari harga barang yang ikut promo
 * - rupiah: potongan sekali per nota
 * - rupiah_per_barang: potongan untuk setiap barang yang ikut promo
 */
export type DiscountKind = 'persen' | 'rupiah' | 'rupiah_per_barang';

export interface Promo {
  id: string;
  name: string;
  kind: DiscountKind;
  /** Persen (0 sampai 100) atau rupiah, menurut jenisnya. */
  value: number;
  /** Menu yang ikut promo. Kosong = semua menu. */
  itemIds?: string[];
  /** Untuk diskon persen: potongan paling banyak per nota. Kosong = tanpa batas. */
  maxDiscount?: number;
  active: boolean;
  createdAt: string;
}

export interface PlannedEvent {
  id: string;
  name: string;
  /** Lokasi tetap (outlet, toko) atau acara (bazar, pernikahan). Kosong = acara. */
  kind?: 'acara' | 'lokasi';
  /** Tanggal mulai acara (ISO), boleh kosong. */
  date?: string;
  /** Tanggal selesai acara beruntun (ISO), boleh kosong. */
  endDate?: string;
  createdAt: string;
}

/** Jawaban untuk biaya yang belum tercatat; sisanya dihitung dari catatan. */
export interface OverheadSettings {
  /** Biaya per bulan; undefined = belum ditanyakan, 0 = memang tidak ada. */
  extraMonthly?: { sewa?: number; utilitas?: number; gaji?: number; lainnya?: number };
  ownerWageMonthly?: number;
  method?: 'otomatis' | 'harga' | 'rata';
  reviewedAt?: string;
}

/** Jumlah dalam satuan barang: baris per kemasan dikali isinya. */
export function lineBaseQty(l: Pick<CartLine, 'quantity' | 'packContains'>): number {
  return l.quantity * (l.packContains && l.packContains > 0 ? l.packContains : 1);
}

/** Pilihan baris nota sebagai teks, mis. "kurang gula, tanpa es". Kosong bila tidak ada. */
export function lineOptionsText(l: Pick<CartLine, 'options'>): string {
  return (l.options || []).map((o) => o.name).join(', ');
}
