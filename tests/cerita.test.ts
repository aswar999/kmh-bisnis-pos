/**
 * Uji cerita: kisah usaha di docs/uji/kartu-cerita.md dijalankan lewat logika PeKa yang asli
 * (store/ops dan utils), lalu hasilnya dibandingkan dengan docs/uji/kunci/kunci-jawaban.md.
 * Setiap langkah melewati reconcileStockChange seperti commitState di aplikasi.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCleanProductionState } from '../src/data/seedData';
import {
  applyAddMaterial,
  applyAddPackUnit,
  applyCheckoutSale,
  applyCloseShift,
  applyEventPayout,
  applyManualCashEntry,
  applyOpenShift,
  applyRestockMaterial,
  applyPlannedEvent,
  applySaveMenuItem,
  applySavePromo,
  applySettleOpeningReceivable,
  applySettlePayable,
  applyUseOpeningDeposit,
  applyLeftoverWaste,
  applyVoidSale,
  buildCheckoutSale,
  CheckoutPayload,
  MenuItemDraft,
  netDrawerCashSince,
  prepareCheckout,
} from '../src/store/ops';
import { CartLine, KmhAppState, RawMaterial } from '../src/types/models';
import { checkEquity, applyOpeningBalances, OpeningPayload } from '../src/utils/openingBalances';
import { computeEventProfit } from '../src/utils/eventShare';
import { resolveMenuItemHppAndRecommendation } from '../src/utils/formatters';
import { applyMarkDelivered, applyRestockGood } from '../src/utils/ledgerOps';
import { applyProduction } from '../src/utils/production';
import { computeDiscount, specFromPromo } from '../src/utils/promo';
import { computeSakReportFor } from '../src/utils/report';
import { reconcileStockChange } from '../src/utils/stockLedger';

/** Satu usaha yang dijalankan hari demi hari, seperti di HP. */
class Usaha {
  s: KmhAppState;
  now = '';
  private seq = 0;
  makeId = (p: string) => `${p}-${++this.seq}`;

  constructor(name: string) {
    this.s = createCleanProductionState(name);
    this.hari(1);
  }

  /** Hari ke-n cerita: Hari 1 = 7 Desember 2026, waktu HP. */
  hari(n: number, jam = '09:00') {
    const [h, m] = jam.split(':').map(Number);
    this.now = new Date(2026, 11, 6 + n, h, m).toISOString();
  }

  ctx() {
    return { nowIso: this.now, makeId: this.makeId };
  }

  commit(fn: (s: KmhAppState) => KmhAppState, note = 'Penyesuaian otomatis: stok berubah tanpa catatan') {
    const raw = fn(this.s);
    this.s = reconcileStockChange(this.s, raw, { nowIso: this.now, by: 'Uji', note, makeId: this.makeId }).state;
  }

  wallet(type: 'tunai' | 'qris' | 'bank') {
    return this.s.wallets.find((w) => w.type === type)!.id;
  }

  bahan(m: Omit<RawMaterial, 'id' | 'code' | 'unitId' | 'category' | 'lastPurchasePackPrice' | 'costPerRecipeUnit' | 'stockBasecamp' | 'stockBooth' | 'minStockAlert'> & { packPrice?: number }): string {
    const id = this.makeId('mat');
    const { packPrice = 0, ...rest } = m;
    this.commit(
      (s) =>
        applyAddMaterial(
          s,
          {
            code: id,
            unitId: 'unit-utama',
            category: 'bahan_utama',
            lastPurchasePackPrice: packPrice,
            costPerRecipeUnit: rest.conversionFactor > 0 ? packPrice / rest.conversionFactor : 0,
            stockBasecamp: 0,
            stockBooth: 0,
            minStockAlert: 0,
            ...rest,
          },
          id
        ),
      'Stok awal bahan baru'
    );
    return id;
  }

  menu(d: Omit<MenuItemDraft, 'unitId' | 'unitLabel' | 'finishedStock' | 'manualHpp'> & Partial<MenuItemDraft>): string {
    const id = this.makeId('cat');
    this.commit(
      (s) => applySaveMenuItem(s, { unitId: 'unit-utama', unitLabel: 'porsi', finishedStock: 0, manualHpp: 0, ...d }, id, this.ctx()),
      'Stok diubah lewat Ubah Produk'
    );
    return id;
  }

  /** Baris keranjang seperti saat item diketuk di Kasir. */
  baris(itemId: string, qty: number, operatorId?: string): CartLine {
    const item = this.s.catalog.find((c) => c.id === itemId)!;
    const hpp = resolveMenuItemHppAndRecommendation(item, this.s.recipes, this.s.materials);
    const op = this.s.operators.find((o) => o.id === operatorId);
    return {
      catalogItemId: item.id,
      sku: item.sku,
      name: item.name,
      shortSpokenName: item.shortSpokenName,
      unitId: item.unitId,
      kind: item.kind,
      unitLabel: item.unitLabel,
      unitPrice: item.sellingPrice,
      effectiveUnitHpp: hpp.effectiveHpp,
      hppKnown: hpp.hppKnown,
      quantity: qty,
      operatorId: op?.id,
      operatorName: op?.name,
      operatorSharePercent: item.operatorSharePercent,
    };
  }

  jual(lines: CartLine[], p: Partial<CheckoutPayload> & Pick<CheckoutPayload, 'paymentMethod'>) {
    const shift = this.s.shifts.find((x) => x.status === 'open');
    const total = lines.reduce((a, l) => a + l.unitPrice * l.quantity, 0) - (p.discountAmount || 0);
    const payload: CheckoutPayload = {
      lines,
      discountAmount: 0,
      walletId: this.wallet(p.paymentMethod === 'qris' ? 'qris' : p.paymentMethod === 'tunai' ? 'tunai' : 'bank'),
      amountPaid: total,
      cashierName: shift?.cashierName || 'Kasir',
      eventName: shift?.eventName || 'Toko',
      stockSource: shift?.stockSource || 'booth',
      ...p,
    };
    const sale = buildCheckoutSale(this.s, payload, { ...this.ctx(), invoiceNumber: `INV-${this.seq}` });
    this.commit((s) => applyCheckoutSale(s, sale, payload, this.ctx()));
    return sale;
  }

  /** Uang yang seharusnya ada di laci shift yang sedang buka. */
  laci(): number {
    const shift = this.s.shifts.find((x) => x.status === 'open')!;
    return shift.openingCash + netDrawerCashSince(this.s, shift.openedAt);
  }

  saldo(): Record<string, number> {
    const map: Record<string, number> = {};
    this.s.wallets.forEach((w) => (map[w.id] = w.openingBalance));
    this.s.cashLedger.forEach((e) => (map[e.walletId] = (map[e.walletId] ?? 0) + (e.direction === 'in' ? e.amount : -e.amount)));
    return map;
  }

  laporan() {
    return computeSakReportFor(this.s, this.saldo(), 'all', undefined, this.now);
  }

  stok(id: string) {
    const m = this.s.materials.find((x) => x.id === id)!;
    return m.stockBasecamp + m.stockBooth;
  }
}

const dekat = (actual: number, expected: number, tol: number, label: string) =>
  assert.ok(Math.abs(actual - expected) <= tol, `${label}: PeKa ${actual}, kunci ${expected}`);

