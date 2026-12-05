import React, { useMemo, useState } from 'react';
import { Linking, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useKmhStore } from '../context/KmhStoreContext';
import {
  A11ySheetBackdrop,
  A11yButton,
  A11yCard,
  A11yField,
  A11yText,
  useAccessibleTheme, A11yGroup } from '../components/A11yPrimitives';
import { RawMaterial } from '../types/models';
import { formatAngka, formatRp, formatWaktuSingkat, parseDecimalInput } from '../utils/formatters';
import { describeIntermediate, isIntermediateMaterial, isLowStock, unitCostOfMaterial } from '../utils/bom';
import { confirmAction, confirmWalletShortfall, notify } from '../services/a11yFeedback';
import { actorName, walletIdOfType } from '../utils/defaults';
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

  // Modal Mutasi Stok Gudang <-> Toko/Stan
  const [transferTarget, setTransferTarget] = useState<RawMaterial | null>(null);
  const [transferQtyInput, setTransferQtyInput] = useState('');
  const [transferDir, setTransferDir] = useState<'to_booth' | 'to_basecamp'>('to_booth');
  const [transferErr, setTransferErr] = useState('');

  // Modal Hitung Ulang Stok / Catat Bahan Rusak (Waste)
  const [opnameTarget, setOpnameTarget] = useState<RawMaterial | null>(null);
  const [opnameBaseInput, setOpnameBaseInput] = useState('0');
  const [opnameBoothInput, setOpnameBoothInput] = useState('0');
  const [opnameReasonInput, setOpnameReasonInput] = useState('');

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
  const openAlert = (mat: RawMaterial) => {
    setAlertInput(mat.minStockAlert > 0 ? String(mat.minStockAlert) : '');
    setAlertTarget(mat);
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
    setPackPriceInput(String(mat.lastPurchasePackPrice));
    setRestockFifoNote(mat.fifoBatchInfo || '');
  };

  const openTransfer = (mat: RawMaterial) => {
    setTransferTarget(mat);
    setTransferQtyInput('');
    setTransferErr('');
  };

  const openOpname = (mat: RawMaterial) => {
    setOpnameTarget(mat);
    setOpnameBaseInput(String(mat.stockBasecamp));
    setOpnameBoothInput(String(mat.stockBooth));
    setOpnameReasonInput('');
  };

  const handleConfirmRestock = async () => {
    if (!restockTarget) return;
    const count = parseDecimalInput(packCountInput);
    if (!(count > 0)) {
      notify(`Isi berapa ${restockTarget.purchaseUnit} yang dibeli`, 'error');
      return;
    }
    const price = Math.max(0, parseInt(packPriceInput.replace(/\D/g, '') || '0', 10));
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
    if (restockPayMode === 'lunas_kas') {
      const w = state.wallets.find((x) => x.id === restockWalletId);
      if (w && !(await confirmWalletShortfall(w.name, walletBalances[w.id] || 0, Math.round(count * price)))) return;
    }
    const sup = state.suppliers.find((s) => s.id === restockTarget.supplierId);
    restockRawMaterial({
      rawMaterialId: restockTarget.id,
      packCount: count,
      pricePerPack: price,
      destination: restockDest,
      paymentMode: restockPayMode,
      walletId: restockWalletId,
      supplierName: sup?.name || 'Pemasok Umum',
      fifoNote: restockFifoNote,
      recordedBy: actorName(state),
    });
    setRestockTarget(null);
    notify('Belanja bahan baku berhasil dicatat dan stok bertambah', 'success');
  };

  const handleConfirmTransfer = () => {
    if (!transferTarget) return;
    const qty = Math.max(0, parseDecimalInput(transferQtyInput));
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
        ? `Hanya ${formatAngka(moved)} ${mat.recipeUnit} yang dipindah, karena stok di ${from} tinggal segitu.`
        : `${formatAngka(moved)} ${mat.recipeUnit} ${mat.name} dipindah`,
      moved < qty ? 'info' : 'success'
    );
  };

  const handleConfirmOpname = () => {
    if (!opnameTarget) return;
    const actualBase = Math.max(0, parseDecimalInput(opnameBaseInput) || 0);
    const actualBooth = Math.max(0, parseDecimalInput(opnameBoothInput) || 0);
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
  ];

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.bgPage }}
      contentContainerStyle={{ padding: 14, paddingBottom: 48 }}
      keyboardShouldPersistTaps="handled"
    >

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
              {m.name}: sisa {formatAngka(m.stockBasecamp + m.stockBooth)} {m.recipeUnit}
              {m.stockBasecamp + m.stockBooth < 0
                ? ', stok minus. Mungkin ada belanja yang belum dicatat.'
                : ` (batas aman ${formatAngka(m.minStockAlert)} ${m.recipeUnit})`}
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
                  accessibilityLabel={`${mat.name}, stok ${formatAngka(totalQty)} ${mat.recipeUnit}${isLow ? ', stok menipis' : ''}. Gudang ${formatAngka(mat.stockBasecamp)}, toko ${formatAngka(mat.stockBooth)}`}
                  accessibilityHint="Ketuk dua kali untuk mencatat belanja"
                  onPress={() => openRestockModal(mat)}
                  {...actionProps(actionSheet, mat.name, matActions(mat))}
                ><A11yGroup>
                <A11yText variant="subheading">
                  {mat.name} ({mat.code})
                </A11yText>
                <A11yText variant="caption" color={palette.textSecondary}>
                  Konversi: 1 {mat.purchaseUnit} = {formatAngka(mat.conversionFactor)} {mat.recipeUnit} • Modal rata-rata: {formatRp(mat.costPerRecipeUnit)}/{mat.recipeUnit}
                </A11yText>

                <View style={[styles.stockBox, { backgroundColor: palette.bgElevated }]}>
                  <A11yText variant="body" bold>
                    Total Stok: {formatAngka(totalQty)} {mat.recipeUnit}{' '}
                    {isLow ? '(stok menipis)' : ''}
                  </A11yText>
                  <A11yText variant="caption" color={palette.textSecondary}>
                    Gudang: {formatAngka(mat.stockBasecamp)} {mat.recipeUnit} | Toko/Stan: {formatAngka(mat.stockBooth)} {mat.recipeUnit}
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
                <A11yField
                  label={`Jumlah Dibeli (dalam satuan ${restockTarget.purchaseUnit})`}
                  keyboardType="numeric"
                  value={packCountInput}
                  onChangeText={setPackCountInput}
                />
                <A11yField
                  label={`Harga Beli per ${restockTarget.purchaseUnit} (Rp)`}
                  keyboardType="numeric"
                  value={packPriceInput}
                  onChangeText={setPackPriceInput}
                />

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
                    {state.wallets.map((w) => (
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
                <A11yField
                  label={`Jumlah Dipindahkan (${transferTarget.recipeUnit})`}
                  helperText={`Di gudang ${formatAngka(transferTarget.stockBasecamp)}, di toko ${formatAngka(transferTarget.stockBooth)} ${transferTarget.recipeUnit}.`}
                  keyboardType="numeric"
                  value={transferQtyInput}
                  error={transferErr}
                  onChangeText={(v) => {
                    setTransferQtyInput(v);
                    setTransferErr('');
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
                <A11yField
                  label={`Stok Sebenarnya di Gudang (${opnameTarget.recipeUnit})`}
                  keyboardType="numeric"
                  value={opnameBaseInput}
                  onChangeText={setOpnameBaseInput}
                />
                <A11yField
                  label={`Stok Sebenarnya di Toko (${opnameTarget.recipeUnit})`}
                  keyboardType="numeric"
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
              placeholder="Misal: 1000 bila 1 kg = 1.000 gram"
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
                  if (parseDecimalInput(matFactor) <= 0) {
                    notify('Isi angka konversi, misalnya 1000 bila 1 kg sama dengan 1.000 gram', 'error');
                    return;
                  }
                  const factor = parseDecimalInput(matFactor);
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
            <A11yField
              label={`Ingatkan bila stok tinggal (${alertTarget?.recipeUnit || ''}, boleh kosong)`}
              helperText="Kosongkan bila hanya ingin diingatkan saat stok habis."
              keyboardType="numeric"
              value={alertInput}
              onChangeText={setAlertInput}
            />
            <View style={[styles.rowBetween, { marginBottom: 24 }]}>
              <A11yButton variant="outline" label="Batal" onPress={() => setAlertTarget(null)} style={{ flex: 1, marginRight: 8 }} />
              <A11yButton
                variant="primary"
                label="Simpan Batas"
                onPress={() => {
                  if (!alertTarget) return;
                  const qty = Math.max(0, parseDecimalInput(alertInput));
                  setMaterialMinStock(alertTarget.id, qty);
                  notify(qty > 0 ? `${alertTarget.name} diingatkan bila stok tinggal ${formatAngka(qty)} ${alertTarget.recipeUnit}` : `${alertTarget.name} diingatkan saat stok habis`, 'success');
                  setAlertTarget(null);
                }}
                style={{ flex: 1 }}
              />
            </View>
          </View>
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
