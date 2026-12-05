import React, { useMemo, useState } from 'react';
import { Linking, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useKmhStore } from '../context/KmhStoreContext';
import {
  A11ySheetBackdrop,
  A11yButton,
  A11yCard,
  A11yChoice,
  A11yField,
  A11yText,
  useAccessibleTheme, A11yGroup, A11ySwitchRow } from '../components/A11yPrimitives';
import { NEW_PACK, UnitQtyField } from '../components/UnitQtyField';
import { baseUnitName, convertQtyText, defaultPurchaseUnit, describeUnit, findUnit, formatQty, materialUnits, priceUnit, splitIntoPacks, standardFactor, toBaseQty, unitChoices } from '../utils/units';
import { RawMaterial } from '../types/models';
import { formatAngka, formatRp, formatWaktuSingkat, parseDecimalInput } from '../utils/formatters';
import { describeIntermediate, isIntermediateMaterial, isLowStock, unitCostOfMaterial } from '../utils/bom';
import { confirmAction, confirmWalletShortfall, notify } from '../services/a11yFeedback';
import { actorName, PERSONAL_WALLET, PERSONAL_WALLET_LABEL, walletIdOfType } from '../utils/defaults';
import { MUTATION_LABELS } from '../utils/stockLedger';
import { ShowMoreButton, usePaged } from '../components/ShowMore';
import { ProductionSheet } from '../components/ProductionSheet';
import { describeShelf, shelfStatus } from '../utils/production';
import { actionProps, ItemAction, OptionsButton, useActionSheet } from '../components/actions';