// 3a. Mas Arif: kedai kopi dengan bazar, dua barista, mulai dari buku catatan.
function ceritaMasArif() {
  const u = new Usaha('Kedai Kopi Mas Arif');
  const kopi = u.bahan({ name: 'Biji kopi', purchaseUnit: 'kg', recipeUnit: 'gram', conversionFactor: 1000, packPrice: 180_000 });
  const susu = u.bahan({ name: 'Susu', purchaseUnit: 'liter', recipeUnit: 'ml', conversionFactor: 1000, packPrice: 20_000 });
  const cream = u.bahan({
    name: 'Susu cream',
    purchaseUnit: '-',
    recipeUnit: 'ml',
    conversionFactor: 1,
    madeFrom: [{ rawMaterialId: susu, amount: 1000 }],
    batchYield: 1000,
  });
  u.s = {
    ...u.s,
    operators: [
      { id: 'op-andi', name: 'Andi', role: 'barista', unitId: 'unit-utama' },
      { id: 'op-budi', name: 'Budi', role: 'barista', unitId: 'unit-utama' },
    ],
  };
  const ks = u.menu({ name: 'Kopi susu', kind: 'racikan_resep', sellingPrice: 18_000, operatorSharePercent: 10, ingredients: [{ rawMaterialId: kopi, amount: 18 }, { rawMaterialId: cream, amount: 150 }] });
  const am = u.menu({ name: 'Americano', kind: 'racikan_resep', sellingPrice: 15_000, operatorSharePercent: 10, ingredients: [{ rawMaterialId: kopi, amount: 18 }] });

  // Hari 1: buku catatan dimasukkan sebagai saldo awal, lalu Andi berjualan di kedai.
  const opening: OpeningPayload = {
    date: u.now,
    wallets: { [u.wallet('tunai')]: 1_200_000, [u.wallet('bank')]: 4_500_000 },
    materials: [
      { id: kopi, qty: 2000, packPrice: 180_000 },
      { id: susu, qty: 10_000, packPrice: 20_000 },
    ],
    goods: [],
    assets: [{ name: 'Mesin espresso', value: 5_250_000, lifeMonths: 36 }],
    receivables: [{ name: 'Kantor langganan', amount: 300_000 }],
    payables: [{ name: 'Pemasok biji', amount: 600_000 }],
    loan: 0,
  };
  u.commit((s) => applyOpeningBalances(s, opening, u.now, u.makeId), 'Saldo awal');
  u.commit((s) => applyPlannedEvent(s, { name: 'Kedai', kind: 'lokasi' }, u.ctx()));
  u.commit((s) => applyOpenShift(s, { cashierName: 'Andi', eventName: 'Kedai', openingCash: 1_200_000, stockSource: 'basecamp' }, u.ctx()));
  u.jual([u.baris(ks, 20, 'op-andi'), u.baris(am, 10, 'op-andi')], { paymentMethod: 'tunai' });
  u.hari(1, '21:00');
  const laci1 = u.laci();
  u.commit((s) => applyCloseShift(s, laci1, undefined, u.ctx()));

  // Hari 2: meracik 2 liter susu cream untuk bazar.
  u.hari(2, '20:00');
  const prod = applyProduction(u.s, { kind: 'material', id: cream, quantity: 2000, location: 'booth', by: 'Arif' }, u.now, u.makeId);
  assert.ok(prod.ok, prod.message);
  u.commit(() => prod.state);

  // Hari 3: bazar.
  u.hari(3, '08:00');
  u.commit((s) => applyPlannedEvent(s, { name: 'Bazar Alun-Alun', kind: 'acara' }, u.ctx()));
  u.commit((s) => applyOpenShift(s, { cashierName: 'Budi', eventName: 'Bazar Alun-Alun', openingCash: 0, stockSource: 'booth' }, u.ctx()));
  u.hari(3, '10:00');
  u.jual([u.baris(ks, 12, 'op-budi'), u.baris(am, 15, 'op-budi')], { paymentMethod: 'tunai' });
  u.hari(3, '12:00');
  u.commit((s) =>
    applyManualCashEntry(
      s,
      {
        direction: 'out',
        activity: 'operasi',
        category: 'perbaikan_alat',
        unitId: 'all',
        walletId: u.wallet('tunai'),
        amount: 45_000,
        description: 'Kabel sealer',
        recordedBy: 'Arif',
        eventName: 'Bazar Alun-Alun',
        unpaid: { creditorName: 'Toko Listrik' },
      },
      u.ctx()
    )
  );
  u.hari(3, '14:00');
  const kantor = u.jual([u.baris(ks, 10, 'op-andi')], {
    paymentMethod: 'transfer',
    isPreorder: true,
    dueAt: new Date(2026, 11, 11, 12).toISOString(),
    customerName: 'Kantor Sejahtera',
    eventName: 'Kedai',
    stockSource: 'basecamp',
  });
  u.hari(3, '20:00');
  const laci3 = u.laci();
  u.commit((s) => applyCloseShift(s, laci3 - 5_000, undefined, u.ctx()));

  // Hari 4: bayar utang pemasok dari rekening; kantor langganan melunasi ke rekening.
  u.hari(4);
  const utangBiji = u.s.payables.find((p) => p.creditorName === 'Pemasok biji')!;
  u.commit((s) => applySettlePayable(s, utangBiji.id, 600_000, u.wallet('bank'), u.ctx()));
  const piutang = (u.s.openingReceivables || [])[0];
  u.commit((s) => applySettleOpeningReceivable(s, piutang.id, 300_000, u.wallet('bank'), u.ctx()));

  // Hari 5: pesanan kantor dikirim; kabel datang dan dibayar tunai.
  u.hari(5);
  u.commit((s) => applyMarkDelivered(s, kantor.id, 'Andi', u.now, u.makeId));
  const kabel = u.s.payables.find((p) => p.creditorName === 'Toko Listrik')!;
  u.commit((s) => applySettlePayable(s, kabel.id, 45_000, u.wallet('tunai'), u.ctx()));

  // Hari 6: bagi hasil barista dan panitia bazar dibayar tunai.
  u.hari(6);
  u.commit((s) =>
    applyManualCashEntry(
      s,
      {
        direction: 'out',
        activity: 'operasi',
        category: 'bagi_hasil_anggota',
        unitId: 'all',
        walletId: u.wallet('tunai'),
        amount: 113_100,
        description: 'Bagi hasil Andi dan Budi',
        recordedBy: 'Arif',
      },
      u.ctx()
    )
  );
  u.commit((s) => applyEventPayout(s, 'Bazar Alun-Alun', u.wallet('tunai'), [{ name: 'Panitia', amount: 44_100 }], 'Arif', u.ctx()));
  u.hari(7, '20:00');
  return { u, kopi, susu, cream };
}

test('Mas Arif: penjualan, modal barang, dan bagi hasil sesuai kunci', () => {
  const { u } = ceritaMasArif();
  const r = u.laporan();
  assert.equal(r.netRevenue, 1_131_000, 'penjualan');
  dekat(r.soldItemsHpp, 343_080, 1, 'modal barang terjual');
  assert.equal(r.operatorShareExpense, 113_100, 'bagi hasil barista');
});

test('Mas Arif: uang, stok, utang, dan piutang akhir sesuai kunci', () => {
  const { u, kopi, susu, cream } = ceritaMasArif();
  const saldo = u.saldo();
  assert.equal(saldo[u.wallet('tunai')], 1_943_800, 'tunai');
  assert.equal(saldo[u.wallet('bank')], 4_380_000, 'rekening');
  assert.equal(u.stok(kopi), 794, 'kopi (gram)');
  // Pesanan kantor memakai sisa susu cream 200 ml lebih dulu (racikan dipakai sebelum bahan dasar),
  // jadi susu tersisa 3.700 ml dan susu cream habis. Nilainya sama dengan kunci: Rp74.000.
  assert.equal(u.stok(susu), 3_700, 'susu (ml)');
  assert.equal(u.stok(cream), 0, 'susu cream (ml)');
  assert.equal(u.s.payables.filter((p) => p.status === 'belum_lunas').length, 0, 'utang');
});

