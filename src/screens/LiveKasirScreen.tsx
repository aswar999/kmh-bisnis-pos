import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useMemo, useRef, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useKmhStore } from '../context/KmhStoreContext';
import {
  A11ySheetBackdrop,
  A11yButton,
  A11yCard,
  A11yField,
  A11yText,
  useAccessibleTheme,
  A11ySwitchRow, A11yGroup, A11yChoice } from '../components/A11yPrimitives';
import { applyStaffPricing, hasStaffTerms, usedFreeAllowance } from '../utils/staffPricing';
import { eventRunningToday, listPlaces, parseDayInput, placeKind } from '../utils/eventShare';
import { cleanDueTime, describeDueDay, dueDateFromToday, dueWords, groupOpenOrders, needsConfirmation, orderGroupLabel } from '../utils/orders';
import { CartLine, CatalogMenuItem, ChosenOption, lineBaseQty, lineOptionsText, PaymentMethod, SaleLineRecord, SaleTransaction } from '../types/models';
import {
  formatAngka,
  formatRp,
  formatRpLisan,
  parseDecimalInput,
  resolveMenuItemHppAndRecommendation,
} from '../utils/formatters';
import { formatQty, isMeasureUnit } from '../utils/units';
import { FeeSheet } from '../components/FeeSheet';
import { priceCart, resolveOptions } from '../utils/cartPricing';
import { addOneToCart, applyLineEdit, defaultOptions, isStandardLine, keyOf, newLineKey, removeOneFromCart } from '../utils/cartLines';
import { QtyStepper } from '../components/QtyStepper';
import { estimatePortions, newShortages, PortionEstimate } from '../utils/ledgerOps';

import { combineDiscounts, computeDiscount, describePromo, DiscountSpec, itemDiscountAmount, specFromPromo } from '../utils/promo';
import { suggestCashAmounts } from '../utils/cash';
import { cue } from '../services/sounds';
import { actionProps, ItemAction, OptionsButton, useActionSheet, useDuplicateHidden, useScreenReaderOn } from '../components/actions';
import { captureRef } from 'react-native-view-shot';
import { ReceiptSnapshot, ReceiptSnapshotHandle } from '../components/ReceiptSnapshot';
import { announceShort, confirmAction, notify, triggerHaptic } from '../services/a11yFeedback';
import {
  printSaleReceiptBluetooth,
  shareReceiptViaWhatsApp,
  shareReceiptImage,
  canShareReceiptImage,
} from '../services/bluetoothPrinter';
import { MenuItemEditor } from '../components/MenuItemEditor';
import { WasteSheet } from '../components/WasteSheet';
import { SalesHistorySheet } from '../components/SalesHistorySheet';
import { DEFAULT_PLACE, walletIdOfType } from '../utils/defaults';

/** Kunci isi permintaan, untuk tahu apakah permintaan diubah. */
const optsKey = (opts?: ChosenOption[]) => (opts || []).map((o) => `${o.group}:${o.name}`).sort().join('|');

/** Daftar nama pendek untuk pesan: paling banyak tiga, sisanya disebut jumlahnya. */
const listNames = (names: string[]) =>
  names.length <= 3 ? names.join(', ') : `${names.slice(0, 3).join(', ')}, dan ${names.length - 3} lainnya`;