export const SupplyChainScreen: React.FC = () => {
  const {
    state,
    walletBalances,
    restockRawMaterial,
    transferStockBasecampBooth,
    recordStockOpnameAdjustment,
    addRawMaterial,
    addSupplier,
    setMaterialMinStock,
    addMaterialPackUnit,
    removeMaterialPackUnit,
    setBlockSaleWhenOut,
    addManualCashEntry,
  } = useKmhStore();
  const mutPage = usePaged(state.stockMutations);
  const actionSheet = useActionSheet();
  const { palette } = useAccessibleTheme();

  const [tab, setTab] = useState<'stok_bahan' | 'supplier' | 'riwayat_mutasi'>(
    'stok_bahan'
  );

  // Modal Belanja Bahan (Restock + Konversi Satuan + Moving Average Cost)
  const [restockTarget, setRestockTarget] = useState<RawMaterial | null>(null);
  const [packCountInput, setPackCountInput] = useState('1');
  const [packPriceInput, setPackPriceInput] = useState('');
  const [restockDest, setRestockDest] = useState<'basecamp' | 'booth'>('basecamp');
  const [restockPayMode, setRestockPayMode] = useState<'lunas_kas' | 'tempo_utang'>('lunas_kas');
  const [restockWalletId, setRestockWalletId] = useState(() => walletIdOfType(state.wallets, 'bank'));
  const [restockFifoNote, setRestockFifoNote] = useState('');
  const [restockUnit, setRestockUnit] = useState('');
  const [restockErr, setRestockErr] = useState('');
  const [newPackName, setNewPackName] = useState('');
  const [newPackQty, setNewPackQty] = useState('');
  const [newPackOf, setNewPackOf] = useState('');

  // Modal Mutasi Stok Gudang <-> Toko/Stan
  const [transferTarget, setTransferTarget] = useState<RawMaterial | null>(null);
  const [transferQtyInput, setTransferQtyInput] = useState('');
  const [transferDir, setTransferDir] = useState<'to_booth' | 'to_basecamp'>('to_booth');
  const [transferErr, setTransferErr] = useState('');
  const [transferUnit, setTransferUnit] = useState('');

  // Modal Hitung Ulang Stok / Catat Bahan Rusak (Waste)
  const [opnameTarget, setOpnameTarget] = useState<RawMaterial | null>(null);
  const [opnameBaseInput, setOpnameBaseInput] = useState('0');
  const [opnameBoothInput, setOpnameBoothInput] = useState('0');
  const [opnameReasonInput, setOpnameReasonInput] = useState('');
  const [opnameUnit, setOpnameUnit] = useState('');
  /** Hitung ulang beberapa tingkat dalam satu baris: jumlah per kemasan, per tempat. Sisanya di kolom utama. */
  const [opnamePacks, setOpnamePacks] = useState<{ basecamp: Record<string, string>; booth: Record<string, string> }>({ basecamp: {}, booth: {} });

  // Modal Tambah Bahan Baru & Supplier Baru
  const [newMatOpen, setNewMatOpen] = useState(false);
  const [matName, setMatName] = useState('');
  const [matPurchaseUnit, setMatPurchaseUnit] = useState('kg');
  const [matRecipeUnit, setMatRecipeUnit] = useState('gram');
  const [matFactor, setMatFactor] = useState('');
  const [matPackPrice, setMatPackPrice] = useState('');
  const [matMinAlert, setMatMinAlert] = useState('');
  const [alertTarget, setAlertTarget] = useState<RawMaterial | null>(null);
  const [alertInput, setAlertInput] = useState('');
  const [alertUnit, setAlertUnit] = useState('');
  const openAlert = (mat: RawMaterial) => {
    setAlertInput(mat.minStockAlert > 0 ? String(mat.minStockAlert).replace('.', ',') : '');
    setAlertUnit(baseUnitName(mat));
    setAlertTarget(mat);
  };

  // Atur Kemasan: daftar kemasan bahan, tambah, ubah isi, dan hapus.
  const [packTargetId, setPackTargetId] = useState<string | null>(null);
  const packTarget = packTargetId ? state.materials.find((m) => m.id === packTargetId) || null : null;
  const [packName, setPackName] = useState('');
  const [packQty, setPackQty] = useState('');
  const [packOf, setPackOf] = useState('');
  const [packErr, setPackErr] = useState('');
  const openPacks = (mat: RawMaterial) => {
    setPackTargetId(mat.id);
    setPackName('');
    setPackQty('');
    setPackOf(baseUnitName(mat));
    setPackErr('');
  };
  const savePack = () => {
    if (!packTarget) return;
    const qty = parseDecimalInput(packQty);
    const of = findUnit(packTarget, packOf)?.factor || 0;
    if (!packName.trim() || !(qty > 0) || !(of > 0)) {
      const msg = 'Isi nama kemasan dan isinya, misalnya dus berisi 24 botol';
      setPackErr(msg);
      notify(msg, 'error');
      return;
    }
    addMaterialPackUnit(packTarget.id, { name: packName.trim(), factor: qty * of, contains: qty, containsUnit: findUnit(packTarget, packOf)?.name || packOf });
    notify(`Kemasan disimpan: 1 ${packName.trim()} berisi ${formatQty(packTarget, qty * of, { spoken: true })}`, 'success');
    setPackName('');
    setPackQty('');
  };

  const [newSupOpen, setNewSupOpen] = useState(false);
  const [production, setProduction] = useState<{ open: boolean; target: { kind: 'material' | 'item'; id: string } | null }>({ open: false, target: null });
  const openProduction = (target: { kind: 'material' | 'item'; id: string } | null) => setProduction({ open: true, target });
  const [supName, setSupName] = useState('');
  const [supPhone, setSupPhone] = useState('');
  const [supNote, setSupNote] = useState('');

  const lowStockMaterials = useMemo(
    () =>
      state.materials.filter(
        (m) => !isIntermediateMaterial(m) && isLowStock(m)
      ),
    [state.materials]
  );

  const openRestockModal = (mat: RawMaterial) => {
    setRestockTarget(mat);
    setPackCountInput('1');
    const unit = defaultPurchaseUnit(mat);
    setRestockUnit(unit);
    setPackPriceInput(suggestPrice(mat, unit));
    setRestockFifoNote(mat.fifoBatchInfo || '');
    setRestockErr('');
    setNewPackName('');
    setNewPackQty('');
    setNewPackOf(baseUnitName(mat));
  };

  /** Saran harga per satuan dari modal rata-rata sekarang. Kosong bila belum ada modal. */
  const suggestPrice = (mat: RawMaterial, unit: string): string => {
    const f = findUnit(mat, unit)?.factor;
    const perBase = mat.costPerRecipeUnit > 0 ? mat.costPerRecipeUnit : mat.conversionFactor > 0 ? mat.lastPurchasePackPrice / mat.conversionFactor : 0;
    return f && perBase > 0 ? String(Math.round(perBase * f)) : '';
  };

  /** Satuan belanja yang dipilih, termasuk kemasan baru yang sedang diisi. */
  const restockUnitInfo = (mat: RawMaterial): { name: string; factor: number } | null => {
    if (restockUnit === NEW_PACK) {
      const qty = parseDecimalInput(newPackQty);
      const of = findUnit(mat, newPackOf)?.factor || 0;
      return newPackName.trim() && qty > 0 && of > 0 ? { name: newPackName.trim(), factor: qty * of } : null;
    }
    const u = findUnit(mat, restockUnit);
    return u ? { name: u.name, factor: u.factor } : null;
  };

  /** Kalimat pratinjau: jumlah dalam satuan dasar dan harga per satuan, dibacakan sebelum disimpan. */
  const restockPreview = (mat: RawMaterial): string => {
    const unit = restockUnitInfo(mat);
    const count = parseDecimalInput(packCountInput);
    if (!unit || !(count > 0)) return '';
    const price = Math.max(0, parseInt(packPriceInput.replace(/\D/g, '') || '0', 10));
    const base = count * unit.factor;
    const pu = priceUnit(mat);
    const parts = [`${formatAngka(count)} ${unit.name}, sama dengan ${formatQty(mat, base, { spoken: true })}.`];
    if (restockUnit === NEW_PACK) parts.unshift(`1 ${unit.name} berisi ${formatQty(mat, unit.factor, { spoken: true })}.`);
    if (price > 0) parts.push(`Total ${formatRp(count * price)}. Harga per ${pu.spoken} ${formatRp(Math.round((price / unit.factor) * pu.factor))}.`);
    return parts.join(' ');
  };

  const openTransfer = (mat: RawMaterial) => {
    setTransferTarget(mat);
    setTransferQtyInput('');
    setTransferErr('');
    setTransferUnit(baseUnitName(mat));
  };

  const openOpname = (mat: RawMaterial) => {
    setOpnameTarget(mat);
    // Stok sekarang dipecah ke kemasan, mis. 2 dus dan 5 botol, supaya tinggal dicocokkan dengan hitungan.
    // Sisa ditulis dalam kg atau liter bila bahannya berat atau cair, mis. 12,5 kg, bukan 12.500 gram.
    const restUnit = priceUnit(mat).name;
    const fill = (qty: number) => {
      const sp = splitIntoPacks(mat, qty);
      const restBase = String(Math.round(sp.rest * 10000) / 10000).replace('.', ',');
      return {
        packs: Object.fromEntries(sp.packs.map((p) => [p.name, p.count ? String(p.count) : ''])),
        rest: convertQtyText(mat, restBase, baseUnitName(mat), restUnit, parseDecimalInput),
      };
    };
    const gb = fill(mat.stockBasecamp);
    const tk = fill(mat.stockBooth);
    setOpnameBaseInput(gb.rest);
    setOpnameBoothInput(tk.rest);
    setOpnamePacks({ basecamp: gb.packs, booth: tk.packs });
    setOpnameReasonInput('');
    setOpnameUnit(restUnit);
  };

  const handleConfirmRestock = async () => {
    if (!restockTarget) return;
    const fail = (msg: string) => {
      setRestockErr(msg);
      notify(msg, 'error');
    };
    const unit = restockUnitInfo(restockTarget);
    if (!unit) {
      fail(restockUnit === NEW_PACK ? 'Isi nama kemasan dan isinya, misalnya karung berisi 50 kilogram' : 'Pilih satuan belanja');
      return;
    }
    const count = parseDecimalInput(packCountInput);
    if (!(count > 0)) {
      fail(`Isi berapa ${unit.name} yang dibeli`);
      return;
    }
    const price = Math.max(0, parseInt(packPriceInput.replace(/\D/g, '') || '0', 10));
    // Harga per satuan jauh berbeda dari modal sekarang: kemungkinan satuannya salah pilih.
    if (price > 0 && restockTarget.costPerRecipeUnit > 0) {
      const ratio = price / unit.factor / restockTarget.costPerRecipeUnit;
      if (ratio > 5 || ratio < 0.2) {
        const usual = formatRp(Math.round(restockTarget.costPerRecipeUnit * unit.factor));
        const ok = await confirmAction(
          'Satuannya sudah benar?',
          `Harga ${formatRp(price)} per ${unit.name} jauh berbeda dari biasanya, sekitar ${usual} per ${unit.name}. Periksa lagi satuan dan harganya.`,
          'Sudah Benar',
          false
        );
        if (!ok) return;
      }
    }
    // Harga kosong membuat modal rata-rata turun dan laba terlihat lebih besar: tanya dulu.
    if (price <= 0) {
      const free = await confirmAction(
        'Harga belum diisi',
        `Catat ${restockTarget.name} sebagai barang gratis, tanpa modal? Bila dibeli, batalkan lalu isi harganya.`,
        'Catat Gratis',
        false
      );
      if (!free) return;
    }
    // Uang pribadi: dicatat sebagai setoran modal ke laci tunai, lalu belanja dibayar dari sana.
    const personal = restockPayMode === 'lunas_kas' && restockWalletId === PERSONAL_WALLET;
    const payWalletId = personal ? walletIdOfType(state.wallets, 'tunai') : restockWalletId;
    if (restockPayMode === 'lunas_kas' && !personal) {
      const w = state.wallets.find((x) => x.id === restockWalletId);
      if (w && !(await confirmWalletShortfall(w.name, walletBalances[w.id] || 0, Math.round(count * price)))) return;
    }
    if (personal && count * price > 0) {
      addManualCashEntry({
        direction: 'in',
        activity: 'pendanaan',
        category: 'modal_dan_hibah',
        unitId: 'all',
        walletId: payWalletId,
        amount: Math.round(count * price),
        description: `Uang pribadi untuk belanja ${restockTarget.name}`,
        recordedBy: actorName(state),
      });
    }
    const sup = state.suppliers.find((s) => s.id === restockTarget.supplierId);
    if (restockUnit === NEW_PACK) {
      // Kemasan baru diingat untuk belanja berikutnya.
      addMaterialPackUnit(restockTarget.id, {
        name: unit.name,
        factor: unit.factor,
        contains: parseDecimalInput(newPackQty),
        containsUnit: findUnit(restockTarget, newPackOf)?.name || newPackOf,
      });
    }
    restockRawMaterial({
      rawMaterialId: restockTarget.id,
      packCount: count,
      pricePerPack: price,
      destination: restockDest,
      paymentMode: restockPayMode,
      walletId: payWalletId,
      supplierName: sup?.name || 'Pemasok Umum',
      fifoNote: restockFifoNote,
      recordedBy: actorName(state),
      unit,
    });
    setRestockTarget(null);
    notify(`Belanja ${formatAngka(count)} ${unit.name} ${restockTarget.name} dicatat, stok bertambah ${formatQty(restockTarget, count * unit.factor, { spoken: true })}`, 'success');
  };

  const handleConfirmTransfer = () => {
    if (!transferTarget) return;
    const qty = Math.max(0, toBaseQty(transferTarget, parseDecimalInput(transferQtyInput), transferUnit));
    const fail = (msg: string) => {
      setTransferErr(msg);
      notify(msg, 'error');
    };
    if (qty <= 0) {
      fail('Isi jumlah yang dipindahkan');
      return;
    }
    // Yang bisa dipindah hanya stok yang ada di tempat asal; pesan menyebut jumlah yang benar-benar pindah.
    const mat = state.materials.find((m) => m.id === transferTarget.id) || transferTarget;
    const from = transferDir === 'to_booth' ? 'gudang' : 'toko atau stan';
    const available = Math.max(0, transferDir === 'to_booth' ? mat.stockBasecamp : mat.stockBooth);
    if (available <= 0) {
      fail(`Stok ${mat.name} di ${from} kosong, jadi tidak ada yang bisa dipindah.`);
      return;
    }
    const moved = Math.min(qty, available);
    transferStockBasecampBooth(transferTarget.id, moved, transferDir);
    setTransferTarget(null);
    notify(
      moved < qty
        ? `Hanya ${formatQty(mat, moved, { spoken: true })} yang dipindah, karena stok di ${from} tinggal segitu.`
        : `${formatQty(mat, moved, { spoken: true })} ${mat.name} dipindah`,
      moved < qty ? 'info' : 'success'
    );
  };

  const handleConfirmOpname = () => {
    if (!opnameTarget) return;
    const packsTotal = (loc: 'basecamp' | 'booth') =>
      splitIntoPacks(opnameTarget, 0).packs.reduce((a, p) => a + (parseDecimalInput(opnamePacks[loc][p.name] || '') || 0) * p.factor, 0);
    const actualBase = Math.max(0, packsTotal('basecamp') + toBaseQty(opnameTarget, parseDecimalInput(opnameBaseInput) || 0, opnameUnit));
    const actualBooth = Math.max(0, packsTotal('booth') + toBaseQty(opnameTarget, parseDecimalInput(opnameBoothInput) || 0, opnameUnit));
    recordStockOpnameAdjustment(
      opnameTarget.id,
      actualBase,
      actualBooth,
      opnameReasonInput || 'Stok opname rutin'
    );
    setOpnameTarget(null);
    notify('Hasil hitung ulang stok disimpan', 'success');
  };

  // Racikan (bahan olahan) tidak dibeli, tapi dibuat: tindakan utamanya Catat Produksi.
  const mixActions = (mat: RawMaterial): ItemAction[] => [
    { key: 'produksi', label: 'Catat produksi', onPress: () => openProduction({ kind: 'material', id: mat.id }) },
    { key: 'pindah', label: 'Pindah stok gudang dan toko', onPress: () => openTransfer(mat) },
    { key: 'hitung', label: 'Hitung ulang stok atau catat yang dibuang', onPress: () => openOpname(mat) },
  ];

  const matActions = (mat: RawMaterial): ItemAction[] => [
    { key: 'belanja', label: 'Catat belanja masuk', onPress: () => openRestockModal(mat) },
    { key: 'pindah', label: 'Pindah stok gudang dan toko', onPress: () => openTransfer(mat) },
    { key: 'hitung', label: 'Hitung ulang stok atau catat bahan rusak', onPress: () => openOpname(mat) },
    { key: 'batas', label: 'Atur batas stok menipis', onPress: () => openAlert(mat) },
    { key: 'kemasan', label: 'Atur kemasan', onPress: () => openPacks(mat) },
  ];

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.bgPage }}
      contentContainerStyle={{ padding: 14, paddingBottom: 48 }}
      keyboardShouldPersistTaps="handled"
    >

      <A11ySwitchRow
        label="Tolak penjualan bila bahan habis"
        description="Bawaannya mati: penjualan tetap dicatat walau stok tercatat habis, lalu Kasir memberi tahu supaya stok diperiksa."
        value={Boolean(state.blockSaleWhenOut)}
        onValueChange={(on) => {
          setBlockSaleWhenOut(on);
          notify(on ? 'Penjualan ditolak bila bahan tercatat habis' : 'Penjualan tetap dicatat walau bahan tercatat habis', 'success');
        }}
      />

      {/* PERINGATAN REORDER POINT (STOK MENIPIS) */}
      {lowStockMaterials.length > 0 ? (
        <A11yCard
          style={{
            backgroundColor: palette.warnBg,
            borderColor: palette.warnBorder,
          }}
        >
          <A11yText variant="subheading" isHeader color={palette.warnText}>
            Peringatan Belanja Ulang ({lowStockMaterials.length} Bahan Menipis)
          </A11yText>
          {lowStockMaterials.map((m) => (
            <A11yText key={m.id} variant="caption" color={palette.warnText}>
              {m.name}: sisa {formatQty(m, m.stockBasecamp + m.stockBooth)}
              {m.stockBasecamp + m.stockBooth < 0
                ? ', stok minus. Mungkin ada belanja yang belum dicatat.'
                : ` (batas aman ${formatQty(m, m.minStockAlert)})`}
            </A11yText>
          ))}
        </A11yCard>
      ) : null}

      <View style={styles.wrapRow} accessibilityRole="tablist">
        <A11yButton
          compact
          variant="secondary"
          role="tab"
          selected={tab === 'stok_bahan'}
          label="Stok Bahan"
          onPress={() => setTab('stok_bahan')}
          style={{ marginRight: 8, marginBottom: 8 }}
        />
        <A11yButton
          compact
          variant="secondary"
          role="tab"
          selected={tab === 'supplier'}
          label={`Pemasok (${state.suppliers.length})`}
          onPress={() => setTab('supplier')}
          style={{ marginRight: 8, marginBottom: 8 }}
        />
        <A11yButton
          compact
          variant="secondary"
          role="tab"
          selected={tab === 'riwayat_mutasi'}
          label="Riwayat Stok"
          onPress={() => setTab('riwayat_mutasi')}
          style={{ marginBottom: 8 }}
        />
      </View>

      {tab === 'stok_bahan' ? (
        <>
          <A11yButton
            compact
            variant="primary"
            label="+ Tambah Jenis Bahan Baku / Kemasan"
            onPress={() => setNewMatOpen(true)}
            style={{ marginBottom: 8 }}
          />
          <A11yButton
            compact
            variant="secondary"
            label="Catat Produksi"
            accessibilityHint="Racikan atau botolan yang dibuat lebih dulu, misalnya susu cream atau kopi botol"
            onPress={() => openProduction(null)}
            style={{ marginBottom: 12 }}
          />

          {state.materials.map((mat) => {
            if (isIntermediateMaterial(mat)) {
              const mixQty = Math.round((mat.stockBasecamp + mat.stockBooth) * 100) / 100;
              const shelf = shelfStatus(state.stockMutations, { kind: 'material', id: mat.id, shelfLifeDays: mat.shelfLifeDays });
              const shelfText = shelf ? describeShelf(shelf, mat.recipeUnit) : '';
              const stockText =
                mixQty !== 0
                  ? `Stok ${formatAngka(mixQty)} ${mat.recipeUnit}. Gudang ${formatAngka(mat.stockBasecamp)}, toko ${formatAngka(mat.stockBooth)}`
                  : 'Belum ada stok produksi. Saat terjual, bahan dasarnya yang dipotong.';
              return (
                <A11yCard key={mat.id} style={{ borderColor: shelf?.status === 'lewat' ? palette.warnBorder : palette.border, borderWidth: shelf?.status === 'lewat' ? 2.5 : 1.5 }}>
                  <Pressable
                    accessible
                    accessibilityRole="button"
                    accessibilityLabel={`${mat.name}, racikan. ${stockText}. ${shelfText}`}
                    accessibilityHint="Ketuk dua kali untuk mencatat produksi"
                    onPress={() => openProduction({ kind: 'material', id: mat.id })}
                    {...actionProps(actionSheet, mat.name, mixActions(mat))}
                  >
                    <A11yGroup>
                      <A11yText variant="subheading">{mat.name} (racikan)</A11yText>
                      <A11yText variant="caption" color={palette.textSecondary}>
                        Resep: {describeIntermediate(mat, state.materials)} • Modal sekarang {formatRp(unitCostOfMaterial(mat.id, state.materials))}/{mat.recipeUnit}
                      </A11yText>
                      <View style={[styles.stockBox, { backgroundColor: palette.bgElevated }]}>
                        <A11yText variant="body" bold>
                          {mixQty !== 0 ? `Stok: ${formatAngka(mixQty)} ${mat.recipeUnit}` : 'Belum ada stok produksi'}
                        </A11yText>
                        <A11yText variant="caption" color={palette.textSecondary}>
                          {mixQty !== 0
                            ? `Gudang: ${formatAngka(mat.stockBasecamp)} ${mat.recipeUnit} | Toko/Stan: ${formatAngka(mat.stockBooth)} ${mat.recipeUnit}`
                            : 'Saat terjual, bahan dasarnya yang dipotong.'}
                        </A11yText>
                        {shelfText ? <A11yText variant="caption">{shelfText}</A11yText> : null}
                      </View>
                    </A11yGroup>
                  </Pressable>
                  <View style={{ flexDirection: 'row', justifyContent: 'flex-end', marginTop: 8 }}>
                    <OptionsButton title={mat.name} actions={mixActions(mat)} />
                  </View>
                </A11yCard>
              );
            }
            const totalQty = mat.stockBasecamp + mat.stockBooth;
            const isLow = isLowStock(mat);

            return (
              <A11yCard
                key={mat.id}
                style={{
                  borderColor: isLow ? palette.warnBorder : palette.border,
                  borderWidth: isLow ? 2.5 : 1.5,
                }}
              >
                <Pressable
                  accessible
                  accessibilityRole="button"
                  accessibilityLabel={`${mat.name}, stok ${formatQty(mat, totalQty, { spoken: true })}${totalQty < 0 ? ', minus, perlu diperiksa' : isLow ? ', stok menipis' : ''}. Gudang ${formatQty(mat, mat.stockBasecamp, { spoken: true })}, toko ${formatQty(mat, mat.stockBooth, { spoken: true })}`}
                  accessibilityHint="Ketuk dua kali untuk mencatat belanja"
                  onPress={() => openRestockModal(mat)}
                  {...actionProps(actionSheet, mat.name, matActions(mat))}
                ><A11yGroup>
                <A11yText variant="subheading">
                  {mat.name} ({mat.code})
                </A11yText>
                <A11yText variant="caption" color={palette.textSecondary}>
                  {materialUnits(mat)
                    .filter((u) => u.kind === 'kemasan')
                    .map((u) => `${u.name} ${u.note}`)
                    .join(', ')
                    .replace(/^(.+)$/, 'Kemasan: $1. ')}
                  Modal rata-rata {formatRp(Math.round(mat.costPerRecipeUnit * priceUnit(mat).factor))} per {priceUnit(mat).name}
                </A11yText>

                <View style={[styles.stockBox, { backgroundColor: palette.bgElevated }]}>
                  <A11yText variant="body" bold>
                    Total Stok: {formatQty(mat, totalQty)}{' '}
                    {totalQty < 0 ? '(minus, perlu diperiksa)' : isLow ? '(stok menipis)' : ''}
                  </A11yText>
                  <A11yText variant="caption" color={palette.textSecondary}>
                    Gudang: {formatQty(mat, mat.stockBasecamp)}. Toko atau stan: {formatQty(mat, mat.stockBooth)}
                  </A11yText>
                  {mat.fifoBatchInfo ? (
                    <A11yText variant="caption" color={palette.textSecondary}>
                      Urutan pakai: {mat.fifoBatchInfo}
                    </A11yText>
                  ) : null}
                </View>
                </A11yGroup></Pressable>

                <View style={{ flexDirection: 'row', justifyContent: 'flex-end', marginTop: 8 }}>
                  <OptionsButton title={mat.name} actions={matActions(mat)} />
                </View>
              </A11yCard>
            );
          })}
        </>
      ) : null}

      {tab === 'supplier' ? (
        <>
          <A11yButton
            compact
            variant="primary"
            label="+ Tambah Pemasok"
            onPress={() => setNewSupOpen(true)}
            style={{ marginBottom: 12 }}
          />
          {state.suppliers.map((sup) => (
            <A11yCard key={sup.id}>
              <View
                accessible
                accessibilityLabel={`${sup.name}, ${sup.isBackupSupplier ? 'pemasok cadangan' : 'pemasok utama'}. Memasok ${sup.materialsNote}. WhatsApp ${sup.phone}`}
              >
              <A11yText variant="subheading">
                {sup.name} {sup.isBackupSupplier ? '(Pemasok Cadangan)' : '(Pemasok Utama)'}
              </A11yText>
              <A11yText variant="body" color={palette.textSecondary}>
                Bahan dipasok: {sup.materialsNote}
              </A11yText>
              <A11yText variant="caption" color={palette.textSecondary} style={{ marginBottom: 8 }}>
                WhatsApp: {sup.phone} {sup.address ? `• ${sup.address}` : ''}
              </A11yText>
              </View>
              <A11yButton
                compact
                variant="outline"
                label={`Hubungi WhatsApp ${sup.name}`}
                onPress={() => {
                  const digits = sup.phone.replace(/\D/g, '');
                  const wa = digits.startsWith('0') ? `62${digits.slice(1)}` : digits;
                  Linking.openURL(
                    `https://wa.me/${wa}?text=${encodeURIComponent(
                      `Halo, kami dari ${state.businessName} ingin memesan stok bahan usaha.`
                    )}`
                  );
                }}
              />
            </A11yCard>
          ))}
        </>
      ) : null}

      {tab === 'riwayat_mutasi' ? (
        <>
          {mutPage.visible.map((mut) => (
            <A11yCard key={mut.id}>
              <View accessible>
              <A11yText variant="subheading">{mut.rawMaterialName}</A11yText>
              <A11yText variant="body" bold>
                {mut.quantityRecipeUnit > 0 ? '+' : ''}
                {formatAngka(mut.quantityRecipeUnit)} {mut.recipeUnit} ({MUTATION_LABELS[mut.mutationType] || mut.mutationType})
              </A11yText>
              <A11yText variant="caption" color={palette.textSecondary}>
                {formatWaktuSingkat(mut.createdAt)} • {mut.note}
              </A11yText>
              </View>
            </A11yCard>
          ))}
          <ShowMoreButton shown={mutPage.visible.length} total={mutPage.total} onPress={mutPage.more} />
        </>
      ) : null}

      {/* MODAL BELANJA BAHAN BAKU (RESTOCK) */}
      <Modal
        visible={Boolean(restockTarget)}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setRestockTarget(null)}
      >
        <A11ySheetBackdrop>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            accessibilityViewIsModal={true}
            style={[
              styles.modalSheet,
              { backgroundColor: palette.bgSurface, borderColor: palette.borderStrong },
            ]}
          >
            {restockTarget ? (
              <>
                <A11yText variant="section" isHeader style={{ marginBottom: 10 }}>
                  Belanja Bahan: {restockTarget.name}
                </A11yText>
                <UnitQtyField
                  material={restockTarget}
                  label="Jumlah Dibeli"
                  value={packCountInput}
                  error={restockErr}
                  onChangeText={(v) => {
                    setPackCountInput(v);
                    setRestockErr('');
                  }}
                  unit={restockUnit}
                  allowNewPack
                  onUnitChange={(u) => {
                    setRestockUnit(u);
                    setRestockErr('');
                    if (u !== NEW_PACK) setPackPriceInput(suggestPrice(restockTarget, u));
                  }}
                />
                {restockUnit === NEW_PACK ? (
                  <A11yCard>
                    <A11yField
                      label="Nama kemasan"
                      placeholder="Misal: karung, dus, pak"
                      value={newPackName}
                      onChangeText={(v) => {
                        setNewPackName(v);
                        setRestockErr('');
                      }}
                    />
                    <A11yField
                      label={`1 ${newPackName.trim() || 'kemasan'} berisi berapa?`}
                      keyboardType="decimal-pad"
                      value={newPackQty}
                      onChangeText={(v) => {
                        setNewPackQty(v);
                        setRestockErr('');
                      }}
                    />
                    <A11yChoice<string>
                      label="Isinya dalam satuan"
                      horizontal
                      value={newPackOf}
                      onChange={setNewPackOf}
                      options={unitChoices(restockTarget).map((u) => ({ value: u.name, label: u.spoken }))}
                    />
                  </A11yCard>
                ) : null}
                <A11yField
                  label={`Harga Beli per ${restockUnitInfo(restockTarget)?.name || 'satuan'} (Rp)`}
                  keyboardType="numeric"
                  value={packPriceInput}
                  onChangeText={setPackPriceInput}
                />
                {restockPreview(restockTarget) ? (
                  <A11yText variant="body" style={{ marginBottom: 12 }}>
                    {restockPreview(restockTarget)}
                  </A11yText>
                ) : null}

                <A11yText variant="body" bold style={{ marginBottom: 6 }}>
                  Simpan Stok ke Lokasi:
                </A11yText>
                <View style={styles.wrapRow}>
                  <A11yButton
                    compact
                    variant="secondary"
                    role="radio"
                    selected={restockDest === 'basecamp'}
                    label="Gudang"
                    onPress={() => setRestockDest('basecamp')}
                    style={{ marginRight: 8, marginBottom: 8 }}
                  />
                  <A11yButton
                    compact
                    variant="secondary"
                    role="radio"
                    selected={restockDest === 'booth'}
                    label="Langsung ke Toko/Stan"
                    onPress={() => setRestockDest('booth')}
                    style={{ marginBottom: 8 }}
                  />
                </View>

                <A11yText variant="body" bold style={{ marginBottom: 6 }}>
                  Cara Pembayaran ke Supplier:
                </A11yText>
                <View style={styles.wrapRow}>
                  <A11yButton
                    compact
                    variant="secondary"
                    role="radio"
                    selected={restockPayMode === 'lunas_kas'}
                    label="Bayar Lunas (Potong Kas/Bank)"
                    onPress={() => setRestockPayMode('lunas_kas')}
                    style={{ marginRight: 8, marginBottom: 8 }}
                  />
                  <A11yButton
                    compact
                    variant="secondary"
                    role="radio"
                    selected={restockPayMode === 'tempo_utang'}
                    label="Tempo / Catat Utang Dagang"
                    onPress={() => setRestockPayMode('tempo_utang')}
                    style={{ marginBottom: 8 }}
                  />
                </View>

                {restockPayMode === 'lunas_kas' ? (
                  <View style={styles.wrapRow}>
                    {[...state.wallets.map((w) => ({ id: w.id, name: w.name })), { id: PERSONAL_WALLET, name: PERSONAL_WALLET_LABEL }].map((w) => (
                      <A11yButton
                        key={w.id}
                        compact
                        variant="outline"
                        role="radio"
                        selected={restockWalletId === w.id}
                        label={w.name}
                        onPress={() => setRestockWalletId(w.id)}
                        style={{ marginRight: 6, marginBottom: 8 }}
                      />
                    ))}
                  </View>
                ) : null}

                <A11yField
                  label="Catatan Tanggal Kedaluwarsa"
                  value={restockFifoNote}
                  onChangeText={setRestockFifoNote}
                />

                <View style={[styles.rowBetween, { marginBottom: 24 }]}>
                  <A11yButton
                    variant="outline"
                    label="Batal"
                    onPress={() => setRestockTarget(null)}
                    style={{ flex: 1, marginRight: 8 }}
                  />
                  <A11yButton
                    variant="primary"
                    label="Simpan Belanja"
                    onPress={handleConfirmRestock}
                    style={{ flex: 1 }}
                  />
                </View>
              </>
            ) : null}
          </ScrollView>
        </A11ySheetBackdrop>
      </Modal>

      {/* MODAL MUTASI BASECAMP <-> STAN BAZAR */}
      <Modal
        visible={Boolean(transferTarget)}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setTransferTarget(null)}
      >
        <A11ySheetBackdrop>
          <View
            accessibilityViewIsModal={true}
            style={[
              styles.modalSheet,
              { backgroundColor: palette.bgSurface, borderColor: palette.borderStrong },
            ]}
          >
            {transferTarget ? (
              <>
                <A11yText variant="section" isHeader style={{ marginBottom: 10 }}>
                  Pindah Stok: {transferTarget.name}
                </A11yText>
                <View style={styles.wrapRow}>
                  <A11yButton
                    compact
                    variant="secondary"
                    role="radio"
                    selected={transferDir === 'to_booth'}
                    label="Dari Gudang ke Toko atau Stan"
                    onPress={() => setTransferDir('to_booth')}
                    style={{ marginRight: 8, marginBottom: 8 }}
                  />
                  <A11yButton
                    compact
                    variant="secondary"
                    role="radio"
                    selected={transferDir === 'to_basecamp'}
                    label="Sisa dari Toko atau Stan Kembali ke Gudang"
                    onPress={() => setTransferDir('to_basecamp')}
                    style={{ marginBottom: 8 }}
                  />
                </View>
                <UnitQtyField
                  material={transferTarget}
                  label="Jumlah Dipindahkan"
                  helperText={`Di gudang ${formatQty(transferTarget, transferTarget.stockBasecamp)}, di toko ${formatQty(transferTarget, transferTarget.stockBooth)}.`}
                  value={transferQtyInput}
                  error={transferErr}
                  onChangeText={(v) => {
                    setTransferQtyInput(v);
                    setTransferErr('');
                  }}
                  unit={transferUnit}
                  onUnitChange={(u) => {
                    setTransferQtyInput((t) => convertQtyText(transferTarget, t, transferUnit, u, parseDecimalInput));
                    setTransferUnit(u);
                  }}
                />
                <View style={styles.rowBetween}>
                  <A11yButton
                    variant="outline"
                    label="Batal"
                    onPress={() => setTransferTarget(null)}
                    style={{ flex: 1, marginRight: 8 }}
                  />
                  <A11yButton
                    variant="primary"
                    label="Pindahkan Stok"
                    onPress={handleConfirmTransfer}
                    style={{ flex: 1 }}
                  />
                </View>
              </>
            ) : null}
          </View>
        </A11ySheetBackdrop>
      </Modal>

      {/* MODAL STOK OPNAME & CATAT SUSUT / WASTE */}
      <Modal
        visible={Boolean(opnameTarget)}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setOpnameTarget(null)}
      >
        <A11ySheetBackdrop>
          <View
            accessibilityViewIsModal={true}
            style={[
              styles.modalSheet,
              { backgroundColor: palette.bgSurface, borderColor: palette.borderStrong },
            ]}
          >
            {opnameTarget ? (
              <>
                <A11yText variant="section" isHeader style={{ marginBottom: 6 }}>
                  Hitung Ulang Stok: {opnameTarget.name}
                </A11yText>
                <A11yText variant="caption" color={palette.textSecondary} style={{ marginBottom: 10 }}>
                  Selisih kurang otomatis tercatat sebagai beban bahan susut/rusak (Waste) pada Laporan Laba Rugi.
                </A11yText>
                {unitChoices(opnameTarget, opnameUnit).length > 1 ? (
                  <A11yChoice<string>
                    label="Dihitung dalam satuan"
                    horizontal
                    value={opnameUnit}
                    onChange={(u) => {
                      setOpnameBaseInput((t) => convertQtyText(opnameTarget, t, opnameUnit, u, parseDecimalInput));
                      setOpnameBoothInput((t) => convertQtyText(opnameTarget, t, opnameUnit, u, parseDecimalInput));
                      setOpnameUnit(u);
                    }}
                    // Kemasan sudah punya kolom sendiri; kolom sisa memakai satuan biasa.
                    options={unitChoices(opnameTarget, opnameUnit)
                      .filter((u) => !splitIntoPacks(opnameTarget, 0).packs.length || u.kind !== 'kemasan')
                      .map((u) => ({ value: u.name, label: u.spoken }))}
                  />
                ) : null}
                {splitIntoPacks(opnameTarget, 0).packs.map((p) => (
                  <A11yField
                    key={`gudang-${p.name}`}
                    label={`Stok di Gudang, berapa ${p.name}`}
                    keyboardType="decimal-pad"
                    value={opnamePacks.basecamp[p.name] || ''}
                    onChangeText={(v) => setOpnamePacks((prev) => ({ ...prev, basecamp: { ...prev.basecamp, [p.name]: v } }))}
                  />
                ))}
                <A11yField
                  label={`${splitIntoPacks(opnameTarget, 0).packs.length ? 'Ditambah' : 'Stok Sebenarnya di Gudang'} (dalam ${findUnit(opnameTarget, opnameUnit)?.spoken || opnameUnit})`}
                  keyboardType="decimal-pad"
                  value={opnameBaseInput}
                  onChangeText={setOpnameBaseInput}
                />
                {splitIntoPacks(opnameTarget, 0).packs.map((p) => (
                  <A11yField
                    key={`toko-${p.name}`}
                    label={`Stok di Toko, berapa ${p.name}`}
                    keyboardType="decimal-pad"
                    value={opnamePacks.booth[p.name] || ''}
                    onChangeText={(v) => setOpnamePacks((prev) => ({ ...prev, booth: { ...prev.booth, [p.name]: v } }))}
                  />
                ))}
                <A11yField
                  label={`${splitIntoPacks(opnameTarget, 0).packs.length ? 'Ditambah' : 'Stok Sebenarnya di Toko'} (dalam ${findUnit(opnameTarget, opnameUnit)?.spoken || opnameUnit})`}
                  keyboardType="decimal-pad"
                  value={opnameBoothInput}
                  onChangeText={setOpnameBoothInput}
                />
                <A11yField
                  label="Alasan Selisih / Susut (Misal: rusak, tumpah, kedaluwarsa)"
                  value={opnameReasonInput}
                  onChangeText={setOpnameReasonInput}
                />
                <View style={styles.rowBetween}>
                  <A11yButton
                    variant="outline"
                    label="Batal"
                    onPress={() => setOpnameTarget(null)}
                    style={{ flex: 1, marginRight: 8 }}
                  />
                  <A11yButton
                    variant="primary"
                    label="Simpan Hasil Hitung"
                    onPress={handleConfirmOpname}
                    style={{ flex: 1 }}
                  />
                </View>
              </>
            ) : null}
          </View>
        </A11ySheetBackdrop>
      </Modal>

      {/* MODAL TAMBAH BAHAN BARU */}
      <Modal
        visible={newMatOpen}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setNewMatOpen(false)}
      >
        <A11ySheetBackdrop>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            style={[
              styles.modalSheet,
              { backgroundColor: palette.bgSurface, borderColor: palette.borderStrong },
            ]}
          >
            <A11yText variant="section" isHeader style={{ marginBottom: 10 }}>
              Tambah Bahan atau Kemasan
            </A11yText>
            <A11yField
              label="Nama Bahan Baku"
              placeholder="Misal: Bubuk Cokelat Premium"
              value={matName}
              onChangeText={setMatName}
            />
            <A11yField
              label="Satuan Saat Beli (Grosir)"
              placeholder="Misal: pack (1.000 gram)"
              value={matPurchaseUnit}
              onChangeText={setMatPurchaseUnit}
            />
            <A11yField
              label="Satuan Takaran Resep"
              placeholder="gram / ml / pcs"
              value={matRecipeUnit}
              onChangeText={setMatRecipeUnit}
            />
            <A11yField
              label="Angka Konversi (1 Satuan Beli = Berapa Satuan Resep?)"
              placeholder="Misal: 24 bila 1 dus = 24 botol"
              helperText={
                standardFactor(matPurchaseUnit, matRecipeUnit)
                  ? `Boleh kosong. PeKa sudah tahu 1 ${matPurchaseUnit.trim()} sama dengan ${formatAngka(standardFactor(matPurchaseUnit, matRecipeUnit) || 0)} ${matRecipeUnit.trim()}.`
                  : undefined
              }
              keyboardType="numeric"
              value={matFactor}
              onChangeText={setMatFactor}
            />
            <A11yField
              label="Harga Beli per Satuan Grosir (Rp, boleh kosong)"
              keyboardType="numeric"
              value={matPackPrice}
              onChangeText={setMatPackPrice}
            />
            <A11yField
              label="Ingatkan Bila Stok Tinggal (Satuan Resep, Boleh Kosong)"
              helperText="PeKa memberi tanda stok menipis bila sisa stok sama atau di bawah angka ini."
              keyboardType="numeric"
              value={matMinAlert}
              onChangeText={setMatMinAlert}
            />
            <View style={[styles.rowBetween, { marginBottom: 24 }]}>
              <A11yButton
                variant="outline"
                label="Batal"
                onPress={() => setNewMatOpen(false)}
                style={{ flex: 1, marginRight: 8 }}
              />
              <A11yButton
                variant="primary"
                label="Simpan Bahan"
                onPress={() => {
                  if (!matName.trim()) {
                    notify('Isi nama bahan dulu', 'error');
                    return;
                  }
                  // Satuan baku sekeluarga (kg dan gram, liter dan ml) tidak perlu diisi konversinya.
                  const factor = parseDecimalInput(matFactor) || standardFactor(matPurchaseUnit, matRecipeUnit) || 0;
                  if (factor <= 0) {
                    notify('Isi angka konversi, misalnya 24 bila 1 dus berisi 24 botol', 'error');
                    return;
                  }
                  const packPrice = Math.max(0, parseInt(matPackPrice.replace(/\D/g, '') || '0', 10));
                  addRawMaterial({
                    code: `BHN-0${state.materials.length + 1}`,
                    name: matName.trim(),
                    unitId: state.units[0]?.id || '',
                    category: 'bahan_utama',
                    purchaseUnit: matPurchaseUnit.trim() || 'pack',
                    recipeUnit: matRecipeUnit.trim() || 'gram',
                    conversionFactor: factor,
                    lastPurchasePackPrice: packPrice,
                    // 4 desimal: Rp 0,4 per gram tidak boleh dibulatkan menjadi Rp 0.
                    costPerRecipeUnit: Math.round((packPrice / factor) * 10000) / 10000,
                    stockBasecamp: 0,
                    stockBooth: 0,
                    minStockAlert: Math.max(0, parseDecimalInput(matMinAlert)),
                  });
                  setMatName('');
                  setMatFactor('');
                  setMatPackPrice('');
                  setMatMinAlert('');
                  setNewMatOpen(false);
                  notify('Bahan baku baru ditambahkan', 'success');
                }}
                style={{ flex: 1 }}
              />
            </View>
          </ScrollView>
        </A11ySheetBackdrop>
      </Modal>

      {/* MODAL TAMBAH SUPPLIER BARU */}
      <Modal
        visible={newSupOpen}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setNewSupOpen(false)}
      >
        <A11ySheetBackdrop>
          <View
            style={[
              styles.modalSheet,
              { backgroundColor: palette.bgSurface, borderColor: palette.borderStrong },
            ]}
          >
            <A11yText variant="section" isHeader style={{ marginBottom: 10 }}>
              Tambah Pemasok Baru
            </A11yText>
            <A11yField label="Nama Toko / Pemasok" value={supName} onChangeText={setSupName} />
            <A11yField
              label="Nomor WhatsApp Pemasok"
              keyboardType="phone-pad"
              value={supPhone}
              onChangeText={setSupPhone}
            />
            <A11yField
              label="Bahan yang Dipasok"
              value={supNote}
              onChangeText={setSupNote}
            />
            <View style={styles.rowBetween}>
              <A11yButton
                variant="outline"
                label="Batal"
                onPress={() => setNewSupOpen(false)}
                style={{ flex: 1, marginRight: 8 }}
              />
              <A11yButton
                variant="primary"
                label="Simpan"
                onPress={() => {
                  if (!supName.trim()) return;
                  addSupplier({
                    name: supName.trim(),
                    phone: supPhone.trim(),
                    materialsNote: supNote.trim() || 'Bahan UMKM',
                  });
                  setSupName('');
                  setSupPhone('');
                  setSupNote('');
                  setNewSupOpen(false);
                  notify('Pemasok baru disimpan', 'success');
                }}
                style={{ flex: 1 }}
              />
            </View>
          </View>
        </A11ySheetBackdrop>
      </Modal>
      <Modal visible={Boolean(alertTarget)} animationType="slide" transparent onRequestClose={() => setAlertTarget(null)}>
        <A11ySheetBackdrop>
          <View style={[styles.modalSheet, { backgroundColor: palette.bgSurface, borderColor: palette.borderStrong }]}>
            <A11yText variant="section" isHeader style={{ marginBottom: 10 }}>
              Batas Stok Menipis: {alertTarget?.name}
            </A11yText>
            {alertTarget ? (
              <UnitQtyField
                material={alertTarget}
                label="Ingatkan bila stok tinggal"
                helperText="Boleh kosong. Kosongkan bila hanya ingin diingatkan saat stok habis."
                value={alertInput}
                onChangeText={setAlertInput}
                unit={alertUnit}
                onUnitChange={(u) => {
                  setAlertInput((t) => convertQtyText(alertTarget, t, alertUnit, u, parseDecimalInput));
                  setAlertUnit(u);
                }}
              />
            ) : null}
            <View style={[styles.rowBetween, { marginBottom: 24 }]}>
              <A11yButton variant="outline" label="Batal" onPress={() => setAlertTarget(null)} style={{ flex: 1, marginRight: 8 }} />
              <A11yButton
                variant="primary"
                label="Simpan Batas"
                onPress={() => {
                  if (!alertTarget) return;
                  const qty = Math.max(0, toBaseQty(alertTarget, parseDecimalInput(alertInput), alertUnit));
                  setMaterialMinStock(alertTarget.id, qty);
                  notify(qty > 0 ? `${alertTarget.name} diingatkan bila stok tinggal ${formatQty(alertTarget, qty, { spoken: true })}` : `${alertTarget.name} diingatkan saat stok habis`, 'success');
                  setAlertTarget(null);
                }}
                style={{ flex: 1 }}
              />
            </View>
          </View>
        </A11ySheetBackdrop>
      </Modal>
      <Modal visible={Boolean(packTarget)} animationType="slide" transparent onRequestClose={() => setPackTargetId(null)}>
        <A11ySheetBackdrop>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            accessibilityViewIsModal
            style={[styles.modalSheet, { backgroundColor: palette.bgSurface, borderColor: palette.borderStrong }]}
          >
            {packTarget ? (
              <>
                <A11yText variant="section" isHeader style={{ marginBottom: 10 }}>
                  Kemasan {packTarget.name}
                </A11yText>
                <A11yText variant="caption" style={{ marginBottom: 10 }}>
                  Stok tetap dihitung dalam {findUnit(packTarget, baseUnitName(packTarget))?.spoken || baseUnitName(packTarget)}. Kemasan hanya cara menulis
                  jumlah, jadi mengubah atau menghapusnya tidak mengubah stok.
                </A11yText>
                {materialUnits(packTarget).filter((u) => u.kind === 'kemasan').length === 0 ? (
                  <A11yText style={{ marginBottom: 10 }}>Belum ada kemasan.</A11yText>
                ) : (
                  materialUnits(packTarget)
                    .filter((u) => u.kind === 'kemasan')
                    .map((u) => {
                      const own = (packTarget.packUnits || []).some((p) => p.name.toLowerCase() === u.name.toLowerCase());
                      return (
                        <A11yCard key={u.name}>
                          <A11yText bold>{describeUnit(packTarget, u)}</A11yText>
                          {own ? (
                            <A11yButton
                              compact
                              variant="outline"
                              label={`Hapus Kemasan ${u.name}`}
                              onPress={async () => {
                                const ok = await confirmAction(`Hapus kemasan ${u.name}?`, 'Stok tidak berubah. Kemasan ini tidak muncul lagi di pilihan satuan.', 'Hapus', true);
                                if (!ok) return;
                                removeMaterialPackUnit(packTarget.id, u.name);
                                notify(`Kemasan ${u.name} dihapus`, 'success');
                              }}
                            />
                          ) : (
                            <A11yText variant="caption">Satuan beli bahan ini. Ubah lewat data bahan.</A11yText>
                          )}
                        </A11yCard>
                      );
                    })
                )}
                <A11yText variant="subheading" isHeader style={{ marginTop: 8, marginBottom: 8 }}>
                  Tambah atau ubah kemasan
                </A11yText>
                <A11yField
                  label="Nama kemasan"
                  placeholder="Misal: dus, karung, pak"
                  helperText="Nama yang sudah ada akan diganti isinya."
                  value={packName}
                  error={packErr}
                  onChangeText={(v) => {
                    setPackName(v);
                    setPackErr('');
                  }}
                />
                <A11yField
                  label={`1 ${packName.trim() || 'kemasan'} berisi berapa?`}
                  keyboardType="decimal-pad"
                  value={packQty}
                  onChangeText={(v) => {
                    setPackQty(v);
                    setPackErr('');
                  }}
                />
                <A11yChoice<string>
                  label="Isinya dalam satuan"
                  horizontal
                  value={packOf}
                  onChange={setPackOf}
                  options={unitChoices(packTarget).map((u) => ({ value: u.name, label: u.spoken }))}
                />
                <View style={[styles.rowBetween, { marginBottom: 24 }]}>
                  <A11yButton variant="outline" label="Tutup" onPress={() => setPackTargetId(null)} style={{ flex: 1, marginRight: 8 }} />
                  <A11yButton variant="primary" label="Simpan Kemasan" onPress={savePack} style={{ flex: 1 }} />
                </View>
              </>
            ) : null}
          </ScrollView>
        </A11ySheetBackdrop>
      </Modal>

      <ProductionSheet visible={production.open} initial={production.target} onClose={() => setProduction({ open: false, target: null })} />
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  wrapRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  stockBox: {
    marginTop: 8,
    padding: 10,
    borderRadius: 8,
  },
  modalSheet: {
    maxHeight: '88%',
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    borderTopWidth: 2,
    padding: 18,
  },
});