test('Mas Arif: laba bersih dan neraca sesuai kunci', () => {
  const { u } = ceritaMasArif();
  const r = u.laporan();
  // Kunci menghitung penyusutan 7 hari penuh; cerita berakhir Hari 7 pukul 20.00 (sekitar 6,5 hari).
  dekat(r.netProfit, 547_200, 3_000, 'laba bersih (penyusutan boleh beda sedikit)');
  const eq = checkEquity(u.s, u.saldo(), u.now);
  assert.ok(!eq || Math.abs(eq.difference) < 2, `neraca tidak seimbang: ${JSON.stringify(eq)}`);
});

test('Mas Arif: laba bazar tanpa pesanan kantor, dengan kabel yang belum dibayar', () => {
  const { u } = ceritaMasArif();
  const bazar = computeEventProfit(u.s, 'Bazar Alun-Alun');
  assert.equal(bazar.netRevenue, 441_000, 'penjualan bazar tanpa pesanan kantor');
  // Bagi hasil panitia yang sudah dicairkan dicatat terpisah (paidOut), bukan di profit.
  const sebelumPanitia = bazar.profit;
  // Kunci: Rp228.420 sebelum bagian panitia; kurang laci Rp5.000 boleh ikut dibebankan ke bazar.
  assert.ok([228_420, 223_420].includes(Math.round(sebelumPanitia)), `laba bazar sebelum panitia: ${Math.round(sebelumPanitia)}`);
});

// 3b. Bu Ratna: salon dengan member gratis, diskon rombongan, dan uang muka pengantin.
function ceritaBuRatna() {
  const u = new Usaha('Salon Bu Ratna');
  const krim = u.bahan({ name: 'Krim creambath', purchaseUnit: 'kg', recipeUnit: 'gram', conversionFactor: 1000, packPrice: 200_000 });
  u.s = {
    ...u.s,
    operators: [
      { id: 'op-rina', name: 'Rina', role: 'terapis', unitId: 'unit-utama' },
      { id: 'op-sinta', name: 'Sinta', role: 'terapis', unitId: 'unit-utama' },
      { id: 'op-maya', name: 'Maya', role: 'terapis', unitId: 'unit-utama' },
    ],
  };
  const potong = u.menu({ name: 'Potong rambut', kind: 'jasa_layanan', sellingPrice: 35_000, operatorSharePercent: 40, ingredients: [] });
  const cb = u.menu({ name: 'Creambath', kind: 'jasa_layanan', sellingPrice: 60_000, operatorSharePercent: 40, ingredients: [{ rawMaterialId: krim, amount: 50 }] });
  const wisuda = u.menu({ name: 'Rias wisuda', kind: 'jasa_layanan', sellingPrice: 150_000, operatorSharePercent: 40, ingredients: [] });

  // Hari 1: buku catatan dan promo. Uang muka pengantin Rp2.000.000 sudah ada di rekening,
  // dan dicatat sebagai uang muka pelanggan di Saldo Awal.
  const opening: OpeningPayload = {
    date: u.now,
    wallets: { [u.wallet('tunai')]: 800_000, [u.wallet('bank')]: 3_000_000 },
    materials: [{ id: krim, qty: 7500, packPrice: 200_000 }],
    goods: [],
    assets: [],
    receivables: [],
    payables: [{ name: 'Toko kosmetik', amount: 1_250_000 }],
    loan: 0,
    deposits: [{ name: 'Pengantin Sari', amount: 2_000_000 }],
  };
  u.commit((s) => applyOpeningBalances(s, opening, u.now, u.makeId), 'Saldo awal');
  u.commit((s) => applySavePromo(s, { name: 'Gratis Member', kind: 'persen', value: 100, itemIds: [cb], active: true }, u.ctx()));
  u.commit((s) => applySavePromo(s, { name: 'Wisuda Rombongan', kind: 'persen', value: 15, itemIds: [wisuda], active: true }, u.ctx()));
  u.commit((s) => applyOpenShift(s, { cashierName: 'Ratna', eventName: 'Salon', openingCash: 800_000, stockSource: 'basecamp' }, u.ctx()));

  // Hari 2: 6 potong rambut dan 4 creambath, tunai.
  u.hari(2);
  u.jual([u.baris(potong, 6, 'op-rina'), u.baris(cb, 4, 'op-sinta')], { paymentMethod: 'tunai' });

  // Hari 3: creambath gratis member; terapis tetap mendapat bagian dari harga normal. Beli krim dengan utang.
  u.hari(3);
  const memberPromo = u.s.promos!.find((p) => p.name === 'Gratis Member')!;
  const linesMember = [u.baris(cb, 1, 'op-sinta')];
  const disc = computeDiscount(linesMember, specFromPromo(memberPromo));
  u.jual(linesMember, { paymentMethod: 'tunai', discountAmount: disc.total, lineDiscounts: disc.perLine, discountLabel: memberPromo.name, promoId: memberPromo.id, amountPaid: 0 });
  u.commit((s) =>
    applyRestockMaterial(
      s,
      {
        rawMaterialId: krim,
        packCount: 4,
        pricePerPack: 200_000,
        destination: 'basecamp',
        paymentMode: 'tempo_utang',
        walletId: u.wallet('tunai'),
        supplierName: 'Toko kosmetik',
        recordedBy: 'Ratna',
      },
      u.ctx()
    )
  );


  // Hari 4: pesanan rias wisuda 5 orang minggu depan, diskon rombongan, uang muka Rp300.000 lewat transfer.
  u.hari(4);
  const wisudaPromo = u.s.promos!.find((p) => p.name === 'Wisuda Rombongan')!;
  const linesWisuda = [u.baris(wisuda, 5, 'op-maya')];
  const dw = computeDiscount(linesWisuda, specFromPromo(wisudaPromo));
  u.jual(linesWisuda, {
    paymentMethod: 'piutang_po',
    walletId: u.wallet('bank'),
    amountPaid: 300_000,
    isPreorder: true,
    dueAt: new Date(2026, 11, 15, 12).toISOString(),
    customerName: 'Rombongan wisuda',
    discountAmount: dw.total,
    lineDiscounts: dw.perLine,
    discountLabel: wisudaPromo.name,
    promoId: wisudaPromo.id,
  });

  // Hari 5: satu nota salah layanan dibatalkan lalu dicatat ulang; 5 potong dan 3 creambath.
  u.hari(5, '10:00');
  const salah = u.jual([u.baris(cb, 1, 'op-sinta')], { paymentMethod: 'tunai' });
  u.commit((s) => applyVoidSale(s, salah.id, 'Salah layanan, seharusnya potong rambut', 'Ratna', u.ctx()));
  u.hari(5, '11:00');
  u.jual([u.baris(potong, 5, 'op-rina'), u.baris(cb, 3, 'op-sinta')], { paymentMethod: 'tunai' });

  // Hari 7: bayar bagi hasil terapis tunai.
  u.hari(7, '18:00');
  u.commit((s) =>
    applyManualCashEntry(
      s,
      {
        direction: 'out',
        activity: 'operasi',
        category: 'bagi_hasil_anggota',
        unitId: 'all',
        walletId: u.wallet('tunai'),
        amount: 346_000,
        description: 'Bagi hasil Rina dan Sinta',
        recordedBy: 'Ratna',
      },
      u.ctx()
    )
  );
  return { u, krim };
}

test('Bu Ratna: penjualan, diskon member, modal krim, dan bagi hasil sesuai kunci', () => {
  const { u } = ceritaBuRatna();
  const r = u.laporan();
  assert.equal(r.grossRevenue, 865_000, 'penjualan kotor');
  assert.equal(r.totalDiscounts, 60_000, 'diskon member');
  assert.equal(r.netRevenue, 805_000, 'penjualan bersih');
  assert.equal(r.operatorShareExpense, 346_000, 'bagi hasil, termasuk creambath gratis dari harga normal');
  assert.equal(r.discountsByLabel.find((d) => d.label === 'Gratis Member')?.amount, 60_000, 'rincian promo');
});