export const LiveKasirScreen: React.FC = () => {
  const {
    state,
    printer,
    a11y,
    walletBalances,
    recordCheckoutSale,
    openNewShift,
    closeActiveShift,
    addPlannedEvent,
    peekCatalogItem,
  } = useKmhStore();
  const router = useRouter();
  // Mode pesanan dari tombol Buat Pesanan di layar Pesanan: setiap nota dicatat sebagai pesanan.
  const params = useLocalSearchParams<{ pesanan?: string }>();
  const [orderMode, setOrderMode] = useState(false);
  const [lastOrderParam, setLastOrderParam] = useState<string | undefined>(undefined);
  if (params.pesanan && params.pesanan !== lastOrderParam) {
    setLastOrderParam(params.pesanan);
    setOrderMode(true);
  }
  const { palette, scale, fontBold } = useAccessibleTheme();

  const [unitFilter, setUnitFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [cart, setCart] = useState<CartLine[]>([]);

  // Modal pengaturan item di keranjang (pilih terapis/barista & catatan pesanan)
  /** Baris keranjang yang sedang diatur (kunci baris, bukan ID produk). */
  const [editingLineKey, setEditingLineKey] = useState<string | null>(null);
  const [itemNoteDraft, setItemNoteDraft] = useState<string>('');
  const [itemOptsDraft, setItemOptsDraft] = useState<ChosenOption[]>([]);
  /** Permintaan berlaku untuk berapa dari isi baris; sisanya tetap memakai pengaturan lama. */
  const [itemApplyQtyDraft, setItemApplyQtyDraft] = useState('');
  const [itemOperatorIdDraft, setItemOperatorIdDraft] = useState<string>('');
  // Diskon khusus produk ini: tanpa diskon, rupiah per barang, atau persen
  const [itemDiscKindDraft, setItemDiscKindDraft] = useState<'none' | 'rupiah' | 'persen'>('none');
  const [itemQtyDraft, setItemQtyDraft] = useState('');
  const [itemQtyErr, setItemQtyErr] = useState('');
  /** Dijual per kemasan: nama kemasan, kosong = per satuan biasa. */
  const [itemPackDraft, setItemPackDraft] = useState('');
  /** Penjualan yang lupa dicatat: hari ini, kemarin, atau tanggal lain. */
  const [saleDay, setSaleDay] = useState<'0' | '1' | 'lain'>('0');
  const [saleDateText, setSaleDateText] = useState('');
  const [feeOpen, setFeeOpen] = useState(false);
  const [itemDiscValueDraft, setItemDiscValueDraft] = useState<string>('');
  const [itemDiscErr, setItemDiscErr] = useState('');

  // Modal pembayaran
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('tunai');
  // Diskon: tanpa diskon, promo tersimpan (id promo), atau diketik sendiri.
  const [discountChoice, setDiscountChoice] = useState<string>('none');
  const [manualKind, setManualKind] = useState<'rupiah' | 'persen'>('rupiah');
  const [discountInput, setDiscountInput] = useState<string>('');
  const [discountLabelInput, setDiscountLabelInput] = useState<string>('');
  const [paidInput, setPaidInput] = useState<string>('');
  const [paidErr, setPaidErr] = useState('');
  /** Kasir sudah mengetik atau memilih nominal. Sebelum itu kolom uang diterima mengikuti total. */
  const [paidTouched, setPaidTouched] = useState(false);
  const [nameErr, setNameErr] = useState('');
  const [isPreorder, setIsPreorder] = useState(false);
  // Pesanan yang diterima saat shift acara: dicatat untuk tempat tetap atau untuk acara itu.
  const [orderPlace, setOrderPlace] = useState('');
  // Pesanan: kapan diambil atau dikirim. Hari diketuk dari pilihan; tanggal lain diketik.
  const [dueChoice, setDueChoice] = useState<'0' | '1' | '2' | 'lain'>('1');
  const [dueDateText, setDueDateText] = useState('');
  const [dueTimeText, setDueTimeText] = useState('');
  const [deliveryNoteText, setDeliveryNoteText] = useState('');
  const [customerName, setCustomerName] = useState<string>('');
  /** Pembeli karyawan: harga karyawan dan jatah gratis. Kosong = pelanggan biasa. */
  const [staffBuyerId, setStaffBuyerId] = useState<string>('');
  const [wasteOpen, setWasteOpen] = useState(false);
  const [customerPhone, setCustomerPhone] = useState<string>('');
  const [saleNotes, setSaleNotes] = useState<string>('');

  // Nota selesai & cetak ulang
  const [completedSale, setCompletedSale] = useState<SaleTransaction | null>(null);
  const [printStatusBanner, setPrintStatusBanner] = useState<string>('');

  // Modal Buka/Tutup Shift Laci Kasir
  const [shiftModalOpen, setShiftModalOpen] = useState(false);
  const [shiftCashierInput, setShiftCashierInput] = useState('Kasir');
  const [shiftEventInput, setShiftEventInput] = useState(DEFAULT_PLACE);
  const [menuEditorOpen, setMenuEditorOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  // Uang muka Pre-Order bisa dibayar tunai, QRIS, atau transfer -> masuk ke dompet yang sesuai
  const [poDpWalletId, setPoDpWalletId] = useState<string>(() => walletIdOfType(state.wallets, 'tunai'));
  // Selalu kosong saat dibuka: uang laci diketik sendiri, tidak boleh terisi angka karangan.
  const [shiftCashInput, setShiftCashInput] = useState('');
  const receiptShotRef = useRef<ReceiptSnapshotHandle>(null);
  const actionSheet = useActionSheet();
  const dupHidden = useDuplicateHidden();
  const srOn = useScreenReaderOn();
  const [shiftStockSource, setShiftStockSource] = useState<'booth' | 'basecamp'>('booth');

  const activeShift = useMemo(
    () => state.shifts.find((s) => s.status === 'open'),
    [state.shifts]
  );
  const pastPlaces = useMemo(() => listPlaces(state).slice(0, 8), [state]);
  // Bawaan lokasi tetap: tempat pertama biasanya warung atau toko sendiri, bukan acara.
  const [newPlaceKind, setNewPlaceKind] = useState<'acara' | 'lokasi'>('lokasi');
  const typedPlaceIsNew =
    shiftEventInput.trim().length > 0 && !pastPlaces.some((p) => p.name.toLowerCase() === shiftEventInput.trim().toLowerCase()) &&
    !listPlaces(state).some((p) => p.name.toLowerCase() === shiftEventInput.trim().toLowerCase());

  const filteredMenu = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return state.catalog.filter((item) => {
      // Biaya lain ditambahkan lewat Tambah Biaya Lain di jendela bayar, bukan dari daftar produk.
      if (!item.active || item.feeItem) return false;
      if (unitFilter !== 'all' && item.unitId !== unitFilter) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.sku.toLowerCase().includes(q) ||
        item.shortSpokenName.toLowerCase().includes(q)
      );
    });
  }, [state.catalog, unitFilter, searchQuery]);

  const linesByItem = useMemo(() => {
    const m = new Map<string, CartLine[]>();
    cart.forEach((c) => m.set(c.catalogItemId, [...(m.get(c.catalogItemId) || []), c]));
    return m;
  }, [cart]);

  const totalItemsCount = useMemo(
    // Produk per ukuran (2,5 kg) dihitung satu item, supaya jumlah item tetap bilangan bulat.
    () => cart.reduce((acc, c) => acc + (Number.isInteger(c.quantity) ? c.quantity : 1), 0),
    [cart]
  );
  // Harga grosir dan harga pilihan dihitung dari katalog di satu tempat (utils/cartPricing.ts).
  const priced = useMemo(() => priceCart(cart, state.catalog, state.materials), [cart, state.catalog, state.materials]);
  const cartSubtotal = useMemo(() => priced.lines.reduce((acc, c) => acc + c.unitPrice * c.quantity, 0), [priced]);
  const cartHasStaffTerms = cart.some((l) => hasStaffTerms(state.catalog.find((c) => c.id === l.catalogItemId)));
  const staffBuyer = staffBuyerId ? state.operators.find((o) => o.id === staffBuyerId) : undefined;
  const staffPricing = useMemo(
    () =>
      staffBuyer && cartHasStaffTerms
        ? applyStaffPricing(priced.lines, state.catalog, usedFreeAllowance(state.sales, staffBuyer.id, activeShift?.id))
        : null,
    [staffBuyer, cartHasStaffTerms, priced, state.catalog, state.sales, activeShift?.id]
  );
  const billLines = staffPricing?.lines ?? priced.lines;
  const billSubtotal = billLines.reduce((acc, c) => acc + c.unitPrice * c.quantity, 0);
  const activePromos = useMemo(() => (state.promos || []).filter((p) => p.active), [state.promos]);
  const discountSpec = useMemo((): DiscountSpec | null => {
    if (discountChoice === 'none') return null;
    if (discountChoice === 'manual') {
      // Rupiah: titik dianggap pemisah ribuan, jadi "5.000" tetap lima ribu
      const value = manualKind === 'rupiah' ? parseInt(discountInput.replace(/\D/g, '') || '0', 10) : parseDecimalInput(discountInput);
      if (!(value > 0)) return null;
      return { kind: manualKind, value, label: discountLabelInput.trim() || undefined };
    }
    const promo = activePromos.find((p) => p.id === discountChoice);
    return promo ? specFromPromo(promo) : null;
  }, [discountChoice, discountInput, manualKind, discountLabelInput, activePromos]);
  // Diskon per produk dihitung dulu, lalu diskon nota atau promo dari sisa harganya.
  const discountCalc = useMemo(() => combineDiscounts(billLines, discountSpec), [billLines, discountSpec]);
  const discountNum = discountCalc.total;
  const finalBillTotal = Math.max(0, billSubtotal - discountNum);
  const discountNote = [
    discountCalc.itemTotal > 0 ? `Diskon per produk ${formatRp(discountCalc.itemTotal)}.` : '',
    discountChoice !== 'none' && discountChoice !== 'manual' && !discountCalc.applies
      ? 'Promo ini tidak berlaku untuk isi keranjang.'
      : discountCalc.notaTotal > 0
      ? `Diskon nota ${formatRp(discountCalc.notaTotal)}.`
      : '',
    discountNum > 0 ? `Total jadi ${formatRp(finalBillTotal)}.` : '',
  ]
    .filter(Boolean)
    .join(' ');
  const notaLabel = discountCalc.notaTotal > 0 ? discountSpec?.label : undefined;
  const saleDiscountLabel =
    discountCalc.itemTotal > 0 ? (notaLabel ? `${notaLabel} dan diskon per produk` : 'Diskon per produk') : notaLabel;

  // Uang diterima mengikuti total (bayar nanti: 0) sampai kasir mengetik atau memilih nominal.
  // Sesudah itu angkanya dipertahankan: diskon hanya mengubah kembalian atau sisa tagihan.
  const autoPaid = paymentMethod === 'piutang_po' ? 0 : finalBillTotal;
  const paidShown = paidTouched ? paidInput : String(autoPaid);
  const typePaid = (v: string) => {
    setPaidInput(v);
    setPaidTouched(true);
    setPaidErr('');
  };

  /** Ganti pembeli mengubah total: uang diterima ikut disesuaikan. */
  const chooseBuyer = (buyerId: string) => {
    setStaffBuyerId(buyerId);
  };

  /**
   * ATURAN BICARA TALKBACK RINGKAS SAAT TAMBAH / KURANG ITEM:
   * Hanya mengumumkan nama pendek & angka terbaru (mis. "Kopi Susu, 2" atau "0, dihapus")
   * tanpa membacakan total rupiah yang bertele-tele!
   */
  const handleAddOne = (item: CatalogMenuItem) => {
    const hppInfo = resolveMenuItemHppAndRecommendation(item, state.recipes, state.materials);
    const defaultOperator = state.operators.find((o) => o.unitId === item.unitId);

    // Produk jadi melebihi stok tercatat: aturannya sama dengan bahan. Bawaannya tetap boleh dijual,
    // karena barangnya ada di tangan kasir, lalu diberi tahu saat bayar. Ditolak hanya bila pemilik
    // menyalakan Tolak penjualan bila bahan habis.
    if (item.kind === 'barang_jadi' && state.blockSaleWhenOut) {
      const itemLines = cart.filter((p) => p.catalogItemId === item.id);
      const inCartQty = itemLines.reduce((a, l) => a + lineBaseQty(l), 0);
      const plain = [...itemLines].reverse().find((l) => isStandardLine(l, defaultOptions(item)));
      if (inCartQty + (plain?.packContains || 1) > item.finishedStock) {
        notify(
          item.finishedStock <= 0
            ? `${item.shortSpokenName} habis`
            : `Stok ${item.shortSpokenName} tinggal ${formatAngka(item.finishedStock)}`,
          'warning'
        );
        return;
      }
    }

    // Suara dan pengumuman di luar fungsi pembaru state: React boleh menjalankan fungsi itu
    // lebih dari sekali, dan pengumuman tidak boleh mengubah komponen lain saat render.
    const shownQty = cart.filter((p) => p.catalogItemId === item.id).reduce((a, l) => a + l.quantity, 0) + 1;
    cue('add');
    announceShort(`${item.shortSpokenName}, ${shownQty}`);

    // Produk per ukuran (kg, meter, jam) yang baru masuk keranjang: langsung minta jumlahnya diketik.
    const freshKey = newLineKey(item.id);
    const isNewMeasure = !cart.some((p) => p.catalogItemId === item.id) && isMeasureUnit(item.unitLabel);
    if (isNewMeasure) {
      openLineDetailModal({ catalogItemId: item.id, lineKey: freshKey, quantity: 1 } as CartLine, true);
    }

    // Ketukan tambah masuk ke baris biasa terakhir; baris dengan permintaan atau kemasan tidak tersentuh.
    setCart((prev) =>
      addOneToCart(prev, {
          lineKey: freshKey,
          // Pilihan wajib langsung memakai bawaannya, mis. ukuran Sedang, supaya satu ketukan tetap cukup.
          ...(defaultOptions(item).length ? { options: defaultOptions(item) } : {}),
          catalogItemId: item.id,
          sku: item.sku,
          name: item.name,
          shortSpokenName: item.shortSpokenName,
          unitId: item.unitId,
          kind: item.kind,
          unitLabel: item.unitLabel,
          unitPrice: item.sellingPrice,
          effectiveUnitHpp: hppInfo.effectiveHpp,
          hppKnown: hppInfo.hppKnown,
          // Produk dengan jumlah minimal (laundry minimal 3 kg) langsung mulai dari minimalnya.
          quantity: item.minQty && item.minQty > 1 ? item.minQty : 1,
          operatorId: defaultOperator?.id,
          operatorName: defaultOperator?.name,
          operatorSharePercent: item.operatorSharePercent,
      })
    );
  };

  const handleDecreaseOne = (item: CatalogMenuItem) => {
    const itemLines = cart.filter((p) => p.catalogItemId === item.id);
    if (!itemLines.length) return;
    const total = itemLines.reduce((a, l) => a + l.quantity, 0);
    cue('remove');
    announceShort(total - 1 <= 0 ? `${item.shortSpokenName} dihapus dari pesanan` : `${item.shortSpokenName}, ${formatAngka(total - 1)}`);
    setCart((prev) => removeOneFromCart(prev, item.id, defaultOptions(item)));
  };

  const openLineDetailModal = (line: CartLine, askQty = false) => {
    setEditingLineKey(keyOf(line));
    setItemQtyDraft(askQty ? '' : String(line.quantity).replace('.', ','));
    setItemPackDraft(line.packName || '');
    setItemOptsDraft(line.options || []);
    setItemApplyQtyDraft(String(line.quantity).replace('.', ','));
    setItemQtyErr('');
    setItemNoteDraft(line.note || '');
    setItemOperatorIdDraft(line.operatorId || '');
    setItemDiscKindDraft(line.itemDiscount ? line.itemDiscount.kind : 'none');
    setItemDiscValueDraft(line.itemDiscount ? String(line.itemDiscount.value).replace('.', ',') : '');
    setItemDiscErr('');
  };

  const saveLineDetailModal = () => {
    if (!editingLineKey) return;
    const editingLine = cart.find((l) => keyOf(l) === editingLineKey);
    const catItem = state.catalog.find((c) => c.id === editingLine?.catalogItemId);
    const pack = itemPackDraft ? catItem?.sellPacks?.find((p) => p.name === itemPackDraft) : undefined;
    const unitLbl = pack ? pack.name : catItem?.unitLabel || editingLine?.unitLabel || '';
    // Jumlah: pecahan hanya untuk satuan ukur; di bawah minimal ditagih sebesar minimal.
    const typedQty = parseDecimalInput(itemQtyDraft);
    const qtyFail = (msg: string) => {
      setItemQtyErr(msg);
      notify(msg, 'error');
    };
    if (!(typedQty > 0)) {
      qtyFail(`Isi jumlah ${catItem?.shortSpokenName || 'produk'} dalam ${unitLbl}`);
      return;
    }
    if (!pack && !isMeasureUnit(unitLbl) && !Number.isInteger(typedQty)) {
      qtyFail(`Jumlah ${unitLbl} harus bilangan bulat, misalnya 25`);
      return;
    }
    const minQty = pack ? 0 : catItem?.minQty || 0;
    const billedQty = minQty > 0 && typedQty < minQty ? minQty : Math.round(typedQty * 100) / 100;
    const minNote = billedQty > typedQty ? `Sebenarnya ${formatAngka(typedQty)} ${unitLbl}, ditagih minimal ${formatAngka(minQty)} ${unitLbl}` : '';
    let itemDiscount: CartLine['itemDiscount'];
    if (itemDiscKindDraft !== 'none') {
      const value =
        itemDiscKindDraft === 'rupiah'
          ? parseInt(itemDiscValueDraft.replace(/\D/g, '') || '0', 10)
          : parseDecimalInput(itemDiscValueDraft);
      const err = !(value > 0)
        ? 'Isi besar diskonnya, atau pilih tanpa diskon'
        : itemDiscKindDraft === 'persen' && value > 100
        ? 'Diskon persen paling besar 100'
        : itemDiscKindDraft === 'rupiah' && editingLine && value > editingLine.unitPrice
        ? `Diskon lebih besar dari harga ${formatRp(editingLine.unitPrice)}`
        : '';
      if (err) {
        setItemDiscErr(err);
        notify(err, 'error');
        return;
      }
      itemDiscount = { kind: itemDiscKindDraft, value };
    }
    const chosenOp = state.operators.find((o) => o.id === itemOperatorIdDraft);
    const optionsChanged = optsKey(itemOptsDraft) !== optsKey(editingLine?.options);
    const applyQty = optionsChanged ? Math.round(parseDecimalInput(itemApplyQtyDraft) || 0) || billedQty : billedQty;
    const partKey = newLineKey(editingLine?.catalogItemId || 'baris');
    setCart((prev) => {
      const updated = prev.map((l) =>
        keyOf(l) !== editingLineKey
          ? l
          : {
              ...l,
              quantity: billedQty,
              // Permintaan cepat: tanpa harga dan tanpa bahan, jadi harga, stok, dan modal tidak berubah.
              // Harga dan bahan pilihan diambil dari katalog; permintaan cepat tanpa harga dan bahan.
              options: itemOptsDraft.length ? resolveOptions(catItem, itemOptsDraft) : undefined,
              // Per kemasan: harga dan modal per kemasan; stok berkurang sebanyak isinya.
              ...(catItem && !l.staffFree && !l.listPrice
                ? pack
                  ? {
                      unitPrice: pack.price,
                      unitLabel: pack.name,
                      effectiveUnitHpp: resolveMenuItemHppAndRecommendation(catItem, state.recipes, state.materials).effectiveHpp * pack.contains,
                      packName: pack.name,
                      packContains: pack.contains,
                    }
                  : {
                      unitPrice: catItem.sellingPrice,
                      unitLabel: catItem.unitLabel,
                      effectiveUnitHpp: resolveMenuItemHppAndRecommendation(catItem, state.recipes, state.materials).effectiveHpp,
                      packName: undefined,
                      packContains: undefined,
                    }
                : {}),
              note: [minNote, itemNoteDraft.trim().replace(/^Sebenarnya .*? ditagih minimal [^.]*\.?\s*/, '')].filter(Boolean).join('. ') || undefined,
              operatorId: chosenOp?.id,
              operatorName: chosenOp?.name,
              itemDiscount,
            }
      );
      // Permintaan untuk sebagian: sisanya jadi baris sendiri dengan pengaturan lama. Baris kembar digabung.
      const edited = updated.find((l) => keyOf(l) === editingLineKey);
      if (!edited) return prev;
      return applyLineEdit(prev, editingLineKey, edited, applyQty, partKey);
    });
    setEditingLineKey(null);
    notify(
      itemDiscount && editingLine
        ? `Diskon ${editingLine.shortSpokenName} ${formatRpLisan(itemDiscountAmount({ ...editingLine, itemDiscount }))} disimpan`
        : 'Detail produk disimpan',
      'success'
    );
  };

  const openCheckoutSheet = () => {
    if (cart.length === 0) {
      notify('Keranjang masih kosong', 'error');
      return;
    }
    setPaymentMethod('tunai');
    setStaffBuyerId('');
    setDiscountChoice('none');
    setManualKind('rupiah');
    setDiscountInput('');
    setDiscountLabelInput('');
    setPaidInput('');
    setPaidTouched(false);
    setPaidErr('');
    if (orderMode) setIsPreorder(true);
    setCheckoutOpen(true);
  };

  /** Hapus semua baris produk ini dari keranjang. */
  const handleRemoveLine = (item: CatalogMenuItem) => {
    cue('remove');
    setCart((prev) => prev.filter((p) => p.catalogItemId !== item.id));
    announceShort(`${item.shortSpokenName} dihapus dari pesanan`);
  };

  const handleQuickCashSelect = (amount: number) => {
    typePaid(String(amount));
    triggerHaptic('tap', a11y.hapticFeedback);
    const change = Math.max(0, amount - finalBillTotal);
    announceShort(`Kembalian ${formatRpLisan(change)}`);
  };

  const paidAmountNum = parseInt(paidShown.replace(/\D/g, '') || '0', 10);
  const calculatedChange =
    paymentMethod === 'tunai' ? Math.max(0, paidAmountNum - finalBillTotal) : 0;
  // Pesanan boleh dibayar sebagian: yang kurang menjadi sisa tagihan saat diambil.
  const isCashUnderpaid = paymentMethod === 'tunai' && !isPreorder && paidAmountNum < finalBillTotal;
  /**
   * Uang lewat QRIS, Transfer, atau uang muka bayar nanti melebihi total, mis. karena diskon diberikan
   * sesudah nominal diketik. Tidak bisa dijadikan kembalian dari laci, jadi angkanya harus dibetulkan.
   */
  const isNonCashOverpaid = paymentMethod !== 'tunai' && (isPreorder || paymentMethod === 'piutang_po') && paidAmountNum > finalBillTotal;
  /** Pesanan dengan uang muka lewat Tunai, QRIS, atau Transfer. */
  const preorderPartial = isPreorder && paymentMethod !== 'piutang_po' && paidAmountNum < finalBillTotal;

  const shiftIsEvent = Boolean(activeShift && placeKind(state, activeShift.eventName) === 'acara');

  // Perkiraan porsi dari stok bahan. Di acara dengan stok dari stan, hanya stok di stan yang dihitung.
  const cardSource: 'booth' | 'basecamp' = activeShift?.stockSource || 'booth';
  const cardStrict = shiftIsEvent && cardSource === 'booth';
  const portionEstimates = useMemo(() => {
    const out = new Map<string, PortionEstimate>();
    state.catalog.forEach((c) => {
      if (!c.active) return;
      const e = estimatePortions(state, c.id, cardSource, { strictSource: cardStrict });
      if (e) out.set(c.id, e);
    });
    return out;
    // Hanya bergantung pada stok dan resep, bukan seluruh data.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.catalog, state.materials, state.recipes, cardSource, cardStrict]);
  /** Ringkasan stok produk untuk kartu Kasir: dilihat dan dibacakan. */
  const stockText = (item: CatalogMenuItem, spoken: boolean): string => {
    if (item.kind === 'barang_jadi') {
      if (item.finishedStock <= 0) return spoken ? ', stok habis' : ' • Stok habis';
      const goods = { recipeUnit: item.unitLabel, purchaseUnit: '', conversionFactor: 0, packUnits: (item.sellPacks || []).map((p) => ({ name: p.name, factor: p.contains })) };
      const where = shiftIsEvent ? ' semua tempat' : '';
      // Dibacakan hanya bila hampir habis, supaya label tetap pendek.
      if (spoken) return item.finishedStock < 5 ? `, stok tinggal ${formatQty(goods, item.finishedStock, { spoken: true })}${where}` : '';
      return ` • Stok${where}: ${formatQty(goods, item.finishedStock)}`;
    }
    const e = portionEstimates.get(item.id);
    if (!e) return '';
    const at = cardStrict ? ' di stan' : '';
    const lim = e.limiting.slice(0, 2).join(' dan ');
    if (e.count <= 0) return spoken ? `, bahan habis${lim ? `: ${lim}` : ''}` : ` • Bahan habis${lim ? `: ${lim}` : ''}`;
    if (spoken) return e.count < 5 ? `, cukup sekitar ${formatAngka(e.count)} ${item.unitLabel}${at}${lim ? `, ${lim} hampir habis` : ''}` : '';
    return ` • Cukup sekitar ${formatAngka(e.count)} ${item.unitLabel}${at}`;
  };
  const fixedPlaces = useMemo(() => {
    const names = listPlaces(state)
      .filter((p) => p.kind === 'lokasi')
      .map((p) => p.name);
    return names.length ? names : [DEFAULT_PLACE];
  }, [state]);
  const orderPlaceChosen = orderPlace || fixedPlaces[0];
  /** Tempat yang dicatat untuk nota ini. Pesanan saat acara bawaannya tempat tetap, bukan acara. */
  const saleEventName =
    isPreorder && shiftIsEvent && activeShift ? orderPlaceChosen : activeShift?.eventName || DEFAULT_PLACE;

  const handleCompleteSale = async () => {
    let dueAt: string | undefined;
    // Bayar nanti dan pesanan wajib bernama, supaya jelas siapa yang belum membayar atau mengambil.
    if ((isPreorder || paymentMethod === 'piutang_po') && !customerName.trim()) {
      const msg = isPreorder ? 'Isi nama pemesan dulu' : 'Isi nama pelanggan dulu untuk bayar nanti';
      setNameErr(msg);
      notify(msg, 'error');
      return;
    }
    if (isPreorder) {
      dueAt = dueChoice === 'lain' ? parseDayInput(dueDateText) : dueDateFromToday(Number(dueChoice));
      if (!dueAt) {
        notify('Tanggal ambil belum sesuai. Tulis seperti 06-12-2026.', 'error');
        return;
      }
      if (dueTimeText.trim() && !cleanDueTime(dueTimeText)) {
        notify('Jam ambil belum sesuai. Tulis seperti 14.00.', 'error');
        return;
      }
    }
    let occurredAt: string | undefined;
    if (!isPreorder && saleDay === '1') occurredAt = dueDateFromToday(-1);
    if (!isPreorder && saleDay === 'lain') {
      occurredAt = parseDayInput(saleDateText);
      if (!occurredAt || occurredAt > new Date().toISOString()) {
        notify('Tanggal penjualan belum sesuai. Tulis tanggal yang sudah lewat, seperti 09-12-2026.', 'error');
        return;
      }
    }
    // Jumlah di bawah minimal (mis. dikurangi setelah masuk keranjang) tidak boleh terbayar diam-diam.
    const underMin = billLines
      .map((l) => ({ l, item: state.catalog.find((c) => c.id === l.catalogItemId) }))
      .filter(({ l, item }) => item?.minQty && !l.packName && !l.staffFree && l.quantity < item.minQty);
    if (underMin.length) {
      const { item } = underMin[0];
      notify(
        `${item!.name} paling sedikit ditagih ${formatAngka(item!.minQty!)} ${item!.unitLabel}. Buka Pilihan produk itu, Ketik jumlah, lalu isi berat sebenarnya.`,
        'error'
      );
      return;
    }
    if (isCashUnderpaid) {
      setPaidErr('Uang tunai diterima kurang dari total tagihan');
      notify('Uang tunai diterima kurang dari total tagihan', 'error');
      return;
    }
    if (isNonCashOverpaid) {
      const msg = `Uang diterima ${formatRpLisan(paidAmountNum)} melebihi total ${formatRpLisan(finalBillTotal)}. Betulkan angkanya. Bila kelebihannya dikembalikan tunai, catat lewat Uang Keluar.`;
      setPaidErr(msg);
      notify(msg, 'error');
      return;
    }

    const walletId =
      paymentMethod === 'tunai'
        ? walletIdOfType(state.wallets, 'tunai')
        : paymentMethod === 'qris'
        ? walletIdOfType(state.wallets, 'qris')
        : paymentMethod === 'piutang_po'
        ? poDpWalletId
        : walletIdOfType(state.wallets, 'bank');

    // Stok yang baru menjadi minus karena nota ini: diberitahukan sekali, atau ditolak bila pemilik memilihnya.
    const saleStockSource = activeShift && saleEventName !== activeShift.eventName ? 'basecamp' : activeShift?.stockSource || 'booth';
    // Di acara dengan stok dari stan, gudang tidak terjangkau: bahan tidak diambil dari gudang.
    const strictSource = shiftIsEvent && saleEventName === activeShift?.eventName && saleStockSource === 'booth';
    const shortages = isPreorder ? [] : newShortages(state, billLines as unknown as SaleLineRecord[], saleStockSource, { strictSource });
    if (shortages.length && state.blockSaleWhenOut) {
      notify(
        `Penjualan belum disimpan. Stok ${listNames(shortages)} tercatat habis. Catat belanja dulu, atau matikan pilihan Tolak penjualan bila bahan habis di tab Stok.`,
        'error'
      );
      return;
    }
    const shortNote = shortages.length ? ` Stok ${listNames(shortages)} tercatat habis, nanti periksa stok.` : '';

    const sale = recordCheckoutSale({
      lines: billLines,
      discountAmount: discountNum,
      lineDiscounts: discountNum > 0 ? discountCalc.perLine : undefined,
      discountLabel: saleDiscountLabel,
      promoId: discountCalc.notaTotal > 0 ? discountSpec?.promoId : undefined,
      paymentMethod,
      walletId,
      amountPaid: paymentMethod === 'tunai' || paymentMethod === 'piutang_po' || isPreorder ? paidAmountNum : finalBillTotal,
      customerName,
      customerPhone,
      staffOperatorId: staffPricing ? staffBuyer?.id : undefined,
      staffName: staffPricing ? staffBuyer?.name : undefined,
      notes: saleNotes,
      cashierName: activeShift?.cashierName || 'Kasir',
      eventName: saleEventName,
      // Pesanan untuk tempat lain diambil dari stok gudang, bukan stok yang dibawa ke acara.
      stockSource: saleStockSource,
      strictSource,
      isPreorder,
      dueAt,
      dueTime: isPreorder ? cleanDueTime(dueTimeText) || undefined : undefined,
      deliveryNote: isPreorder ? deliveryNoteText : undefined,
      occurredAt,
    });
    const backdatedNote = occurredAt ? ` Dicatat untuk ${saleDay === '1' ? 'kemarin' : describeDueDay(occurredAt)}.` : '';
    setSaleDay('0');
    setSaleDateText('');

    setCart([]);
    setIsPreorder(false);
    setOrderPlace('');
    // Tanggal ambil terakhir dipertahankan, supaya pesanan berikutnya cukup memakai tanggal yang sama.
    setDueTimeText('');
    setDeliveryNoteText('');
    setCustomerName('');
    setStaffBuyerId('');
    setCustomerPhone('');
    setSaleNotes('');
    setCheckoutOpen(false);
    setCompletedSale(sale);

    if (sale.fulfillment === 'pesanan') {
      // Uang pesanan adalah titipan sampai diserahkan: jelaskan kenapa penjualan hari ini belum bertambah.
      const received = Math.min(sale.totalAmount, Math.max(0, sale.amountPaid - (sale.changeAmount || 0)));
      const money =
        received <= 0
          ? 'Belum ada uang muka.'
          : sale.remainingDebt > 0
          ? `Uang muka ${formatRpLisan(received)} dicatat sebagai titipan pelanggan.`
          : 'Sudah lunas, dan uangnya dicatat sebagai titipan pelanggan.';
      notify(
        `Pesanan ${sale.customerName || ''} disimpan, ${dueWords(sale.lines).verb} ${sale.dueAt ? describeDueDay(sale.dueAt) : 'nanti'}. ${money} ${
          sale.remainingDebt > 0 ? `Sisa tagihan ${formatRpLisan(sale.remainingDebt)}. ` : ''
        }Penjualan dihitung saat pesanan diserahkan.`,
        'success',
        'saved'
      );
    } else if (sale.paymentStatus !== 'lunas') {
      // Belum lunas (bayar nanti atau pesanan dengan uang muka): suara Tersimpan, bukan Lunas
      notify(
        `Transaksi bayar nanti disimpan. Sisa tagihan ${formatRpLisan(sale.remainingDebt)}.${backdatedNote}${shortNote}`,
        'success',
        'saved'
      );
    } else if (sale.paymentMethod === 'tunai' && sale.changeAmount > 0) {
      notify(`Transaksi berhasil. Kembalian ${formatRpLisan(sale.changeAmount)}.${backdatedNote}${shortNote}`, 'success', 'paid');
    } else {
      notify(`Transaksi berhasil disimpan.${backdatedNote}${shortNote}`, 'success', 'paid');
    }

    if (printer.autoPrintOnCheckout) {
      const res = await printSaleReceiptBluetooth(sale, printer);
      setPrintStatusBanner(res.message);
      notify(res.message, res.ok ? 'success' : 'error');
    } else {
      setPrintStatusBanner('');
    }
  };

  const lastRecordedSale = state.sales[0] || null;
  /** Jasa dengan bagi hasil perlu tahu siapa yang mengerjakan. */
  const needsWorker = (item: CatalogMenuItem) =>
    item.feeItem ? item.operatorSharePercent > 0 : item.kind === 'jasa_layanan' || item.operatorSharePercent > 0;
  /** Tindakan untuk barang di keranjang: dipakai tombol Pilihan dan jalan pintas, supaya selalu sama. */
  /** Keterangan satu baris keranjang, mis. "1 gelas, kurang gula". */
  const describeLine = (l: CartLine) =>
    [`${formatAngka(l.quantity)} ${l.unitLabel}`, lineOptionsText(l), l.note ? `catatan ${l.note}` : ''].filter(Boolean).join(', ');
  const hasRequests = (item: CatalogMenuItem) => Boolean(item.optionGroups?.some((g) => g.options.length > 0));
  const settingsLabel = (item: CatalogMenuItem) =>
    needsWorker(item) ? 'Atur petugas dan catatan' : hasRequests(item) ? 'Pilih permintaan dan catatan' : 'Tulis catatan';

  /**
   * Tindakan Pilihan untuk produk di keranjang. Satu baris: tindakan seperti biasa ditambah Pisahkan 1.
   * Beberapa baris (mis. 1 kurang gula dan 1 biasa): setiap baris punya tindakan Atur sendiri.
   */
  const lineActions = (item: CatalogMenuItem, lines: CartLine[]): ItemAction[] => {
    if (lines.length === 0) return [];
    const common: ItemAction[] = [
      { key: 'kurangi', label: `Kurangi 1 ${item.shortSpokenName}`, onPress: () => handleDecreaseOne(item) },
      { key: 'hapus', label: lines.length > 1 ? `Hapus semua ${item.shortSpokenName} dari pesanan` : 'Hapus dari pesanan', destructive: true, onPress: () => handleRemoveLine(item) },
    ];
    if (lines.length === 1) {
      const l = lines[0];
      return [
        { key: 'jumlah', label: 'Ketik jumlah', onPress: () => openLineDetailModal(l) },
        { key: 'diskon', label: l.itemDiscount ? 'Ubah diskon produk ini' : 'Beri diskon produk ini', onPress: () => openLineDetailModal(l) },
        { key: 'petugas', label: settingsLabel(item), onPress: () => openLineDetailModal(l) },
        ...common,
      ];
    }
    return [
      ...lines.flatMap((l, i): ItemAction[] => [
        { key: `atur-${i}`, label: `Atur ${describeLine(l)}`, onPress: () => openLineDetailModal(l) },
      ]),
      ...common,
    ];
  };
  const editingCartLine = editingLineKey ? cart.find((l) => keyOf(l) === editingLineKey) : undefined;
  const editingItem = editingLineKey
    ? state.catalog.find((c) => c.id === (editingCartLine?.catalogItemId || editingLineKey.split('#')[0]))
    : undefined;
  const editingNeedsWorker = editingItem ? needsWorker(editingItem) : false;

  const swipeSummarySpokenText =
    totalItemsCount === 0
      ? 'Ringkasan transaksi: belum ada item dipilih.'
      : `Ringkasan transaksi: ${cart
          .map((c) => `${c.shortSpokenName} ${formatAngka(c.quantity)}${lineOptionsText(c) ? ` ${lineOptionsText(c)}` : ''}`)
          .join(', ')}. Total ${totalItemsCount} item, sejumlah ${formatRpLisan(
          cartSubtotal
        )}.`;

  const orderSummary = (() => {
    const groups = groupOpenOrders(state);
    const count = groups.reduce((a, g) => a + g.orders.length, 0);
    const confirm = groups.flatMap((g) => g.orders).filter((s) => needsConfirmation(s)).length;
    const hint = [
      ...groups.slice(0, 3).map((g) => `${g.orders.length} ${orderGroupLabel(g.group).toLowerCase()}`),
      confirm > 0 ? `${confirm} perlu dikonfirmasi` : '',
    ]
      .filter(Boolean)
      .join(', ');
    return { count, hint };
  })();

  return (
    <View style={[styles.root, { backgroundColor: palette.bgPage }]}>
      <ScrollView
        contentContainerStyle={{ padding: 14, paddingBottom: 150 }}
        keyboardShouldPersistTaps="handled"
      >
        {/* ZONA 1: STATUS SHIFT & FILTER UNIT CEPAT */}
        <A11yCard style={{ backgroundColor: palette.bgElevated }}>
          <View style={styles.rowBetween}>
            <View style={{ flex: 1, marginRight: 8 }}>
              <A11yText variant="subheading" isHeader>
                {activeShift
                  ? `Sesi Aktif: ${activeShift.eventName}`
                  : 'Sesi Kasir Belum Dibuka'}
              </A11yText>
              <A11yText variant="caption" color={palette.textSecondary}>
                Kasir: {activeShift?.cashierName || 'Umum'} | Laci Tunai:{' '}
                {formatRp(walletBalances[walletIdOfType(state.wallets, 'tunai')] || 0)}
              </A11yText>
            </View>
            <A11yButton
              compact
              variant="outline"
              label={activeShift ? 'Tutup/Atur Shift' : 'Buka Shift'}
              accessibilityHint="Mengatur modal kembalian awal atau rekonsiliasi tutup laci kasir"
              onPress={() => {
                // Acara beruntun yang sedang berlangsung hari ini langsung disarankan.
                if (!activeShift) {
                  const running = eventRunningToday(state);
                  if (running) setShiftEventInput(running);
                }
                setShiftCashInput('');
                setShiftModalOpen(true);
              }}
            />
          </View>

          {orderMode ? (
            <A11yCard style={{ backgroundColor: palette.warnBg, borderColor: palette.warnBorder }}>
              <A11yText bold color={palette.warnText}>
                Mode pesanan: setiap nota dicatat sebagai pesanan yang diserahkan nanti.
              </A11yText>
              <A11yButton
                compact
                variant="outline"
                label="Selesai Mencatat Pesanan"
                onPress={() => {
                  setOrderMode(false);
                  notify('Kembali ke penjualan biasa', 'success');
                }}
                style={{ marginTop: 8 }}
              />
            </A11yCard>
          ) : null}

          {lastRecordedSale ? (
            <View style={[styles.reprintBar, { borderTopColor: palette.border }]}>
              <A11yText variant="caption" color={palette.textSecondary} style={{ marginBottom: 8 }}>
                Nota terakhir: {lastRecordedSale.invoiceNumber} ({formatRp(lastRecordedSale.totalAmount)})
              </A11yText>
              <View style={styles.reprintButtons}>
              <A11yButton
                compact
                variant="outline"
                label="Riwayat Nota"
                accessibilityHint="Melihat, mencetak ulang, atau membatalkan nota"
                onPress={() => setHistoryOpen(true)}
                style={{ flex: 1, marginRight: 8 }}
              />
              <A11yButton
                compact
                variant="secondary"
                label="Cetak Ulang Nota"
                accessibilityLabel={`Cetak ulang nota terakhir ${lastRecordedSale.invoiceNumber}`}
                onPress={async () => {
                  const res = await printSaleReceiptBluetooth(lastRecordedSale, printer);
                  notify(res.message, res.ok ? 'success' : 'error');
                }}
                style={{ flex: 1 }}
              />
              </View>
            </View>
          ) : null}
        </A11yCard>

        {/* Pesanan yang menunggu diambil atau dikirim */}
        <A11yButton
          variant={orderSummary.count > 0 ? 'secondary' : 'outline'}
          label={orderSummary.count > 0 ? `Pesanan (${orderSummary.count})` : 'Pesanan'}
          accessibilityHint={orderSummary.count > 0 ? orderSummary.hint : 'Belum ada pesanan yang menunggu'}
          onPress={() => router.push('/pesanan')}
          style={{ marginBottom: 12 }}
        />

        {/* FILTER KATEGORI UNIT USAHA */}
        {state.units.length > 1 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterRow}
          accessibilityRole="tablist"
          accessibilityLabel="Filter unit usaha"
        >
          {[
            { id: 'all', label: 'Semua Produk' },
            ...state.units.map((u) => ({ id: u.id, label: u.name })),
          ].map((tab) => (
            <A11yButton
              key={tab.id}
              compact
              variant="secondary"
              role="tab"
              selected={unitFilter === tab.id}
              label={tab.label}
              accessibilityLabel={`Filter ${tab.label}`}
              onPress={() => {
                setUnitFilter(tab.id);
                announceShort(`Filter ${tab.label}`);
              }}
              style={{ marginRight: 8 }}
            />
          ))}
        </ScrollView>
        ) : null}

        <A11yField
          label="Cari Cepat Produk atau Jasa"
          placeholder="ketik nama atau kode produk"
          value={searchQuery}
          onChangeText={setSearchQuery}
          returnKeyType="search"
        />

        {/* ZONA 2: DAFTAR MENU BESAR (1 KETUK = MASUK KERANJANG, TALKBACK RINGKAS) */}
        <View style={[styles.rowBetween, { marginBottom: 10 }]}>
          <A11yText variant="section" isHeader style={{ flex: 1, marginRight: 8 }}>
            Pilih Produk ({filteredMenu.length})
          </A11yText>
          <A11yButton
            compact
            variant="outline"
            label="+ Tambah Produk"
            accessibilityHint="Membuat produk atau jasa baru untuk dijual"
            onPress={() => setMenuEditorOpen(true)}
          />
        </View>

        {state.catalog.length === 0 ? (
          <A11yCard style={{ backgroundColor: palette.bgElevated }}>
            <A11yText variant="body" style={{ marginBottom: 10 }}>
              Belum ada produk untuk dijual. Tambahkan produk atau jasa Anda dulu.
            </A11yText>
            <A11yButton label="+ Tambah Produk Pertama" onPress={() => setMenuEditorOpen(true)} style={{ marginBottom: 8 }} />
            <A11yButton
              variant="outline"
              label="Bantu Hitung Harga"
              onPress={() => router.push('/hitung-harga')}
            />
          </A11yCard>
        ) : null}

        {state.catalog.length > 0 && filteredMenu.length === 0 ? (
          <A11yText style={{ marginBottom: 12 }}>
            {searchQuery.trim() ? `Tidak ada produk yang cocok dengan "${searchQuery.trim()}".` : 'Tidak ada produk di filter ini.'}
          </A11yText>
        ) : null}
        {filteredMenu.map((item) => {
          const lines = linesByItem.get(item.id) || [];
          // Satu baris: keterangannya seperti biasa. Beberapa baris: setiap baris disebut.
          const inCart = lines.length === 1 ? lines[0] : undefined;
          const qty = lines.reduce((a, l) => a + l.quantity, 0);
          const multiText = lines.length > 1 ? lines.map(describeLine).join('; ') : '';

          return (
            <A11yCard
              key={item.id}
              style={{
                borderColor: qty > 0 ? palette.primary : palette.border,
                borderWidth: qty > 0 ? 2.5 : 1.5,
              }}
            >
              {/* Tombol kartu utama: 1 ketuk langsung tambah +1 */}
              <Pressable
                accessible={true}
                accessibilityRole="button"
                accessibilityLabel={`${item.name}, harga ${formatRpLisan(item.sellingPrice)}${
                  stockText(item, true)
                }${qty > 0 ? `, di keranjang ${formatAngka(qty)} ${item.unitLabel}` : ''}${multiText ? `: ${multiText}` : ''}${inCart && lineOptionsText(inCart) ? `, ${lineOptionsText(inCart)}` : ''}${
                  inCart && needsWorker(item) && inCart.operatorName ? `, dikerjakan ${inCart.operatorName}` : ''
                }${inCart?.itemDiscount ? `, diskon ${formatRpLisan(itemDiscountAmount(inCart))}` : ''}`}
                accessibilityHint={
                  lines.length > 0
                    ? 'Ketuk dua kali untuk menambah 1. Tombol Kurangi ada sesudah ini'
                    : 'Ketuk dua kali untuk menambah 1 ke pesanan'
                }
                onPress={() => handleAddOne(item)}
                // Jalan pintas untuk pengguna mahir; semuanya juga ada sebagai tombol yang terlihat.
                {...actionProps(actionSheet, item.name, lineActions(item, lines))}
                style={[styles.menuTapZone, { minHeight: Math.round(54 * scale) }]}
              ><A11yGroup>
                <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden aria-hidden style={{ flex: 1, paddingRight: 10 }}>
                  <A11yText variant="subheading">{item.name}</A11yText>
                  <A11yText variant="caption" color={palette.textSecondary}>
                    {formatRp(item.sellingPrice)} / {item.unitLabel}
                    {stockText(item, false)}
                    {item.kind === 'jasa_layanan' ? ' • Jasa Layanan' : ''}
                  </A11yText>
                </View>

                <View
                  importantForAccessibility="no-hide-descendants" accessibilityElementsHidden aria-hidden
                  style={[
                    styles.qtyBadge,
                    {
                      backgroundColor: qty > 0 ? palette.primary : palette.bgElevated,
                      borderColor: palette.borderStrong,
                    },
                  ]}
                >
                  <A11yText
                    bold
                    color={qty > 0 ? palette.onPrimary : palette.textPrimary}
                    style={{ fontFamily: fontBold }}
                  >
                    {qty > 0 ? `${formatAngka(qty)}x` : '+ Tambah'}
                  </A11yText>
                </View>
              </A11yGroup></Pressable>

              {/* Kontrol Kurangi / Tambah / Pilih Petugas hanya muncul saat item ada di keranjang */}
              {lines.length > 0 ? (
                // Pembaca layar: kartu (tambah), lalu langsung tombol Kurangi.
                <View style={[styles.cartInlineControls, { borderTopColor: palette.border }]}>
                  <View style={styles.stepperRow}>
                    <A11yButton
                      compact
                      variant="outline"
                      label="Kurangi (-)"
                      accessibilityLabel={`Kurangi ${item.shortSpokenName}`}
                      onPress={() => handleDecreaseOne(item)}
                      style={{ flex: 1, marginRight: 8 }}
                    />
                    {/* Sama dengan mengetuk kartu: disembunyikan hanya saat pembaca layar aktif */}
                    <View {...dupHidden} style={{ flex: 1 }}>
                      <A11yButton
                        compact
                        variant="primary"
                        label="Tambah (+)"
                        accessibilityLabel={`Tambah ${item.shortSpokenName}`}
                        onPress={() => handleAddOne(item)}
                      />
                    </View>
                  </View>

                  {/* Keterangan petugas atau catatan, lalu tombol Pilihan */}
                  <View style={[styles.rowBetween, { marginTop: 8 }]} >
                    <A11yText variant="caption" color={palette.textSecondary} style={{ flex: 1 }} a11yHidden={srOn}>
                      {(inCart
                        ? [
                            lineOptionsText(inCart),
                            inCart.itemDiscount ? `Diskon ${formatRp(itemDiscountAmount(inCart))}` : '',
                            needsWorker(item) ? `Petugas: ${inCart.operatorName || '-'}` : '',
                            inCart.note ? `Catatan: ${inCart.note}` : '',
                          ]
                        : [multiText]
                      )
                        .filter(Boolean)
                        .join('. ')}
                    </A11yText>
                    {/* Semua tindakan baris ini; isinya sama dengan jalan pintas pembaca layar dan tekan lama */}
                    <OptionsButton title={item.shortSpokenName} actions={lineActions(item, lines)} />
                  </View>
                </View>
              ) : null}
            </A11yCard>
          );
        })}
      </ScrollView>

      {/* ZONA 3: BAR RINGKASAN TRANSAKSI DI BAWAH (DIBACA UTUH SAAT SWIPE!) */}
      <View
        style={[
          styles.bottomBarWrap,
          {
            backgroundColor: palette.bgSurface,
            borderTopColor: palette.borderStrong,
          },
        ]}
      >
        <View style={styles.bottomBarRow}>
          <Pressable
            accessible={true}
            accessibilityRole="button"
            accessibilityLabel={swipeSummarySpokenText}
            accessibilityHint={totalItemsCount > 0 ? 'Lanjut bayar' : undefined}
            onPress={openCheckoutSheet}
            style={[
              styles.swipeSummaryCard,
              {
                backgroundColor: totalItemsCount > 0 ? palette.primary : palette.bgElevated,
                borderColor: palette.borderStrong,
                minHeight: Math.round(58 * scale),
              },
            ]}
          ><A11yGroup>
            <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden aria-hidden style={{ flex: 1 }}>
              <A11yText
                variant="caption"
                bold
                color={totalItemsCount > 0 ? palette.onPrimary : palette.textSecondary}
              >
                Ringkasan Transaksi ({totalItemsCount} item)
              </A11yText>
              <A11yText
                variant="section"
                bold
                color={totalItemsCount > 0 ? palette.onPrimary : palette.textPrimary}
              >
                {totalItemsCount > 0
                  ? `${formatRp(cartSubtotal)} — Lanjut Bayar`
                  : 'Keranjang Masih Kosong'}
              </A11yText>
            </View>
          </A11yGroup></Pressable>

          {totalItemsCount > 0 ? (
            <A11yButton
              compact
              variant="danger"
              label="Kosongkan"
              accessibilityLabel="Kosongkan keranjang"
              onPress={async () => {
                // Tombol ini dekat dengan tombol lain: tanya dulu supaya keranjang tidak hilang karena salah ketuk.
                const ok = await confirmAction(
                  'Kosongkan keranjang?',
                  `${totalItemsCount} barang di keranjang akan dihapus.`,
                  'Kosongkan',
                  true
                );
                if (!ok) return;
                setCart([]);
                notify('Keranjang dikosongkan', 'success');
              }}
              style={{ marginLeft: 8, minHeight: Math.round(58 * scale) }}
            />
          ) : null}
        </View>
      </View>

      <FeeSheet
        visible={feeOpen}
        onClose={() => setFeeOpen(false)}
        onAdd={(id) => {
          // Biaya yang baru dibuat sudah tersimpan, walau layar belum digambar ulang.
          const fee = peekCatalogItem(id);
          setFeeOpen(false);
          if (fee) handleAddOne(fee);
        }}
      />

      {/* MODAL PILIH PETUGAS (BARISTA / TERAPIS) & CATATAN PESANAN */}
      <Modal
        visible={Boolean(editingLineKey)}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setEditingLineKey(null)}
      >
        <A11ySheetBackdrop>
          <View
            accessibilityViewIsModal={true}
            style={[
              styles.modalSheet,
              { backgroundColor: palette.bgSurface, borderColor: palette.borderStrong },
            ]}
          >
          {/* Bisa digulir: saat keyboard muncul atau huruf besar, kolom paling atas tetap bisa dijangkau */}
          <ScrollView contentContainerStyle={styles.modalSheetContent} keyboardShouldPersistTaps="handled">
            <A11yText variant="section" isHeader style={{ marginBottom: 12 }}>
              {editingItem ? editingItem.name : 'Produk di Keranjang'}
            </A11yText>

            {editingItem?.sellPacks?.length && !editingCartLine?.staffFree ? (
              <A11yChoice<string>
                label="Dijual per"
                value={itemPackDraft}
                onChange={setItemPackDraft}
                options={[
                  { value: '', label: `${editingItem.unitLabel}, ${formatRp(editingItem.sellingPrice)}` },
                  ...editingItem.sellPacks.map((p) => ({
                    value: p.name,
                    label: `${p.name} isi ${formatAngka(p.contains)} ${editingItem.unitLabel}, ${formatRp(p.price)}`,
                  })),
                ]}
              />
            ) : null}
            <QtyStepper
              unit={itemPackDraft || editingItem?.unitLabel || 'pcs'}
              decimal={Boolean(editingItem && isMeasureUnit(editingItem.unitLabel))}
              min={editingItem && isMeasureUnit(editingItem.unitLabel) ? 0.1 : 1}
              label={`Jumlah (${itemPackDraft || editingItem?.unitLabel || 'pcs'})`}
              helperText={
                editingItem?.minQty
                  ? `Paling sedikit ditagih ${formatAngka(editingItem.minQty)} ${editingItem.unitLabel}.`
                  : editingItem && isMeasureUnit(editingItem.unitLabel)
                  ? 'Boleh pecahan, misalnya 2,5.'
                  : undefined
              }
              value={itemQtyDraft}
              error={itemQtyErr}
              onChangeText={(v) => {
                setItemQtyDraft(v);
                setItemQtyErr('');
              }}
            />

            <A11yChoice<'none' | 'rupiah' | 'persen'>
              label="Diskon untuk produk ini"
              value={itemDiscKindDraft}
              onChange={(v) => {
                setItemDiscKindDraft(v);
                setItemDiscErr('');
              }}
              options={[
                { value: 'none', label: 'Tanpa diskon' },
                { value: 'rupiah', label: 'Potongan rupiah per barang' },
                { value: 'persen', label: 'Persen dari harga' },
              ]}
            />
            {itemDiscKindDraft !== 'none' ? (
              <A11yField
                label={itemDiscKindDraft === 'persen' ? 'Besar diskon (persen)' : 'Potongan per barang (Rp)'}
                keyboardType="numeric"
                value={itemDiscValueDraft}
                onChangeText={(t) => {
                  setItemDiscValueDraft(t);
                  setItemDiscErr('');
                }}
                error={itemDiscErr || undefined}
              />
            ) : null}

            {editingNeedsWorker ? (
            <A11yText variant="body" bold style={{ marginBottom: 8 }}>
              Petugas yang Melayani:
            </A11yText>
            ) : null}
            <View style={styles.wrapRow}>
              {(editingNeedsWorker ? state.operators : []).map((op) => (
                <A11yButton
                  key={op.id}
                  compact
                  variant="secondary"
                  role="radio"
                  selected={itemOperatorIdDraft === op.id}
                  label={op.name}
                  onPress={() => setItemOperatorIdDraft(op.id)}
                  style={{ marginRight: 8, marginBottom: 8 }}
                />
              ))}
            </View>

            {(editingItem?.optionGroups || []).map((g) => (
              <View key={g.id} style={{ marginBottom: 12 }}>
                <A11yText variant="body" bold style={{ marginBottom: 6 }}>
                  {g.name}
                </A11yText>
                <View style={styles.wrapRow}>
                  {g.options.map((o) => {
                    const on = itemOptsDraft.some((x) => x.group === g.name && x.name === o.name);
                    return (
                      <A11yButton
                        key={o.id}
                        compact
                        variant="secondary"
                        role={g.multi ? 'checkbox' : 'radio'}
                        selected={on}
                        label={o.priceDelta ? `${o.name}, ${o.priceDelta > 0 ? 'tambah' : 'kurang'} ${formatRp(Math.abs(o.priceDelta))}` : o.name}
                        onPress={() =>
                          setItemOptsDraft((prev) => {
                            // Kelompok wajib pilih satu tidak bisa dikosongkan: mengetuk yang terpilih tidak mengubah apa pun.
                            if (on && g.required && !g.multi) return prev;
                            const others = g.multi ? prev : prev.filter((x) => x.group !== g.name);
                            return on
                              ? prev.filter((x) => !(x.group === g.name && x.name === o.name))
                              : [...others, { group: g.name, name: o.name, priceDelta: o.priceDelta || 0, materials: o.materials }];
                          })
                        }
                        style={{ marginRight: 8, marginBottom: 8 }}
                      />
                    );
                  })}
                </View>
              </View>
            ))}

            {editingCartLine && editingCartLine.quantity > 1 && Number.isInteger(editingCartLine.quantity) && optsKey(itemOptsDraft) !== optsKey(editingCartLine.options) ? (
              <QtyStepper
                label={`Untuk berapa ${editingCartLine.unitLabel}?`}
                helperText={`Dari ${formatAngka(parseDecimalInput(itemQtyDraft) || editingCartLine.quantity)} ${editingCartLine.unitLabel}. Sisanya tetap seperti sebelumnya.`}
                unit={editingCartLine.unitLabel}
                min={1}
                max={parseDecimalInput(itemQtyDraft) || editingCartLine.quantity}
                value={itemApplyQtyDraft}
                onChangeText={setItemApplyQtyDraft}
              />
            ) : null}

            <A11yField
              label="Catatan Khusus Pelanggan (Opsional)"
              placeholder="Contoh: Less sugar, es sedikit, fokus pundak..."
              value={itemNoteDraft}
              onChangeText={setItemNoteDraft}
            />

            <View style={styles.stepperRow}>
              <A11yButton
                variant="outline"
                label="Batal"
                onPress={() => setEditingLineKey(null)}
                style={{ flex: 1, marginRight: 8 }}
              />
              <A11yButton
                variant="primary"
                label="Simpan"
                onPress={saveLineDetailModal}
                style={{ flex: 1 }}
              />
            </View>
          </ScrollView>
          </View>
        </A11ySheetBackdrop>
      </Modal>

      {/* ZONA 4: LEMBAR PEMBAYARAN CEPAT (TUNAI / QRIS / TRANSFER / PO) */}
      <Modal
        visible={checkoutOpen}
        animationType="slide"
        onRequestClose={() => setCheckoutOpen(false)}
      >
        <A11ySheetBackdrop style={{ backgroundColor: palette.bgPage, justifyContent: "flex-start" }}>
        <ScrollView
          accessibilityViewIsModal={true}
          style={{ flex: 1, backgroundColor: palette.bgPage }}
          contentContainerStyle={{ padding: 16, paddingBottom: 48 }}
          keyboardShouldPersistTaps="handled"
        >
          <View style={[styles.rowBetween, { marginBottom: 14 }]}>
            <A11yText variant="title" isHeader>
              Pembayaran Kasir
            </A11yText>
            <A11yButton
              compact
              variant="outline"
              label="Kembali"
              onPress={() => setCheckoutOpen(false)}
            />
          </View>

          <A11yCard style={{ backgroundColor: palette.bgElevated }}>
            <A11yText
              variant="section"
              accessibilityLabel={`Total tagihan ${formatRpLisan(finalBillTotal)} dari ${totalItemsCount} item`}
            >
              Total Tagihan: {formatRp(finalBillTotal)}
            </A11yText>
            <A11yText variant="caption" color={palette.textSecondary}>
              {cart.map((c) => `${formatAngka(c.quantity)} ${c.unitLabel} ${c.name}${lineOptionsText(c) ? ` (${lineOptionsText(c)})` : ''}`).join(', ')}
            </A11yText>
          </A11yCard>

          {cartHasStaffTerms && state.operators.length > 0 ? (
            <View style={{ marginBottom: 14 }}>
              <A11yChoice<string>
                label="Siapa yang membeli?"
                value={staffBuyerId || 'pelanggan'}
                onChange={(v) => {
                  chooseBuyer(v === 'pelanggan' ? '' : v);
                  announceShort(v === 'pelanggan' ? 'Pelanggan, harga biasa' : 'Karyawan, harga karyawan');
                }}
                options={[
                  { value: 'pelanggan', label: 'Pelanggan, harga biasa' },
                  ...state.operators.map((o) => ({ value: o.id, label: `Karyawan: ${o.name}` })),
                ]}
              />
              {staffPricing ? (
                <A11yCard style={{ backgroundColor: palette.bgElevated }}>
                  <A11yText variant="body" bold>
                    Hitungan untuk {staffBuyer?.name}
                  </A11yText>
                  {staffPricing.explanations.map((t) => (
                    <A11yText key={t} variant="body">
                      {t}
                    </A11yText>
                  ))}
                  <A11yText variant="caption" color={palette.textSecondary}>
                    Hemat {formatRp(staffPricing.savings)} dari harga biasa. Jatah gratis tidak dihitung sebagai penjualan; modalnya dicatat sebagai biaya karyawan.
                  </A11yText>
                </A11yCard>
              ) : null}
            </View>
          ) : null}

          {priced.notes.length ? (
            <A11yCard style={{ backgroundColor: palette.bgElevated }}>
              {priced.notes.map((t) => (
                <A11yText key={t} variant="body">
                  {t}
                </A11yText>
              ))}
            </A11yCard>
          ) : null}
          <A11yButton
            variant="secondary"
            label="Tambah Biaya Lain"
            accessibilityHint="Ongkos jalan, ongkos kirim, atau biaya bungkus, sebagai baris sendiri di struk"
            onPress={() => setFeeOpen(true)}
            style={{ marginBottom: 12 }}
          />

          <A11yText variant="subheading" isHeader style={{ marginBottom: 8 }}>
            1. Pilih Metode Pembayaran
          </A11yText>
          <View style={styles.wrapRow}>
            {(
              [
                { id: 'tunai', label: 'Tunai' },
                { id: 'qris', label: 'QRIS' },
                { id: 'transfer', label: 'Transfer Bank' },
                { id: 'piutang_po', label: 'Bayar Nanti (Kasbon)' },
              ] as { id: PaymentMethod; label: string }[]
            ).map((m) => (
              <A11yButton
                key={m.id}
                variant="secondary"
                role="radio"
                selected={paymentMethod === m.id}
                label={m.label}
                onPress={() => {
                  setPaymentMethod(m.id);
                  setNameErr('');
                  setPaidInput('');
                  setPaidTouched(false);
                  setPaidErr('');
                  announceShort(`Metode ${m.label}`);
                }}
                style={{ marginRight: 8, marginBottom: 8 }}
              />
            ))}
          </View>

          <A11yChoice<string>
            label="Diskon"
            value={discountChoice}
            onChange={(v) => {
              setDiscountChoice(v);
              const promo = activePromos.find((p) => p.id === v);
              if (promo) {
                const calc = computeDiscount(billLines, specFromPromo(promo));
                announceShort(calc.applies ? `${promo.name}, diskon ${formatRpLisan(calc.total)}` : `${promo.name} tidak berlaku untuk isi keranjang`);
              }
            }}
            options={[
              { value: 'none', label: 'Tanpa diskon' },
              ...activePromos.map((p) => ({ value: p.id, label: p.name, description: describePromo(p, state.catalog) })),
              {
                value: 'manual',
                label: 'Diskon lain',
                description: activePromos.length
                  ? 'Ketik sendiri besar diskonnya'
                  : 'Ketik sendiri besar diskonnya. Promo yang sering dipakai bisa disimpan di Pengaturan, Diskon dan Promo.',
              },
            ]}
          />
          {discountChoice === 'manual' ? (
            <View>
              <A11yChoice<'rupiah' | 'persen'>
                label="Jenis diskon"
                horizontal
                value={manualKind}
                onChange={setManualKind}
                options={[
                  { value: 'rupiah', label: 'Rupiah' },
                  { value: 'persen', label: 'Persen' },
                ]}
              />
              <A11yField
                label={manualKind === 'persen' ? 'Besar diskon (persen)' : 'Besar diskon (Rp)'}
                keyboardType="numeric"
                value={discountInput}
                onChangeText={setDiscountInput}
              />
              <A11yField
                label="Nama diskon (boleh kosong)"
                placeholder="Misal: Pelanggan setia"
                value={discountLabelInput}
                onChangeText={setDiscountLabelInput}
              />
            </View>
          ) : null}
          {discountNote ? (
            <A11yText variant="caption" style={{ marginBottom: 12 }}>
              {discountNote}
            </A11yText>
          ) : null}

          <A11yField
            label={
              paymentMethod === 'piutang_po'
                ? 'Nama Pelanggan (wajib untuk bayar nanti)'
                : isPreorder
                ? 'Nama Pemesan (wajib untuk pesanan)'
                : 'Nama Pelanggan (boleh kosong, tercetak di struk)'
            }
            placeholder="Misal: Pak Budi / Ibu Rina"
            value={customerName}
            error={nameErr}
            onChangeText={(v) => {
              setCustomerName(v);
              setNameErr('');
            }}
          />

          <A11ySwitchRow
            label="Diserahkan nanti (pesanan)"
            description="Untuk barang atau jasa yang diambil atau dikirim nanti. Penjualan dihitung saat diserahkan."
            value={isPreorder}
            onValueChange={setIsPreorder}
          />
          {isPreorder ? (
            <View style={{ marginBottom: 8 }}>
              {shiftIsEvent && activeShift ? (
                <A11yChoice<string>
                  label="Dicatat untuk"
                  value={orderPlaceChosen}
                  onChange={setOrderPlace}
                  options={[
                    ...fixedPlaces.map((name) => ({
                      value: name,
                      label: name,
                      description: 'Pesanan dari luar acara. Tidak dihitung di laba acara, dan stoknya dari gudang.',
                    })),
                    {
                      value: activeShift.eventName,
                      label: activeShift.eventName,
                      description: 'Pesanan dari pengunjung acara ini. Dihitung di laba acara.',
                    },
                  ]}
                />
              ) : null}
              <A11yChoice<'0' | '1' | '2' | 'lain'>
                label={dueWords(billLines).label === 'Jadwal' ? 'Jadwal layanan' : 'Diambil atau dikirim'}
                horizontal
                value={dueChoice}
                onChange={setDueChoice}
                options={[
                  { value: '0', label: 'Hari ini' },
                  { value: '1', label: 'Besok' },
                  { value: '2', label: `Lusa, ${describeDueDay(dueDateFromToday(2))}` },
                  { value: 'lain', label: 'Tanggal lain' },
                ]}
              />
              {dueChoice === 'lain' ? (
                <A11yField label={dueWords(billLines).field} placeholder="Misal: 06-12-2026" value={dueDateText} onChangeText={setDueDateText} />
              ) : null}
              <A11yField label="Jam (boleh kosong)" placeholder="Misal: 14.00" keyboardType="numbers-and-punctuation" value={dueTimeText} onChangeText={setDueTimeText} />
              <A11yField label="Alamat kirim atau catatan (boleh kosong)" value={deliveryNoteText} onChangeText={setDeliveryNoteText} />
            </View>
          ) : null}

          {paymentMethod === 'tunai' ? (
            <View style={{ marginBottom: 14 }}>
              <A11yText variant="subheading" isHeader style={{ marginBottom: 8 }}>
                {isPreorder ? '2. Uang Tunai Diterima Sekarang' : '2. Nominal Uang Tunai Diterima'}
              </A11yText>
              {isPreorder ? (
                <A11yText variant="caption" style={{ marginBottom: 8 }}>
                  Bila baru uang muka, ketik uang yang diterima. Sisanya dibayar saat pesanan diserahkan.
                </A11yText>
              ) : null}
              <View style={styles.wrapRow}>
                {[
                  { label: `Uang Pas (${formatRp(finalBillTotal)})`, val: finalBillTotal },
                  ...suggestCashAmounts(finalBillTotal).map((v) => ({ label: formatRp(v), val: v })),
                ].map((opt) => (
                    <A11yButton
                      key={opt.label}
                      compact
                      variant="outline"
                      selected={paidAmountNum === opt.val}
                      label={opt.label}
                      onPress={() => handleQuickCashSelect(opt.val)}
                      style={{ marginRight: 8, marginBottom: 8 }}
                    />
                  ))}
              </View>

              <A11yField
                label="Atau Ketik Uang Tunai Diterima (Rp)"
                keyboardType="numeric"
                value={paidShown}
                error={paidErr}
                onChangeText={typePaid}
              />

              {preorderPartial ? null : (
              <A11yCard
                style={{
                  backgroundColor: isCashUnderpaid ? palette.dangerBg : palette.successBg,
                  borderColor: isCashUnderpaid ? palette.dangerBorder : palette.successBorder,
                }}
              >
                <A11yText
                  variant="section"
                  color={isCashUnderpaid ? palette.dangerText : palette.successText}
                  accessibilityLabel={
                    isCashUnderpaid
                      ? `Uang kurang ${formatRpLisan(finalBillTotal - paidAmountNum)}`
                      : `Kembalian ${formatRpLisan(calculatedChange)}`
                  }
                >
                  {isCashUnderpaid
                    ? `Kurang Bayar: ${formatRp(finalBillTotal - paidAmountNum)}`
                    : `Uang Kembalian: ${formatRp(calculatedChange)}`}
                </A11yText>
              </A11yCard>
              )}
            </View>
          ) : null}

          {isPreorder && (paymentMethod === 'qris' || paymentMethod === 'transfer') ? (
            <A11yField
              label={`Uang Diterima Sekarang lewat ${paymentMethod === 'qris' ? 'QRIS' : 'Transfer'} (Rp)`}
              helperText="Bila baru uang muka, ketik uang yang diterima. Sisanya dibayar saat pesanan diserahkan."
              keyboardType="numeric"
              value={paidShown}
              error={paidErr}
              onChangeText={typePaid}
            />
          ) : null}

          {preorderPartial ? (
            <A11yCard style={{ backgroundColor: palette.warnBg, borderColor: palette.warnBorder }}>
              <A11yText bold color={palette.warnText}>
                Uang muka {formatRp(paidAmountNum)}. Sisa dibayar saat diserahkan: {formatRp(finalBillTotal - paidAmountNum)}
              </A11yText>
            </A11yCard>
          ) : null}

          {paymentMethod === 'piutang_po' ? (
            <View>
              <A11yField
                label="Nomor WhatsApp Pemesan"
                keyboardType="phone-pad"
                placeholder="0812..."
                value={customerPhone}
                onChangeText={setCustomerPhone}
              />
              <A11yField
                label="Uang Muka / DP Diterima Saat Ini (Isi 0 jika belum bayar)"
                keyboardType="numeric"
                error={paidErr}
                value={paidShown}
                onChangeText={typePaid}
              />
              {paidAmountNum > 0 ? (
                <>
                  <A11yText variant="body" bold style={{ marginBottom: 6 }}>
                    DP dibayar lewat:
                  </A11yText>
                  <View style={styles.wrapRow}>
                    {state.wallets.map((w) => (
                      <A11yButton
                        key={w.id}
                        compact
                        variant="secondary"
                        role="radio"
                        selected={poDpWalletId === w.id}
                        label={w.name}
                        accessibilityLabel={`DP masuk ke ${w.name}`}
                        onPress={() => setPoDpWalletId(w.id)}
                        style={{ marginRight: 8, marginBottom: 8 }}
                      />
                    ))}
                  </View>
                </>
              ) : null}
              <A11yCard style={{ backgroundColor: palette.warnBg, borderColor: palette.warnBorder }}>
                <A11yText bold color={palette.warnText}>
                  Sisa Piutang Tercatat: {formatRp(Math.max(0, finalBillTotal - paidAmountNum))}
                </A11yText>
              </A11yCard>
            </View>
          ) : (
            <A11yField
              label="Nomor WhatsApp Pembeli (Opsional untuk Kirim Struk WA)"
              keyboardType="phone-pad"
              placeholder="0812..."
              value={customerPhone}
              onChangeText={setCustomerPhone}
            />
          )}

          {!isPreorder ? (
            <>
              <A11yChoice<'0' | '1' | 'lain'>
                label="Tanggal penjualan"
                horizontal
                value={saleDay}
                onChange={setSaleDay}
                options={[
                  { value: '0', label: 'Hari ini' },
                  { value: '1', label: 'Kemarin, lupa dicatat' },
                  { value: 'lain', label: 'Tanggal lain' },
                ]}
              />
              {saleDay === 'lain' ? (
                <A11yField label="Tanggal penjualan" placeholder="Misal: 09-12-2026" value={saleDateText} onChangeText={setSaleDateText} />
              ) : null}
              {saleDay !== '0' ? (
                <A11yText variant="caption" style={{ marginBottom: 8 }}>
                  Nota masuk laporan tanggal itu dan tidak dihitung di laci shift sekarang. Waktu pencatatannya tetap disimpan.
                </A11yText>
              ) : null}
            </>
          ) : null}

          <A11yField
            label="Catatan Transaksi (Opsional)"
            placeholder="Catatan tambahan nota..."
            value={saleNotes}
            onChangeText={setSaleNotes}
          />

          <A11yButton
            variant="primary"
            disabled={isCashUnderpaid}
            label={`Selesaikan Transaksi (${formatRp(finalBillTotal)})`}
            accessibilityHint="Menyimpan penjualan, memotong stok, dan mencetak struk bila cetak otomatis aktif"
            onPress={handleCompleteSale}
            style={{ marginTop: 10 }}
          />
        </ScrollView>
        </A11ySheetBackdrop>
      </Modal>

      {/* MODAL BUKTI TRANSAKSI SELESAI + CETAK BLUETOOTH / KIRIM WA */}
      <Modal
        visible={Boolean(completedSale)}
        animationType="fade"
        transparent={true}
        onRequestClose={() => setCompletedSale(null)}
      >
        <A11ySheetBackdrop>
          <View
            accessibilityViewIsModal={true}
            style={[
              styles.modalSheet,
              { backgroundColor: palette.bgSurface, borderColor: palette.borderStrong },
            ]}
          >
          {/* Bisa digulir: saat keyboard muncul atau huruf besar, kolom paling atas tetap bisa dijangkau */}
          <ScrollView contentContainerStyle={styles.modalSheetContent} keyboardShouldPersistTaps="handled">
            {completedSale ? (
              <>
                <A11yText variant="title" isHeader style={{ marginBottom: 6 }}>
                  Transaksi Berhasil!
                </A11yText>
                <A11yText variant="body" color={palette.textSecondary} style={{ marginBottom: 12 }}>
                  Nota {completedSale.invoiceNumber} • Total {formatRp(completedSale.totalAmount)}
                </A11yText>

                {completedSale.paymentMethod === 'tunai' ? (
                  <A11yCard
                    style={{
                      backgroundColor: palette.successBg,
                      borderColor: palette.successBorder,
                    }}
                  >
                    <A11yText variant="section" color={palette.successText}>
                      Kembalian Tunai: {formatRp(completedSale.changeAmount)}
                    </A11yText>
                  </A11yCard>
                ) : null}

                {printStatusBanner ? (
                  <A11yText variant="caption" color={palette.textSecondary} style={{ marginBottom: 10 }}>
                    Status Printer: {printStatusBanner}
                  </A11yText>
                ) : null}

                <A11yButton
                  variant="secondary"
                  label={`Cetak Nota Bluetooth (${printer.paperWidth}mm)`}
                  onPress={async () => {
                    const res = await printSaleReceiptBluetooth(completedSale, printer);
                    setPrintStatusBanner(res.message);
                    notify(res.message, res.ok ? 'success' : 'error');
                  }}
                  style={{ marginBottom: 10 }}
                />

                <A11yButton
                  variant="outline"
                  label="Kirim Struk via WhatsApp"
                  accessibilityHint={
                    canShareReceiptImage()
                      ? 'Mengirim gambar struk beserta teksnya yang bisa dibaca pembaca layar'
                      : 'Mengirim struk dalam bentuk teks'
                  }
                  onPress={async () => {
                    if (canShareReceiptImage() && receiptShotRef.current) {
                      try {
                        const uri = await captureRef(receiptShotRef, { format: 'png', quality: 1, result: 'tmpfile' });
                        const res = await shareReceiptImage(uri, completedSale, printer, completedSale.customerPhone);
                        notify(res.message, res.ok ? 'success' : 'error');
                        return;
                      } catch {
                        notify('Gambar struk gagal dibuat, struk dikirim sebagai teks', 'error');
                      }
                    }
                    await shareReceiptViaWhatsApp(completedSale, printer, completedSale.customerPhone);
                  }}
                  style={{ marginBottom: 12 }}
                />

                {/* Struk untuk dijadikan gambar, di luar layar */}
                <View pointerEvents="none" style={styles.offscreen}>
                  <ReceiptSnapshot ref={receiptShotRef} sale={completedSale} printer={printer} />
                </View>

                <A11yButton
                  variant="primary"
                  label="Transaksi Baru (Tutup)"
                  onPress={() => setCompletedSale(null)}
                />
              </>
            ) : null}
          </ScrollView>
          </View>
        </A11ySheetBackdrop>
      </Modal>

      <WasteSheet visible={wasteOpen} onClose={() => setWasteOpen(false)} eventName={activeShift?.eventName} />

      {/* MODAL BUKA / TUTUP SHIFT KASIR */}
      <Modal
        visible={shiftModalOpen}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setShiftModalOpen(false)}
      >
        <A11ySheetBackdrop>
          <View
            accessibilityViewIsModal={true}
            style={[
              styles.modalSheet,
              { backgroundColor: palette.bgSurface, borderColor: palette.borderStrong },
            ]}
          >
          {/* Bisa digulir: saat keyboard muncul atau huruf besar, kolom paling atas tetap bisa dijangkau */}
          <ScrollView contentContainerStyle={styles.modalSheetContent} keyboardShouldPersistTaps="handled">
            <A11yText variant="section" isHeader style={{ marginBottom: 12 }}>
              {activeShift ? 'Tutup Shift dan Hitung Uang' : 'Buka Shift Kasir Baru'}
            </A11yText>

            {activeShift ? (
              <>
                <A11yText variant="body" style={{ marginBottom: 10 }}>
                  Lokasi: {activeShift.eventName} | Modal Awal Laci: {formatRp(activeShift.openingCash)}
                </A11yText>
                <A11yField
                  label="Total Tunai Aktual di Laci (Rp)"
                  accessibilityHint="Hitung semua uang tunai di laci kasir, lalu ketik jumlahnya. Aplikasi akan membandingkannya dengan catatan penjualan."
                  keyboardType="numeric"
                  value={shiftCashInput}
                  onChangeText={setShiftCashInput}
                />
                <A11yButton
                  variant="secondary"
                  label="Catat Sisa Barang Rusak atau Dibuang"
                  accessibilityHint="Untuk barang yang tidak bisa dijual lagi. Barang yang masih bagus tidak perlu dicatat."
                  onPress={() => setWasteOpen(true)}
                  style={{ marginBottom: 12 }}
                />
                <View style={styles.stepperRow}>
                  <A11yButton
                    variant="outline"
                    label="Batal"
                    onPress={() => setShiftModalOpen(false)}
                    style={{ flex: 1, marginRight: 8 }}
                  />
                  <A11yButton
                    variant="primary"
                    label="Tutup Shift"
                    onPress={() => {
                      if (!shiftCashInput.trim()) {
                        notify('Hitung dulu uang tunai di laci, lalu isi jumlahnya. Isi 0 bila laci kosong.', 'error');
                        return;
                      }
                      const actual = parseInt(shiftCashInput.replace(/\D/g, '') || '0', 10);
                      closeActiveShift(actual);
                      setShiftModalOpen(false);
                      notify('Shift kasir berhasil ditutup', 'success');
                    }}
                    style={{ flex: 1 }}
                  />
                </View>
              </>
            ) : (
              <>
                <A11yField
                  label="Nama Kasir Bertugas"
                  value={shiftCashierInput}
                  onChangeText={setShiftCashierInput}
                />
                <A11yField
                  label="Nama Lokasi atau Acara"
                  helperText="Pakai nama yang sama untuk acara yang sama, supaya penjualan dan biayanya terkumpul di Bagi Hasil Acara."
                  value={shiftEventInput}
                  onChangeText={setShiftEventInput}
                />
                {pastPlaces.length > 0 ? (
                  <A11yChoice<string>
                    label="Atau pilih tempat yang pernah dipakai"
                    value={pastPlaces.some((p) => p.name === shiftEventInput.trim()) ? shiftEventInput.trim() : null}
                    onChange={setShiftEventInput}
                    options={pastPlaces.map((p) => ({
                      value: p.name,
                      label: `${p.name}, ${p.kind === 'lokasi' ? 'lokasi tetap' : 'acara'}`,
                    }))}
                  />
                ) : null}
                {typedPlaceIsNew ? (
                  <A11yChoice<'acara' | 'lokasi'>
                    label={`${shiftEventInput.trim()} itu tempat apa?`}
                    value={newPlaceKind}
                    onChange={setNewPlaceKind}
                    options={[
                      { value: 'acara', label: 'Acara', description: 'Bazar, pernikahan, pameran. Muncul di Bagi Hasil Acara.' },
                      { value: 'lokasi', label: 'Lokasi tetap', description: 'Outlet, toko, atau lapak harian.' },
                    ]}
                  />
                ) : null}
                <A11yField
                  label="Modal Uang Kembalian Awal di Laci (Rp)"
                  helperText="Kosongkan bila laci kosong."
                  keyboardType="numeric"
                  value={shiftCashInput}
                  onChangeText={setShiftCashInput}
                />
                <A11yText variant="body" bold style={{ marginBottom: 6 }}>
                  Sumber Pemotongan Stok Bahan:
                </A11yText>
                <View style={[styles.stepperRow, { marginBottom: 14 }]}>
                  <A11yButton
                    compact
                    variant="secondary"
                    role="radio"
                    selected={shiftStockSource === 'booth'}
                    label="Stok Toko/Stan"
                    onPress={() => setShiftStockSource('booth')}
                    style={{ flex: 1, marginRight: 8 }}
                  />
                  <A11yButton
                    compact
                    variant="secondary"
                    role="radio"
                    selected={shiftStockSource === 'basecamp'}
                    label="Gudang"
                    onPress={() => setShiftStockSource('basecamp')}
                    style={{ flex: 1 }}
                  />
                </View>
                <View style={styles.stepperRow}>
                  <A11yButton
                    variant="outline"
                    label="Batal"
                    onPress={() => setShiftModalOpen(false)}
                    style={{ flex: 1, marginRight: 8 }}
                  />
                  <A11yButton
                    variant="primary"
                    label="Mulai Buka Kasir"
                    onPress={() => {
                      const modalAwal = parseInt(shiftCashInput.replace(/\D/g, '') || '0', 10);
                      if (typedPlaceIsNew) addPlannedEvent(shiftEventInput.trim(), { kind: newPlaceKind });
                      openNewShift(shiftCashierInput, shiftEventInput.trim() || DEFAULT_PLACE, modalAwal, shiftStockSource);
                      setShiftModalOpen(false);
                      notify('Shift kasir baru dibuka', 'success');
                    }}
                    style={{ flex: 1 }}
                  />
                </View>
              </>
            )}
          </ScrollView>
          </View>
        </A11ySheetBackdrop>
      </Modal>

      <MenuItemEditor visible={menuEditorOpen} onClose={() => setMenuEditorOpen(false)} />
      <SalesHistorySheet
        visible={historyOpen}
        onClose={() => setHistoryOpen(false)}
        cashierName={activeShift?.cashierName}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  reprintBar: {
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
  },
  offscreen: {
    position: 'absolute',
    left: -10000,
    top: 0,
  },
  reprintButtons: {
    flexDirection: 'row',
  },
  filterRow: {
    paddingVertical: 6,
    marginBottom: 8,
  },
  menuTapZone: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  qtyBadge: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1.5,
    minWidth: 84,
    alignItems: 'center',
  },
  cartInlineControls: {
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
  },
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  wrapRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginBottom: 8,
  },
  bottomBarWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderTopWidth: 2,
  },
  bottomBarRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  swipeSummaryCard: {
    flex: 1,
    borderRadius: 12,
    borderWidth: 2,
    paddingHorizontal: 16,
    paddingVertical: 10,
    justifyContent: 'center',
  },
  modalSheet: {
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    borderTopWidth: 2,
    maxHeight: '92%',
  },
  modalSheetContent: {
    padding: 18,
  },
});
