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
import { describeIntermediate, isIntermediateMaterial, unitCostOfMaterial } from '../utils/bom';
import { notify } from '../services/a11yFeedback';
import { actionProps, useActionSheet, useDuplicateHidden } from '../components/actions';

export const SupplyChainScreen: React.FC = () => {
  const actionSheet = useActionSheet();
  const dupHidden = useDuplicateHidden();
  const {
    state,
    restockRawMaterial,
    transferStockBasecampBooth,
    recordStockOpnameAdjustment,
    addRawMaterial,
    addSupplier,
  } = useKmhStore();
  const { palette } = useAccessibleTheme();

  const [tab, setTab] = useState<'stok_bahan' | 'supplier' | 'riwayat_mutasi'>(
    'stok_bahan'
  );

  // Modal Belanja Bahan (Restock + Konversi Satuan + Moving Average Cost)
  const [restockTarget, setRestockTarget] = useState<RawMaterial | null>(null);
  const [packCountInput, setPackCountInput] = useState('1');
  const [packPriceInput, setPackPriceInput] = useState('120000');
  const [restockDest, setRestockDest] = useState<'basecamp' | 'booth'>('basecamp');
  const [restockPayMode, setRestockPayMode] = useState<'lunas_kas' | 'tempo_utang'>('lunas_kas');
  const [restockWalletId, setRestockWalletId] = useState('wal-bank');
  const [restockFifoNote, setRestockFifoNote] = useState('');

  // Modal Mutasi Stok Gudang <-> Toko/Stan
  const [transferTarget, setTransferTarget] = useState<RawMaterial | null>(null);
  const [transferQtyInput, setTransferQtyInput] = useState('200');
  const [transferDir, setTransferDir] = useState<'to_booth' | 'to_basecamp'>('to_booth');

  // Modal Hitung Ulang Stok / Catat Bahan Rusak (Waste)
  const [opnameTarget, setOpnameTarget] = useState<RawMaterial | null>(null);
  const [opnameBaseInput, setOpnameBaseInput] = useState('0');
  const [opnameBoothInput, setOpnameBoothInput] = useState('0');
  const [opnameReasonInput, setOpnameReasonInput] = useState('');

  // Modal Tambah Bahan Baru & Supplier Baru
  const [newMatOpen, setNewMatOpen] = useState(false);
  const [matName, setMatName] = useState('');
  const [matPurchaseUnit, setMatPurchaseUnit] = useState('kg (1.000 gram)');
  const [matRecipeUnit, setMatRecipeUnit] = useState('gram');
  const [matFactor, setMatFactor] = useState('1000');
  const [matPackPrice, setMatPackPrice] = useState('100000');

  const [newSupOpen, setNewSupOpen] = useState(false);
  const [supName, setSupName] = useState('');
  const [supPhone, setSupPhone] = useState('');
  const [supNote, setSupNote] = useState('');

  const lowStockMaterials = useMemo(
    () =>
      state.materials.filter(
        (m) => !isIntermediateMaterial(m) && m.stockBasecamp + m.stockBooth <= m.minStockAlert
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
    setTransferQtyInput(String(Math.min(100, mat.stockBasecamp || 50)));
  };

  const openOpname = (mat: RawMaterial) => {
    setOpnameTarget(mat);
    setOpnameBaseInput(String(mat.stockBasecamp));
    setOpnameBoothInput(String(mat.stockBooth));
    setOpnameReasonInput('');
  };

  const handleConfirmRestock = () => {
    if (!restockTarget) return;
    const count = Math.max(0.1, parseDecimalInput(packCountInput) || 1);
    const price = Math.max(0, parseInt(packPriceInput.replace(/\D/g, '') || '0', 10));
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
      recordedBy: 'Logistik',
    });
    setRestockTarget(null);
    notify('Belanja bahan baku berhasil dicatat dan stok bertambah', 'success');
  };

  const handleConfirmTransfer = () => {
    if (!transferTarget) return;
    const qty = Math.max(0, parseDecimalInput(transferQtyInput));
    transferStockBasecampBooth(transferTarget.id, qty, transferDir);
    setTransferTarget(null);
    notify('Pindah stok berhasil disimpan', 'success');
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
              • {m.name}: Sisa {formatAngka(m.stockBasecamp + m.stockBooth)} {m.recipeUnit} (Batas aman {m.minStockAlert} {m.recipeUnit})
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
            style={{ marginBottom: 12 }}
          />

          {state.materials.map((mat) => {
            if (isIntermediateMaterial(mat)) {
              // Bahan olahan tidak distok; stok yang berkurang adalah bahan dasarnya.
              return (
                <A11yCard key={mat.id} style={{ backgroundColor: palette.bgElevated }}>
                  <A11yText variant="subheading" isHeader>
                    {mat.name} (bahan olahan)
                  </A11yText>
                  <A11yText variant="body">{describeIntermediate(mat, state.materials)}</A11yText>
                  <A11yText variant="caption" color={palette.textSecondary}>
                    Modal: {formatRp(unitCostOfMaterial(mat.id, state.materials))}/{mat.recipeUnit} •
                    Tidak distok; saat terjual, stok bahan dasarnya yang dipotong.
                  </A11yText>
                </A11yCard>
              );
            }
            const totalQty = mat.stockBasecamp + mat.stockBooth;
            const isLow = totalQty <= mat.minStockAlert;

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
                  accessibilityHint="Ketuk dua kali untuk mencatat belanja. Pindah stok dan hitung ulang stok ada di menu Tindakan"
                  onPress={() => openRestockModal(mat)}
                  {...actionProps(actionSheet, mat.name, [
                    { key: 'pindah', label: 'Pindah stok gudang dan toko', onPress: () => openTransfer(mat) },
                    { key: 'hitung', label: 'Hitung ulang stok', onPress: () => openOpname(mat) },
                  ])}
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
                    {isLow ? '(STOK MENIPIS)' : ''}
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

                {/* Tombol untuk pengguna awas; TalkBack memakai menu Tindakan pada kartu */}
                <View
                  {...dupHidden}
                  style={[styles.wrapRow, { marginTop: 10 }]}
                >
                  <A11yButton
                    compact
                    variant="primary"
                    label="Catat Belanja"
                    accessibilityLabel={`Catat belanja masuk untuk ${mat.name}`}
                    onPress={() => openRestockModal(mat)}
                    style={{ marginRight: 8, marginBottom: 6 }}
                  />
                  <A11yButton
                    compact
                    variant="secondary"
                    label="Pindah Stok"
                    accessibilityLabel={`Pindah stok gudang dan toko untuk ${mat.name}`}
                    onPress={() => openTransfer(mat)}
                    style={{ marginRight: 8, marginBottom: 6 }}
                  />
                  <A11yButton
                    compact
                    variant="outline"
                    label="Hitung Ulang Stok"
                    accessibilityLabel={`Hitung ulang stok atau catat bahan rusak untuk ${mat.name}`}
                    onPress={() => openOpname(mat)}
                    style={{ marginBottom: 6 }}
                  />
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
          {state.stockMutations.map((mut) => (
            <A11yCard key={mut.id}>
              <View accessible>
              <A11yText variant="subheading">{mut.rawMaterialName}</A11yText>
              <A11yText variant="body" bold>
                {mut.quantityRecipeUnit > 0 ? '+' : ''}
                {formatAngka(mut.quantityRecipeUnit)} {mut.recipeUnit} ({mut.mutationType})
              </A11yText>
              <A11yText variant="caption" color={palette.textSecondary}>
                {formatWaktuSingkat(mut.createdAt)} • {mut.note}
              </A11yText>
              </View>
            </A11yCard>
          ))}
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
                    label="Gudang -> Bawa ke Toko/Stan"
                    onPress={() => setTransferDir('to_booth')}
                    style={{ marginRight: 8, marginBottom: 8 }}
                  />
                  <A11yButton
                    compact
                    variant="secondary"
                    role="radio"
                    selected={transferDir === 'to_basecamp'}
                    label="Sisa Toko/Stan -> Kembali ke Gudang"
                    onPress={() => setTransferDir('to_basecamp')}
                    style={{ marginBottom: 8 }}
                  />
                </View>
                <A11yField
                  label={`Jumlah Dipindahkan (${transferTarget.recipeUnit})`}
                  keyboardType="numeric"
                  value={transferQtyInput}
                  onChangeText={setTransferQtyInput}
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
              keyboardType="numeric"
              value={matFactor}
              onChangeText={setMatFactor}
            />
            <A11yField
              label="Harga Beli per Satuan Grosir (Rp)"
              keyboardType="numeric"
              value={matPackPrice}
              onChangeText={setMatPackPrice}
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
                  if (!matName.trim()) return;
                  const factor = Math.max(1, parseDecimalInput(matFactor) || 1);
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
                    costPerRecipeUnit: Math.round(packPrice / factor),
                    stockBasecamp: 0,
                    stockBooth: 0,
                    minStockAlert: Math.round(factor * 0.3),
                  });
                  setMatName('');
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
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.65)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    maxHeight: '88%',
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    borderTopWidth: 2,
    padding: 18,
  },
});