test('Bu Ratna: nota yang dibatalkan meninggalkan jejak dan tidak dihitung', () => {
  const { u } = ceritaBuRatna();
  const batal = u.s.sales.filter((s) => s.voidedAt);
  assert.equal(batal.length, 1);
  assert.match(batal[0].voidReason || '', /Salah layanan/);
});

test('Bu Ratna: uang, krim, dan uang muka wisuda sesuai kunci', () => {
  const { u, krim } = ceritaBuRatna();
  const saldo = u.saldo();
  assert.equal(saldo[u.wallet('tunai')], 1_259_000, 'tunai');
  assert.equal(saldo[u.wallet('bank')], 3_300_000, 'rekening');
  assert.equal(u.stok(krim), 11_100, 'krim (gram)');
  const r = u.laporan();
  assert.equal(r.netRevenue, 805_000, 'rias wisuda belum menjadi penjualan');
});

test('Bu Ratna: laba Rp379.000 dan neraca seimbang', () => {
  const { u } = ceritaBuRatna();
  const r = u.laporan();
  dekat(r.netProfit, 379_000, 1, 'laba bersih');
  const eq = checkEquity(u.s, u.saldo(), u.now);
  assert.ok(!eq || Math.abs(eq.difference) < 2, `neraca tidak seimbang: ${JSON.stringify(eq)}`);
});

test('Bu Ratna: uang muka pengantin dari sebelum memakai PeKa tercatat sebagai titipan pelanggan', () => {
  // Kunci: titipan pelanggan Rp2.300.000 (pengantin Rp2.000.000 + uang muka wisuda Rp300.000).
  const { u } = ceritaBuRatna();
  assert.equal(u.laporan().customerDeposits, 2_300_000, 'titipan pelanggan di laporan');
});

test('Bu Ratna: rias pengantin dilunasi dari uang muka lama tanpa uang masuk baru', () => {
  const { u } = ceritaBuRatna();
  const pengantin = u.menu({ name: 'Rias pengantin', kind: 'jasa_layanan', sellingPrice: 3_000_000, operatorSharePercent: 0, ingredients: [] });
  u.hari(8);
  const before = u.saldo()[u.wallet('bank')];
  const sale = u.jual([u.baris(pengantin, 1)], { paymentMethod: 'piutang_po', amountPaid: 1_000_000, customerName: 'Pengantin Sari' });
  const dep = u.s.openingDeposits![0];
  u.commit((s) => applyUseOpeningDeposit(s, dep.id, sale.id, u.ctx()));
  const after = u.s.sales.find((x) => x.id === sale.id)!;
  assert.equal(after.remainingDebt, 0, 'nota lunas');
  assert.equal(u.s.openingDeposits![0].usedAmount, 2_000_000);
  assert.equal(u.saldo()[u.wallet('bank')] - before, 1_000_000, 'hanya pelunasan Rp1 juta yang masuk');
  const r = u.laporan();
  assert.equal(r.customerDeposits, 300_000, 'tinggal uang muka wisuda');
  assert.equal(r.totalReceivablesPo, 0, 'tidak ada piutang tersisa');
  const eq = checkEquity(u.s, u.saldo(), u.now)!;
  assert.ok(Math.abs(eq.difference) < 2, `neraca tidak seimbang: ${JSON.stringify(eq)}`);
});

test('utang biaya hanya untuk biaya usaha; bagi hasil petugas tidak menjadi utang tanpa biaya', () => {
  const u = new Usaha('Uji utang biaya');
  u.commit((s) =>
    applyManualCashEntry(
      s,
      {
        direction: 'out',
        activity: 'operasi',
        category: 'bagi_hasil_anggota',
        unitId: 'all',
        walletId: u.wallet('tunai'),
        amount: 50_000,
        description: 'Bagi hasil',
        recordedBy: 'Uji',
        unpaid: { creditorName: 'Petugas' },
      },
      u.ctx()
    )
  );
  assert.equal(u.s.payables.length, 0, 'tidak menjadi utang');
  assert.equal(u.s.cashLedger.length, 1, 'dicatat sebagai uang keluar biasa');
});

/** Saldo awal kosong, supaya rumus modal bisa diperiksa. */
const kosong = (u: Usaha): OpeningPayload => ({
  date: u.now,
  wallets: { [u.wallet('bank')]: 1_000_000 },
  materials: [],
  goods: [],
  assets: [],
  receivables: [],
  payables: [],
  loan: 0,
});

/** Rumus modal harus bisa diperiksa dan cocok. */
const neracaCocok = (u: Usaha, tol = 2) => {
  const eq = checkEquity(u.s, u.saldo(), u.now);
  assert.ok(eq, 'saldo awal belum diisi');
  assert.ok(Math.abs(eq.difference) < tol, `neraca tidak seimbang: ${JSON.stringify(eq)}`);
};

// Temuan Dimas: barang jadi yang tumpah harus mengurangi laba sebesar modalnya.
function usahaKopiLiteran() {
  const u = new Usaha('Kopi Literan Dimas');
  u.commit((s) => applyOpeningBalances(s, kosong(u), u.now, u.makeId), 'Saldo awal');
  const kopi = u.menu({ name: 'Kopi susu literan', kind: 'barang_jadi', sellingPrice: 45_000, operatorSharePercent: 0, ingredients: [] });
  u.commit((s) =>
    applyRestockGood(
      s,
      { itemId: kopi, quantity: 8, pricePerUnit: 31_250, paymentMode: 'lunas_kas', walletId: u.wallet('bank'), supplierName: '', recordedBy: 'Uji' },
      u.now,
      u.makeId
    )
  );
  return { u, kopi };
}

test('Dimas: stok barang jadi dikurangi lewat Ubah Produk dihitung sebagai kerugian, neraca tetap cocok', () => {
  const { u, kopi } = usahaKopiLiteran();
  const item = u.s.catalog.find((c) => c.id === kopi)!;
  u.commit(
    (s) => applySaveMenuItem(s, { ...item, finishedStock: 7, manualHpp: item.manualHpp, ingredients: [] }, kopi, u.ctx()),
    'Stok diubah lewat Ubah Produk'
  );
  const r = u.laporan();
  assert.equal(r.wasteMaterialCost, 31_250, 'satu liter tumpah = modal Rp31.250');
  assert.equal(r.netProfit, -31_250);
  neracaCocok(u);
});

test('Dimas: barang jadi tumpah dicatat lewat Catat rusak, hasilnya sama', () => {
  const { u, kopi } = usahaKopiLiteran();
  let res: { ok: boolean; message: string } = { ok: false, message: '' };
  u.commit((s) => {
    const out = applyLeftoverWaste(s, { kind: 'item', id: kopi, qty: 1, reason: 'Tumpah', by: 'Uji' }, u.ctx());
    res = out;
    return out.state;
  });
  assert.equal(res.ok, true, res.message);
  assert.equal(u.s.catalog.find((c) => c.id === kopi)!.finishedStock, 7);
  assert.equal(u.laporan().wasteMaterialCost, 31_250);
  neracaCocok(u);
});

test('pesanan dibayar tunai dengan kembalian: uang muka sama dengan uang yang masuk', () => {
  const { u, kopi } = usahaKopiLiteran();
  u.hari(2);
  u.jual([u.baris(kopi, 2)], { paymentMethod: 'tunai', amountPaid: 100_000, isPreorder: true, dueAt: u.now });
  const r = u.laporan();
  assert.equal(r.customerDeposits, 90_000, 'uang muka 2 x Rp45.000, tanpa kembalian Rp10.000');
  neracaCocok(u);
});

// Temuan C4: jalan lain yang membuat rumus modal tidak cocok.
test('saldo awal dengan modal barang dan harga bahan dikosongkan memakai modal yang sudah tercatat', () => {
  const u = new Usaha('Uji modal kosong');
  const tepung = u.bahan({ name: 'Tepung', purchaseUnit: 'kg', recipeUnit: 'gram', conversionFactor: 1000, packPrice: 12_000 });
  const air = u.menu({ name: 'Air mineral', kind: 'barang_jadi', sellingPrice: 4_000, operatorSharePercent: 0, ingredients: [], manualHpp: 2_500 });
  const p = { ...kosong(u), materials: [{ id: tepung, qty: 5000, packPrice: 0 }], goods: [{ id: air, qty: 10, unitCost: 0 }] };
  u.commit((s) => applyOpeningBalances(s, p, u.now, u.makeId), 'Saldo awal');
  assert.equal(u.s.openingBalances!.equity, 1_000_000 + 60_000 + 25_000, 'modal awal ikut menghitung stok');
  neracaCocok(u);
});

test('belanja barang jadi saat stok minus: rumus modal tetap cocok', () => {
  const { u, kopi } = usahaKopiLiteran();
  u.hari(2);
  u.jual([u.baris(kopi, 10)], { paymentMethod: 'tunai' });
  assert.equal(u.s.catalog.find((c) => c.id === kopi)!.finishedStock, -2, 'terjual lebih dulu dari stok');
  u.commit((s) =>
    applyRestockGood(
      s,
      { itemId: kopi, quantity: 20, pricePerUnit: 35_000, paymentMode: 'lunas_kas', walletId: u.wallet('bank'), supplierName: '', recordedBy: 'Uji' },
      u.now,
      u.makeId
    )
  );
  // Modal per barang disimpan dalam rupiah bulat, jadi boleh selisih beberapa rupiah karena pembulatan.
  // Sebelum diperbaiki selisihnya Rp7.500.
  neracaCocok(u, 20);
});

test('belanja bahan saat stok minus: rumus modal tetap cocok', () => {
  const u = new Usaha('Uji bahan minus');
  const gula = u.bahan({ name: 'Gula', purchaseUnit: 'kg', recipeUnit: 'gram', conversionFactor: 1000, packPrice: 15_000 });
  const teh = u.menu({ name: 'Es teh', kind: 'racikan_resep', sellingPrice: 5_000, operatorSharePercent: 0, ingredients: [{ rawMaterialId: gula, amount: 50 }] });
  u.commit((s) => applyOpeningBalances(s, { ...kosong(u), materials: [{ id: gula, qty: 500, packPrice: 15_000 }] }, u.now, u.makeId), 'Saldo awal');
  u.hari(2);
  u.jual([u.baris(teh, 15)], { paymentMethod: 'tunai' });
  assert.ok(u.stok(gula) < 0, 'gula minus');
  u.commit((s) =>
    applyRestockMaterial(
      s,
      { rawMaterialId: gula, packCount: 2, pricePerPack: 18_000, destination: 'basecamp', paymentMode: 'lunas_kas', walletId: u.wallet('bank'), supplierName: 'Toko', recordedBy: 'Uji' },
      u.ctx()
    )
  );
  neracaCocok(u);
});

// Temuan ringan C8.
test('biaya belum dibayar untuk 12 bulan dibebankan rata, utangnya tetap penuh', () => {
  const u = new Usaha('Uji sewa utang');
  u.commit((s) => applyOpeningBalances(s, kosong(u), u.now, u.makeId), 'Saldo awal');
  u.commit((s) =>
    applyManualCashEntry(
      s,
      {
        direction: 'out',
        activity: 'operasi',
        category: 'sewa_dan_bazar',
        unitId: 'all',
        walletId: u.wallet('bank'),
        amount: 12_000_000,
        description: 'Sewa ruko setahun',
        recordedBy: 'Uji',
        coversMonths: 12,
        unpaid: { creditorName: 'Pemilik ruko' },
      },
      u.ctx()
    )
  );
  u.hari(31);
  const r = u.laporan();
  assert.ok(r.operatingExpenses > 900_000 && r.operatingExpenses < 1_100_000, `beban sekitar Rp1 juta, dapat ${r.operatingExpenses}`);
  assert.equal(r.totalPayablesSupplier, 12_000_000, 'utang tetap penuh');
  neracaCocok(u);
});

test('laba acara tidak membedakan huruf besar kecil dan spasi pada nama acara', () => {
  const { u, kopi } = usahaKopiLiteran();
  u.commit((s) => applyPlannedEvent(s, { name: 'Bazar Ramadan', kind: 'acara' }, u.ctx()));
  u.commit((s) => applyOpenShift(s, { cashierName: 'Dimas', eventName: 'bazar  ramadan', openingCash: 0, stockSource: 'basecamp' }, u.ctx()));
  u.hari(2);
  u.jual([u.baris(kopi, 2)], { paymentMethod: 'tunai' });
  assert.equal(computeEventProfit(u.s, 'Bazar Ramadan').salesCount, 1);
});

test('uang yang dikembalikan karena nota batal dipisah dari belanja di arus kas', () => {
  const { u, kopi } = usahaKopiLiteran();
  u.hari(2);
  const sale = u.jual([u.baris(kopi, 1)], { paymentMethod: 'tunai' });
  u.commit((s) => applyVoidSale(s, sale.id, 'Salah catat', 'Uji', u.ctx()));
  const r = u.laporan();
  assert.equal(r.customerRefunds, 45_000);
  assert.equal(r.cashOutOperating - r.customerRefunds, 250_000, 'belanja 8 liter saja');
});

// Temuan D1: uang muka pesanan bisa lewat Tunai, QRIS, atau Transfer, bukan hanya Bayar Nanti.
for (const metode of ['tunai', 'qris', 'transfer'] as const) {
  test(`pesanan dengan uang muka lewat ${metode}: sisa menjadi tagihan, neraca cocok`, () => {
    const { u, kopi } = usahaKopiLiteran();
    u.hari(2);
    const dompet = u.wallet(metode === 'transfer' ? 'bank' : metode);
    const awal = u.saldo()[dompet];
    const sale = u.jual([u.baris(kopi, 6)], { paymentMethod: metode, amountPaid: 100_000, isPreorder: true, dueAt: u.now, customerName: 'Bu Sri' });
    assert.equal(sale.remainingDebt, 170_000, 'sisa 6 x Rp45.000 dikurangi uang muka');
    assert.equal(sale.changeAmount, 0);
    assert.equal(u.saldo()[dompet] - awal, 100_000, 'hanya uang muka yang masuk');
    assert.equal(u.laporan().customerDeposits, 100_000);
    neracaCocok(u);
    u.hari(3);
    u.commit((s) => applyMarkDelivered(s, sale.id, 'Dimas', u.now, u.makeId));
    const r = u.laporan();
    assert.equal(r.customerDeposits, 0);
    assert.equal(r.totalReceivablesPo, 170_000, 'sisanya menjadi piutang setelah diserahkan');
    neracaCocok(u);
  });
}

test('pesanan dibayar penuh lewat QRIS tetap lunas', () => {
  const { u, kopi } = usahaKopiLiteran();
  u.hari(2);
  const sale = u.jual([u.baris(kopi, 2)], { paymentMethod: 'qris', isPreorder: true, dueAt: u.now, customerName: 'Bu Sri' });
  assert.equal(sale.remainingDebt, 0);
  assert.equal(sale.paymentStatus, 'lunas');
});

// Satuan bertingkat: belanja per dus untuk bahan bersatuan botol, harga per botol ikut benar.
test('belanja dalam kemasan baru menambah stok sesuai isi, dan modal per satuan dasar benar', () => {
  const u = new Usaha('Uji kemasan');
  const air = u.bahan({ name: 'Air mineral', purchaseUnit: 'botol', recipeUnit: 'botol', conversionFactor: 1, packPrice: 3_000 });
  u.commit((s) => applyAddPackUnit(s, air, { name: 'dus', factor: 24 }));
  u.commit((s) =>
    applyRestockMaterial(
      s,
      { rawMaterialId: air, packCount: 2, pricePerPack: 60_000, destination: 'basecamp', paymentMode: 'lunas_kas', walletId: u.wallet('bank'), supplierName: 'Agen', recordedBy: 'Uji', unit: { name: 'dus', factor: 24 } },
      u.ctx()
    )
  );
  const m = u.s.materials.find((x) => x.id === air)!;
  assert.equal(u.stok(air), 48);
  assert.equal(m.costPerRecipeUnit, 2_500, 'Rp60.000 per dus isi 24 = Rp2.500 per botol');
  assert.equal(m.lastPurchasePackPrice, 2_500, 'harga beli terakhir tetap per satuan beli lama (botol)');
  assert.match(u.s.cashLedger[0].description, /Belanja 2 dus Air mineral/);
});

// Satuan jual: laundry per kg dengan jumlah pecahan memotong deterjen sesuai berat.
test('laundry 2,5 kg memotong deterjen 30 ml per kg, dan bagi hasil ikut jumlahnya', () => {
  const u = new Usaha('Uji laundry');
  const deterjen = u.bahan({ name: 'Deterjen', purchaseUnit: 'liter', recipeUnit: 'ml', conversionFactor: 1000, packPrice: 20_000 });
  u.commit((s) =>
    applyRestockMaterial(s, { rawMaterialId: deterjen, packCount: 2, pricePerPack: 20_000, destination: 'booth', paymentMode: 'lunas_kas', walletId: u.wallet('bank'), supplierName: 'Toko', recordedBy: 'Uji' }, u.ctx())
  );
  const cuci = u.menu({ name: 'Cuci setrika', kind: 'jasa_layanan', unitLabel: 'kg', sellingPrice: 7_000, operatorSharePercent: 20, ingredients: [{ rawMaterialId: deterjen, amount: 30 }] });
  u.commit((s) => applyOpenShift(s, { cashierName: 'Uji', eventName: 'Toko', openingCash: 0, stockSource: 'booth' }, u.ctx()));
  const sale = u.jual([u.baris(cuci, 2.5)], { paymentMethod: 'tunai' });
  assert.equal(sale.totalAmount, 17_500);
  assert.equal(u.stok(deterjen), 2000 - 75, '30 ml x 2,5 kg');
  assert.equal(sale.lines[0].operatorShareAmount, 3_500);
});

// Harga per kemasan: jual 1 dus isi 24 memotong 24 botol dan modalnya 24 x modal per botol.
test('menjual barang jadi per dus memotong stok sesuai isi dan modalnya benar', () => {
  const { u, kopi } = usahaKopiLiteran();
  u.hari(2);
  const line = { ...u.baris(kopi, 1), unitPrice: 160_000, unitLabel: 'pak', effectiveUnitHpp: 31_250 * 4, packName: 'pak', packContains: 4 };
  const sale = u.jual([line], { paymentMethod: 'tunai' });
  assert.equal(u.s.catalog.find((c) => c.id === kopi)!.finishedStock, 4, '8 liter dikurangi 1 pak isi 4');
  assert.equal(sale.totalAmount, 160_000);
  assert.equal(sale.lines[0].totalHpp, 125_000);
  u.commit((s) => applyVoidSale(s, sale.id, 'Uji batal', 'Uji', u.ctx()));
  assert.equal(u.s.catalog.find((c) => c.id === kopi)!.finishedStock, 8, 'batal mengembalikan 4');
  neracaCocok(u);
});

import { newShortages } from '../src/utils/ledgerOps';

test('stok yang baru menjadi minus karena nota dikenali sekali', () => {
  const { u, kopi } = usahaKopiLiteran();
  u.hari(2);
  const sepuluh = [{ ...u.baris(kopi, 10), subtotal: 0, totalHpp: 0, operatorShareAmount: 0 }];
  assert.deepEqual(newShortages(u.s, sepuluh, 'booth'), ['Kopi susu literan'], 'stok 8, jual 10');
  const dua = [{ ...u.baris(kopi, 2), subtotal: 0, totalHpp: 0, operatorShareAmount: 0 }];
  assert.deepEqual(newShortages(u.s, dua, 'booth'), [], 'masih cukup');
  u.jual([u.baris(kopi, 10)], { paymentMethod: 'tunai' });
  assert.deepEqual(newShortages(u.s, dua, 'booth'), [], 'sudah minus sebelumnya: tidak diberitahukan lagi');
});

test('penjualan yang lupa dicatat masuk laporan tanggal kejadian, di luar laci shift', () => {
  const { u, kopi } = usahaKopiLiteran();
  u.hari(3, '09:00');
  u.commit((s) => applyOpenShift(s, { cashierName: 'Dimas', eventName: 'Toko', openingCash: 0, stockSource: 'booth' }, u.ctx()));
  const kemarin = new Date(2026, 11, 8, 12).toISOString();
  const payload: CheckoutPayload = {
    lines: [u.baris(kopi, 1)], discountAmount: 0, paymentMethod: 'tunai', walletId: u.wallet('tunai'), amountPaid: 45_000,
    cashierName: 'Dimas', eventName: 'Toko', stockSource: 'booth', occurredAt: kemarin,
  };
  const { sale, ctx } = prepareCheckout(u.s, payload, { recordedNow: u.now, makeId: u.makeId, invoiceNumber: 'INV-MUNDUR' });
  u.commit((s) => applyCheckoutSale(s, sale, payload, ctx));
  assert.equal(sale.createdAt, kemarin);
  assert.equal(sale.recordedAt, u.now);
  assert.equal(sale.shiftId, undefined, 'tidak masuk shift yang sedang buka');
  assert.equal(u.laci(), 0, 'uang kemarin tidak dihitung di laci shift sekarang');
  const day = (d: number) => ({ from: new Date(2026, 11, d).toISOString(), to: new Date(2026, 11, d, 23, 59).toISOString() });
  assert.equal(computeSakReportFor(u.s, u.saldo(), 'all', day(8), u.now).netRevenue, 45_000, 'masuk laporan kemarin');
  assert.equal(computeSakReportFor(u.s, u.saldo(), 'all', day(9), u.now).netRevenue, 0, 'bukan laporan hari ini');
  neracaCocok(u);
});

test('belanja bahan harian tanpa catat stok mengurangi laba hari itu, bukan biaya lain bulanan', () => {
  const u = new Usaha('Uji belanja pasar');
  u.commit((s) => applyOpeningBalances(s, kosong(u), u.now, u.makeId), 'Saldo awal');
  u.commit((s) =>
    applyManualCashEntry(s, { direction: 'out', activity: 'operasi', category: 'belanja_harian', unitId: 'all', walletId: u.wallet('bank'), amount: 150_000, description: 'Belanja pasar', recordedBy: 'Uji' }, u.ctx())
  );
  const r = u.laporan();
  assert.equal(r.operatingExpenses, 150_000);
  assert.equal(r.netProfit, -150_000);
  neracaCocok(u);
});

test('belanja dengan uang pribadi: modal bertambah, saldo laci tidak berubah, neraca cocok', () => {
  const u = new Usaha('Uji uang pribadi');
  u.commit((s) => applyOpeningBalances(s, kosong(u), u.now, u.makeId), 'Saldo awal');
  const gula = u.bahan({ name: 'Gula', purchaseUnit: 'kg', recipeUnit: 'gram', conversionFactor: 1000, packPrice: 15_000 });
  const tunai = u.wallet('tunai');
  const sebelum = u.saldo()[tunai] || 0;
  u.commit((s) => applyManualCashEntry(s, { direction: 'in', activity: 'pendanaan', category: 'modal_dan_hibah', unitId: 'all', walletId: tunai, amount: 30_000, description: 'Uang pribadi untuk belanja Gula', recordedBy: 'Uji' }, u.ctx()));
  u.commit((s) => applyRestockMaterial(s, { rawMaterialId: gula, packCount: 2, pricePerPack: 15_000, destination: 'basecamp', paymentMode: 'lunas_kas', walletId: tunai, supplierName: 'Pasar', recordedBy: 'Uji' }, u.ctx()));
  assert.equal(u.saldo()[tunai] || 0, sebelum);
  const eq = checkEquity(u.s, u.saldo(), u.now)!;
  assert.equal(eq.ownerIn, 30_000);
  neracaCocok(u);
});

import { estimatePortions } from '../src/utils/ledgerOps';
import { createDemoState } from '../src/data/demoScenarios';

test('perkiraan porsi: di outlet dari gudang dan toko, di acara hanya dari stan', () => {
  const u = new Usaha('Uji perkiraan');
  const susu = u.bahan({ name: 'Susu', purchaseUnit: 'liter', recipeUnit: 'ml', conversionFactor: 1000, packPrice: 20_000 });
  u.commit((s) => applyRestockMaterial(s, { rawMaterialId: susu, packCount: 1, pricePerPack: 20_000, destination: 'basecamp', paymentMode: 'lunas_kas', walletId: u.wallet('bank'), supplierName: 'Toko', recordedBy: 'Uji' }, u.ctx()));
  u.commit((s) => applyRestockMaterial(s, { rawMaterialId: susu, packCount: 0.3, pricePerPack: 20_000, destination: 'booth', paymentMode: 'lunas_kas', walletId: u.wallet('bank'), supplierName: 'Toko', recordedBy: 'Uji' }, u.ctx()));
  const kopi = u.menu({ name: 'Kopi susu', kind: 'racikan_resep', sellingPrice: 18_000, operatorSharePercent: 0, ingredients: [{ rawMaterialId: susu, amount: 150 }] });
  assert.deepEqual(estimatePortions(u.s, kopi, 'booth'), { count: 8, limiting: ['Susu'] }, '1.300 ml / 150 ml');
  assert.equal(estimatePortions(u.s, kopi, 'booth', { strictSource: true })!.count, 2, 'di stan hanya 300 ml');

  // Jual 3 gelas di acara: stan jadi minus, gudang tidak tersentuh.
  u.commit((s) => applyOpenShift(s, { cashierName: 'Uji', eventName: 'Bazar', openingCash: 0, stockSource: 'booth' }, u.ctx()));
  u.jual([u.baris(kopi, 3)], { paymentMethod: 'tunai', eventName: 'Bazar', stockSource: 'booth', strictSource: true });
  const m = u.s.materials.find((x) => x.id === susu)!;
  assert.equal(m.stockBooth, -150);
  assert.equal(m.stockBasecamp, 1000);
});

test('perkiraan porsi data contoh kedai kopi memakai bahan dasar espresso', () => {
  const s = createDemoState('produk');
  const kopsuren = s.catalog.find((c) => c.name.startsWith('Kopsuren (Kopi'))!;
  const e = estimatePortions(s, kopsuren.id, 'booth')!;
  assert.ok(e.count > 0, `espresso kosong dipecah ke biji kopi, dapat ${e.count}`);
  assert.ok(e.limiting.length > 0);
});

// Pilihan Produk dan Biaya Lain: tidak boleh mengubah harga, stok, modal, atau neraca secara diam-diam.
test('permintaan cepat tidak mengubah harga, stok bahan, dan modal', () => {
  const u = new Usaha('Uji permintaan');
  u.commit((s) => applyOpeningBalances(s, kosong(u), u.now, u.makeId), 'Saldo awal');
  const gula = u.bahan({ name: 'Gula', purchaseUnit: 'kg', recipeUnit: 'gram', conversionFactor: 1000, packPrice: 15_000 });
  u.commit((s) => applyRestockMaterial(s, { rawMaterialId: gula, packCount: 1, pricePerPack: 15_000, destination: 'booth', paymentMode: 'lunas_kas', walletId: u.wallet('bank'), supplierName: 'Toko', recordedBy: 'Uji' }, u.ctx()));
  const teh = u.menu({
    name: 'Es teh', kind: 'racikan_resep', sellingPrice: 5_000, operatorSharePercent: 0, ingredients: [{ rawMaterialId: gula, amount: 20 }],
    optionGroups: [{ id: 'permintaan', name: 'Permintaan', multi: true, required: false, options: [{ id: 'o1', name: 'Kurang gula', priceDelta: 999 }, { id: 'o2', name: ' ', priceDelta: 0 }] }],
  });
  const item = u.s.catalog.find((c) => c.id === teh)!;
  assert.deepEqual(item.optionGroups![0].options.map((o) => [o.name, o.priceDelta]), [['Kurang gula', 0]], 'harga pilihan dipaksa 0, pilihan kosong dibuang');
  const polos = u.jual([u.baris(teh, 2)], { paymentMethod: 'tunai' });
  const stokPolos = u.stok(gula);
  const pakai = u.jual([{ ...u.baris(teh, 2), options: [{ group: 'Permintaan', name: 'Kurang gula', priceDelta: 0 }] }], { paymentMethod: 'tunai' });
  assert.equal(pakai.totalAmount, polos.totalAmount);
  assert.equal(pakai.totalHpp, polos.totalHpp);
  assert.equal(stokPolos - u.stok(gula), 40, 'bahan terpotong sama seperti tanpa permintaan');
  assert.equal(pakai.lines[0].options![0].name, 'Kurang gula', 'tersimpan di nota');
  neracaCocok(u);
});

test('biaya lain tercatat sebagai pendapatan jasa tanpa stok dan tanpa modal, bagi hasil sesuai pilihan', () => {
  const u = new Usaha('Uji ongkos');
  u.commit((s) => applyOpeningBalances(s, kosong(u), u.now, u.makeId), 'Saldo awal');
  const ongkos = u.menu({ name: 'Ongkos jalan', kind: 'jasa_layanan', unitLabel: 'kali', sellingPrice: 10_000, operatorSharePercent: 100, ingredients: [], feeItem: true });
  assert.equal(u.s.catalog.find((c) => c.id === ongkos)!.feeItem, true);
  const sale = u.jual([u.baris(ongkos, 1)], { paymentMethod: 'tunai' });
  assert.equal(sale.totalAmount, 10_000);
  assert.equal(sale.totalHpp, 0);
  assert.equal(sale.lines[0].operatorShareAmount, 10_000, 'ongkos jalan untuk terapis');
  assert.equal(u.s.stockMutations.filter((m) => m.referenceId === sale.id).length, 0, 'tidak ada mutasi stok');
  neracaCocok(u);
});

test('dua baris produk yang sama dengan permintaan berbeda: stok, modal, dan struk benar', () => {
  const u = new Usaha('Uji dua baris');
  u.commit((s) => applyOpeningBalances(s, kosong(u), u.now, u.makeId), 'Saldo awal');
  const gula = u.bahan({ name: 'Gula', purchaseUnit: 'kg', recipeUnit: 'gram', conversionFactor: 1000, packPrice: 15_000 });
  u.commit((s) => applyRestockMaterial(s, { rawMaterialId: gula, packCount: 1, pricePerPack: 15_000, destination: 'booth', paymentMode: 'lunas_kas', walletId: u.wallet('bank'), supplierName: 'Toko', recordedBy: 'Uji' }, u.ctx()));
  const teh = u.menu({ name: 'Es teh', kind: 'racikan_resep', sellingPrice: 5_000, operatorSharePercent: 0, ingredients: [{ rawMaterialId: gula, amount: 20 }] });
  const sale = u.jual(
    [
      { ...u.baris(teh, 2), lineKey: 'a' },
      { ...u.baris(teh, 1), lineKey: 'b', options: [{ group: 'Permintaan', name: 'Kurang gula', priceDelta: 0 }], itemDiscount: { kind: 'rupiah', value: 1_000 } },
    ],
    { paymentMethod: 'tunai', discountAmount: 1_000, lineDiscounts: [0, 1_000] }
  );
  assert.equal(sale.totalAmount, 14_000);
  assert.equal(1000 - u.stok(gula), 60, '3 gelas x 20 gram');
  assert.equal(sale.lines.length, 2);
  neracaCocok(u);
});

// Pilihan Produk lengkap: harga, bahan, modal, dan neraca.
import { priceCart } from '../src/utils/cartPricing';
import { defaultOptions } from '../src/utils/cartLines';

function kedaiPilihan() {
  const u = new Usaha('Uji pilihan');
  u.commit((s) => applyOpeningBalances(s, kosong(u), u.now, u.makeId), 'Saldo awal');
  const susu = u.bahan({ name: 'Susu UHT', purchaseUnit: 'liter', recipeUnit: 'ml', conversionFactor: 1000, packPrice: 20_000 });
  const oat = u.bahan({ name: 'Susu oat', purchaseUnit: 'liter', recipeUnit: 'ml', conversionFactor: 1000, packPrice: 60_000 });
  const kopi = u.bahan({ name: 'Biji kopi', purchaseUnit: 'kg', recipeUnit: 'gram', conversionFactor: 1000, packPrice: 200_000 });
  for (const [id, n, price] of [[susu, 2, 20_000], [oat, 1, 60_000], [kopi, 1, 200_000]] as const) {
    u.commit((s) => applyRestockMaterial(s, { rawMaterialId: id, packCount: n, pricePerPack: price, destination: 'booth', paymentMode: 'lunas_kas', walletId: u.wallet('bank'), supplierName: 'Toko', recordedBy: 'Uji' }, u.ctx()));
  }
  const ks = u.menu({
    name: 'Kopi susu', kind: 'racikan_resep', sellingPrice: 18_000, operatorSharePercent: 10,
    ingredients: [{ rawMaterialId: susu, amount: 150 }, { rawMaterialId: kopi, amount: 18 }],
    optionGroups: [
      { id: 'ukuran', name: 'Ukuran', multi: false, required: true, options: [
        { id: 'sd', name: 'Sedang', priceDelta: 0 },
        { id: 'bs', name: 'Besar', priceDelta: 5_000, materials: [{ rawMaterialId: susu, amount: 50 }] },
      ] },
      { id: 'tambahan', name: 'Tambahan', multi: true, required: false, options: [
        { id: 'xs', name: 'Extra shot', priceDelta: 5_000, materials: [{ rawMaterialId: kopi, amount: 18 }] },
        { id: 'oat', name: 'Susu oat', priceDelta: 7_000, materials: [{ rawMaterialId: susu, amount: -150 }, { rawMaterialId: oat, amount: 150 }] },
      ] },
    ],
  });
  return { u, susu, oat, kopi, ks };
}

test('pilihan wajib memakai bawaan, dan harga pilihan disimpan dari katalog', () => {
  const { u, ks } = kedaiPilihan();
  const item = u.s.catalog.find((c) => c.id === ks)!;
  assert.deepEqual(defaultOptions(item).map((o) => o.name), ['Sedang']);
  assert.equal(item.optionGroups!.find((g) => g.id === 'ukuran')!.options[1].priceDelta, 5_000, 'harga pilihan tidak dipaksa nol');
});

test('kopi susu besar, extra shot, susu oat: harga, stok, modal, dan neraca benar', () => {
  const { u, susu, oat, kopi, ks } = kedaiPilihan();
  const opt = (group: string, name: string) => ({ group, name, priceDelta: 0 });
  const raw = [{ ...u.baris(ks, 2), options: [opt('Ukuran', 'Besar'), opt('Tambahan', 'Extra shot'), opt('Tambahan', 'Susu oat')] }];
  const lines = priceCart(raw, u.s.catalog).lines;
  assert.equal(lines[0].unitPrice, 18_000 + 5_000 + 5_000 + 7_000);
  const sebelum = { susu: u.stok(susu), oat: u.stok(oat), kopi: u.stok(kopi) };
  const sale = u.jual(lines, { paymentMethod: 'tunai' });
  assert.equal(sale.totalAmount, 70_000);
  // Per gelas: susu 150 + 50 (besar) - 150 (oat) = 50 ml; oat 150 ml; kopi 18 + 18 = 36 gram.
  assert.equal(sebelum.susu - u.stok(susu), 100);
  assert.equal(sebelum.oat - u.stok(oat), 300);
  assert.equal(sebelum.kopi - u.stok(kopi), 72);
  // Modal = 100 ml x Rp20 + 300 ml x Rp60 + 72 g x Rp200.
  assert.equal(u.s.sales[0].totalHpp, 2_000 + 18_000 + 14_400, 'tersimpan di nota');
  assert.equal(sale.lines[0].operatorShareAmount, 7_000, 'bagi hasil 10% dari harga akhir');
  neracaCocok(u);
});

test('bahan pilihan pada produk tanpa resep tetap menambah modal', () => {
  const { u, susu } = kedaiPilihan();
  const botol = u.menu({
    name: 'Kopi botol', kind: 'barang_jadi', sellingPrice: 25_000, operatorSharePercent: 0, ingredients: [],
    optionGroups: [{ id: 't', name: 'Tambahan', multi: true, required: false, options: [{ id: 'm', name: 'Susu ekstra', priceDelta: 3_000, materials: [{ rawMaterialId: susu, amount: 100 }] }] }],
  });
  u.commit((s) => applyRestockGood(s, { itemId: botol, quantity: 5, pricePerUnit: 10_000, paymentMode: 'lunas_kas', walletId: u.wallet('bank'), supplierName: '', recordedBy: 'Uji' }, u.now, u.makeId));
  const lines = priceCart([{ ...u.baris(botol, 1), options: [{ group: 'Tambahan', name: 'Susu ekstra', priceDelta: 0 }] }], u.s.catalog).lines;
  const sale = u.jual(lines, { paymentMethod: 'tunai' });
  assert.equal(sale.totalAmount, 28_000);
  assert.equal(u.s.sales[0].totalHpp, 10_000 + 2_000, 'modal botol + 100 ml susu');
  neracaCocok(u);
});

test('pesanan dengan pilihan: bahan dan modal dihitung saat diserahkan', () => {
  const { u, kopi, ks } = kedaiPilihan();
  const lines = priceCart([{ ...u.baris(ks, 1), options: [{ group: 'Ukuran', name: 'Sedang', priceDelta: 0 }, { group: 'Tambahan', name: 'Extra shot', priceDelta: 0 }] }], u.s.catalog).lines;
  const sale = u.jual(lines, { paymentMethod: 'tunai', isPreorder: true, dueAt: u.now, customerName: 'Bu Sri' });
  const sebelum = u.stok(kopi);
  u.hari(2);
  u.commit((s) => applyMarkDelivered(s, sale.id, 'Uji', u.now, u.makeId));
  assert.equal(sebelum - u.stok(kopi), 36, 'resep 18 + extra shot 18');
  const after = u.s.sales.find((x) => x.id === sale.id)!;
  assert.ok(after.totalHpp >= 36 * 200, `modal termasuk extra shot, dapat ${after.totalHpp}`);
  neracaCocok(u);
});
