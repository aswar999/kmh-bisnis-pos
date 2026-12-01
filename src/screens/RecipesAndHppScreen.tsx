import React, { useMemo, useState } from 'react';
import { Modal, ScrollView, StyleSheet, View } from 'react-native';
import { useKmhStore } from '../context/KmhStoreContext';
import {
  A11yButton,
  A11yCard,
  A11yField,
  A11yText,
  useAccessibleTheme,
} from '../components/A11yPrimitives';
import {
  CatalogItemKind,
  CatalogMenuItem,
  HppMode,
  RecipeSop,
} from '../types/models';
import {
  computeRecipeHpp,
  formatRp,
  formatRpLisan,
  makeUid,
  resolveMenuItemHppAndRecommendation,
} from '../utils/formatters';
import {
  announceShort,
  speakStepIndonesian,
  stopSpeaking,
} from '../services/a11yFeedback';

export const RecipesAndHppScreen: React.FC = () => {
  const {
    state,
    sheetsConfig,
    addOrUpdateRecipe,
    updateCatalogItemPricing,
    addCatalogMenuItem,
  } = useKmhStore();
  const { palette } = useAccessibleTheme();

  const isReadOnlyViewer = sheetsConfig.drivePermissionRole === 'reader';

  const [subTab, setSubTab] = useState<'resep_semua_user' | 'katalog_hpp'>(
    'resep_semua_user'
  );
  const [unitFilter, setUnitFilter] = useState<string>('all');
  const [searchText, setSearchText] = useState<string>('');

  // Mode Fokus Langkah-demi-Langkah (Ramah Barista & Terapis)
  const [guidedRecipe, setGuidedRecipe] = useState<RecipeSop | null>(null);
  const [guidedStepIdx, setGuidedStepIdx] = useState<number>(0);

  // Modal Tambah Resep Baru
  const [addRecipeOpen, setAddRecipeOpen] = useState(false);
  const [newRecipeTitle, setNewRecipeTitle] = useState('');
  const [newRecipeUnitId, setNewRecipeUnitId] = useState('kopicek');
  const [newRecipeMatId, setNewRecipeMatId] = useState(
    state.materials[0]?.id || ''
  );
  const [newRecipeMatQty, setNewRecipeMatQty] = useState('18');
  const [newRecipeStep1, setNewRecipeStep1] = useState('');
  const [newRecipeStep2, setNewRecipeStep2] = useState('');
  const [newRecipeTip, setNewRecipeTip] = useState('');

  // Modal Edit Harga Jual & Mode HPP Fleksibel
  const [editingMenu, setEditingMenu] = useState<CatalogMenuItem | null>(null);
  const [priceDraft, setPriceDraft] = useState('');
  const [hppModeDraft, setHppModeDraft] = useState<HppMode>('unset');
  const [manualHppDraft, setManualHppDraft] = useState('0');
  const [stockDraft, setStockDraft] = useState('0');

  // Modal Tambah Menu Baru ke Kasir
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [newMenuName, setNewMenuName] = useState('');
  const [newMenuShort, setNewMenuShort] = useState('');
  const [newMenuPrice, setNewMenuPrice] = useState('15000');
  const [newMenuKind, setNewMenuKind] = useState<CatalogItemKind>('racikan_resep');
  const [newMenuUnitId, setNewMenuUnitId] = useState('kopicek');

  const filteredRecipes = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return state.recipes.filter((r) => {
      if (unitFilter !== 'all' && r.unitId !== unitFilter) return false;
      if (!q) return true;
      return (
        r.title.toLowerCase().includes(q) ||
        r.ingredients.some((i) => i.rawMaterialName.toLowerCase().includes(q))
      );
    });
  }, [state.recipes, unitFilter, searchText]);

  const startGuidedMode = (recipe: RecipeSop) => {
    setGuidedRecipe(recipe);
    setGuidedStepIdx(0);
    announceShort(`Membuka panduan langkah ${recipe.title}, total ${recipe.steps.length} langkah`);
  };

  const openEditPricingModal = (item: CatalogMenuItem) => {
    setEditingMenu(item);
    setPriceDraft(String(item.sellingPrice));
    setHppModeDraft(item.hppMode);
    setManualHppDraft(String(item.manualHpp || 0));
    setStockDraft(String(item.finishedStock || 0));
  };

  const handleSaveMenuPricing = () => {
    if (!editingMenu) return;
    const nextPrice = parseInt(priceDraft.replace(/\D/g, '') || '0', 10);
    const nextManualHpp = parseInt(manualHppDraft.replace(/\D/g, '') || '0', 10);
    const nextStock = parseInt(stockDraft.replace(/\D/g, '') || '0', 10);
    updateCatalogItemPricing(
      editingMenu.id,
      nextPrice,
      hppModeDraft,
      nextManualHpp,
      editingMenu.kind === 'barang_jadi' ? nextStock : undefined
    );
    setEditingMenu(null);
    announceShort('Pengaturan harga dan HPP disimpan');
  };

  const handleCreateRecipe = () => {
    if (!newRecipeTitle.trim()) {
      announceShort('Judul resep wajib diisi');
      return;
    }
    const chosenMat = state.materials.find((m) => m.id === newRecipeMatId);
    const qtyNum = Math.max(1, parseFloat(newRecipeMatQty) || 1);
    const stepsList = [newRecipeStep1.trim(), newRecipeStep2.trim()]
      .filter(Boolean)
      .map((txt, idx) => ({
        stepNumber: idx + 1,
        title: `Langkah ${idx + 1}`,
        instruction: txt,
      }));

    const created: RecipeSop = {
      id: makeUid('rcp'),
      unitId: newRecipeUnitId,
      title: newRecipeTitle.trim(),
      category: newRecipeUnitId === 'tepi' ? 'sop_jasa_pijat' : 'minuman_kopi',
      yieldPortions: 1,
      prepMinutes: 5,
      equipment: ['Standar peralatan unit KMH'],
      ingredients: chosenMat
        ? [
            {
              rawMaterialId: chosenMat.id,
              rawMaterialName: chosenMat.name,
              amount: qtyNum,
              recipeUnit: chosenMat.recipeUnit,
            },
          ]
        : [],
      overheadPerPortion: 500,
      steps:
        stepsList.length > 0
          ? stepsList
          : [{ stepNumber: 1, title: 'Langkah Utama', instruction: 'Ikuti takaran standar bahan.' }],
      inclusiveTips:
        newRecipeTip.trim() || 'Gunakan takaran terukur dan timer suara/getar untuk presisi.',
      updatedAt: new Date().toISOString(),
    };
    addOrUpdateRecipe(created);
    setNewRecipeTitle('');
    setNewRecipeStep1('');
    setNewRecipeStep2('');
    setNewRecipeTip('');
    setAddRecipeOpen(false);
    announceShort('Resep baru berhasil ditambahkan untuk semua user');
  };

  const handleCreateMenu = () => {
    if (!newMenuName.trim()) {
      announceShort('Nama menu wajib diisi');
      return;
    }
    const price = parseInt(newMenuPrice.replace(/\D/g, '') || '15000', 10);
    addCatalogMenuItem({
      sku: `KMH-${state.catalog.length + 1}`,
      name: newMenuName.trim(),
      shortSpokenName: (newMenuShort.trim() || newMenuName.trim()).slice(0, 18),
      unitId: newMenuUnitId,
      kind: newMenuKind,
      sellingPrice: price,
      hppMode: 'unset',
      manualHpp: 0,
      autoDeductBom: false,
      finishedStock: newMenuKind === 'barang_jadi' ? 10 : 0,
      minFinishedStock: 3,
      unitLabel: newMenuKind === 'jasa_layanan' ? 'sesi' : 'porsi',
      operatorSharePercent: newMenuUnitId === 'tepi' ? 70 : 20,
      active: true,
    });
    setNewMenuName('');
    setNewMenuShort('');
    setAddMenuOpen(false);
    announceShort('Menu baru berhasil ditambahkan ke kasir');
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.bgPage }}
      contentContainerStyle={{ padding: 14, paddingBottom: 48 }}
      keyboardShouldPersistTaps="handled"
    >
      <A11yText variant="title" isHeader style={{ marginBottom: 8 }}>
        Daftar Resep Semua User & Pengaturan HPP
      </A11yText>

      <View style={styles.wrapRow} accessibilityRole="tablist">
        <A11yButton
          compact
          variant="secondary"
          selected={subTab === 'resep_semua_user'}
          label="Daftar Resep & SOP (Semua User)"
          onPress={() => setSubTab('resep_semua_user')}
          style={{ marginRight: 8, marginBottom: 8 }}
        />
        <A11yButton
          compact
          variant="secondary"
          selected={subTab === 'katalog_hpp'}
          label="Harga Jual & Mode HPP Menu"
          onPress={() => setSubTab('katalog_hpp')}
          style={{ marginBottom: 8 }}
        />
      </View>

      {subTab === 'resep_semua_user' ? (
        <>
          <A11yCard style={{ backgroundColor: palette.bgElevated }}>
            <A11yText variant="body">
              Halaman ini terbuka untuk seluruh anggota KMH (barista KoPiCek, terapis TePi, maupun anggota UMKM) sebagai acuan takaran standar dan panduan langkah kerja inklusif.
            </A11yText>
            {!isReadOnlyViewer ? (
              <A11yButton
                compact
                variant="primary"
                label="+ Tambah Resep / SOP Baru"
                onPress={() => setAddRecipeOpen(true)}
                style={{ marginTop: 10 }}
              />
            ) : null}
          </A11yCard>

          <View style={styles.wrapRow}>
            {[
              { id: 'all', label: 'Semua Unit' },
              ...state.units.map((u) => ({ id: u.id, label: u.code })),
            ].map((u) => (
              <A11yButton
                key={u.id}
                compact
                variant="outline"
                selected={unitFilter === u.id}
                label={u.label}
                onPress={() => setUnitFilter(u.id)}
                style={{ marginRight: 8, marginBottom: 8 }}
              />
            ))}
          </View>

          <A11yField
            label="Cari Resep atau Nama Bahan"
            placeholder="Misal: Kopi Susu, V60, Pijat..."
            value={searchText}
            onChangeText={setSearchText}
          />

          {filteredRecipes.map((recipe) => {
            const hppCalc = computeRecipeHpp(recipe, state.materials);
            return (
              <A11yCard key={recipe.id}>
                <A11yText variant="section" isHeader style={{ marginBottom: 4 }}>
                  {recipe.title}
                </A11yText>
                <A11yText variant="caption" color={palette.textSecondary} style={{ marginBottom: 8 }}>
                  Hasil: {recipe.yieldPortions} porsi • Durasi: {recipe.prepMinutes} menit • Estimasi Modal Bahan (BOM):{' '}
                  {formatRp(hppCalc.hppPerPortion)}/porsi
                </A11yText>

                <A11yText variant="body" bold style={{ marginBottom: 4 }}>
                  Takaran Bahan Standar:
                </A11yText>
                {hppCalc.lineCosts.map((ing) => (
                  <A11yText key={ing.rawMaterialId} variant="body" style={{ marginLeft: 4 }}>
                    • {ing.amount} {ing.unit} {ing.name} ({formatRp(ing.cost)})
                  </A11yText>
                ))}

                <A11yText variant="body" bold style={{ marginTop: 8, marginBottom: 4 }}>
                  Peralatan:
                </A11yText>
                <A11yText variant="body" color={palette.textSecondary}>
                  {recipe.equipment.join(', ')}
                </A11yText>

                <View
                  style={[
                    styles.tipBox,
                    { backgroundColor: palette.bgElevated, borderColor: palette.border },
                  ]}
                >
                  <A11yText variant="caption" bold>
                    Panduan Aksesibel / Taktil & Suara:
                  </A11yText>
                  <A11yText variant="caption" color={palette.textSecondary}>
                    {recipe.inclusiveTips}
                  </A11yText>
                </View>

                <A11yButton
                  variant="primary"
                  label={`Buka Panduan Langkah (${recipe.steps.length} Tahap)`}
                  accessibilityHint="Membuka layar fokus satu langkah demi satu langkah beserta pembaca suara"
                  onPress={() => startGuidedMode(recipe)}
                  style={{ marginTop: 10 }}
                />
              </A11yCard>
            );
          })}
        </>
      ) : (
        <>
          <A11yCard style={{ backgroundColor: palette.bgElevated }}>
            <A11yText variant="subheading" isHeader style={{ marginBottom: 4 }}>
              Prinsip HPP Fleksibel KMH (Rekomendasi, Bukan Pengunci)
            </A11yText>
            <A11yText variant="caption" color={palette.textSecondary}>
              Harga jual di Kasir 100% bebas Anda tentukan (misal KoPiCek Rp 15.000). HPP boleh dibiarkan Rp 0 dulu, diisi taksiran kasar, atau diaktifkan otomatis dari takaran Resep & Supply Chain sebagai bahan rekomendasi untung/rugi.
            </A11yText>
            {!isReadOnlyViewer ? (
              <A11yButton
                compact
                variant="primary"
                label="+ Tambah Menu Kasir Baru"
                onPress={() => setAddMenuOpen(true)}
                style={{ marginTop: 10 }}
              />
            ) : null}
          </A11yCard>

          {state.catalog.map((item) => {
            const info = resolveMenuItemHppAndRecommendation(
              item,
              state.recipes,
              state.materials
            );
            const modeLabel =
              item.hppMode === 'unset'
                ? 'Belum Diisi (Rp 0)'
                : item.hppMode === 'manual'
                ? `Taksiran Manual (${formatRp(item.manualHpp)})`
                : `Otomatis Resep (${formatRp(info.effectiveHpp)})`;

            return (
              <A11yCard key={item.id}>
                <A11yText variant="subheading" isHeader>
                  {item.name} ({item.sku})
                </A11yText>
                <A11yText variant="body" bold style={{ marginTop: 2 }}>
                  Harga Jual Aktif: {formatRp(item.sellingPrice)} / {item.unitLabel}
                </A11yText>
                <A11yText variant="caption" color={palette.textSecondary}>
                  Mode HPP saat ini: {modeLabel}
                </A11yText>

                <View
                  style={[
                    styles.tipBox,
                    {
                      backgroundColor: info.hppKnown ? palette.successBg : palette.warnBg,
                      borderColor: info.hppKnown ? palette.successBorder : palette.warnBorder,
                    },
                  ]}
                >
                  <A11yText
                    variant="caption"
                    bold
                    color={info.hppKnown ? palette.successText : palette.warnText}
                  >
                    Info & Rekomendasi UMKM:
                  </A11yText>
                  <A11yText
                    variant="caption"
                    color={info.hppKnown ? palette.successText : palette.warnText}
                  >
                    {info.advisoryNote}
                  </A11yText>
                </View>

                {!isReadOnlyViewer ? (
                  <A11yButton
                    compact
                    variant="outline"
                    label="Atur Harga Jual / Mode HPP"
                    accessibilityLabel={`Atur harga jual atau mode HPP untuk ${item.name}`}
                    onPress={() => openEditPricingModal(item)}
                    style={{ marginTop: 10 }}
                  />
                ) : null}
              </A11yCard>
            );
          })}
        </>
      )}

      {/* MODAL PANDUAN RESEP LANGKAH DEMI LANGKAH (STEP-BY-STEP BARISTA/TERAPIS) */}
      <Modal
        visible={Boolean(guidedRecipe)}
        animationType="slide"
        onRequestClose={() => {
          stopSpeaking();
          setGuidedRecipe(null);
        }}
      >
        {guidedRecipe ? (
          <View style={[styles.guidedContainer, { backgroundColor: palette.bgPage }]}>
            <View style={styles.rowBetween}>
              <A11yText variant="section" isHeader style={{ flex: 1, marginRight: 8 }}>
                {guidedRecipe.title}
              </A11yText>
              <A11yButton
                compact
                variant="outline"
                label="Tutup"
                onPress={() => {
                  stopSpeaking();
                  setGuidedRecipe(null);
                }}
              />
            </View>

            {(() => {
              const step = guidedRecipe.steps[guidedStepIdx] || guidedRecipe.steps[0];
              return (
                <ScrollView style={{ marginVertical: 14 }}>
                  <A11yCard style={{ backgroundColor: palette.bgSurface }}>
                    <A11yText variant="caption" bold color={palette.primary}>
                      LANGKAH {guidedStepIdx + 1} DARI {guidedRecipe.steps.length}
                    </A11yText>
                    <A11yText variant="title" isHeader style={{ marginVertical: 8 }}>
                      {step.title}
                    </A11yText>
                    <A11yText variant="section" style={{ fontWeight: '400', marginBottom: 12 }}>
                      {step.instruction}
                    </A11yText>
                    {step.durationSeconds ? (
                      <A11yText variant="body" bold color={palette.textSecondary}>
                        Patokan Durasi Waktu: {step.durationSeconds} detik
                      </A11yText>
                    ) : null}
                  </A11yCard>

                  <A11yButton
                    variant="secondary"
                    label="Bacakan Langkah Ini dengan Suara"
                    onPress={() =>
                      speakStepIndonesian(
                        `Langkah ${guidedStepIdx + 1}. ${step.title}. ${step.instruction}`
                      )
                    }
                    style={{ marginBottom: 12 }}
                  />
                </ScrollView>
              );
            })()}

            <View style={styles.rowBetween}>
              <A11yButton
                variant="outline"
                disabled={guidedStepIdx === 0}
                label="Langkah Sebelumnya"
                onPress={() => {
                  const prevIdx = Math.max(0, guidedStepIdx - 1);
                  setGuidedStepIdx(prevIdx);
                  announceShort(`Langkah ${prevIdx + 1}`);
                }}
                style={{ flex: 1, marginRight: 8 }}
              />
              <A11yButton
                variant="primary"
                disabled={guidedStepIdx >= guidedRecipe.steps.length - 1}
                label="Langkah Berikutnya"
                onPress={() => {
                  const nextIdx = Math.min(guidedRecipe.steps.length - 1, guidedStepIdx + 1);
                  setGuidedStepIdx(nextIdx);
                  announceShort(`Langkah ${nextIdx + 1}`);
                }}
                style={{ flex: 1 }}
              />
            </View>
          </View>
        ) : null}
      </Modal>

      {/* MODAL EDIT HARGA JUAL & 3-MODE HPP FLEKSIBEL */}
      <Modal
        visible={Boolean(editingMenu)}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setEditingMenu(null)}
      >
        <View style={styles.modalBackdrop}>
          <ScrollView
            accessibilityViewIsModal={true}
            style={[
              styles.modalSheet,
              { backgroundColor: palette.bgSurface, borderColor: palette.borderStrong },
            ]}
          >
            {editingMenu ? (
              <>
                <A11yText variant="section" isHeader style={{ marginBottom: 10 }}>
                  Atur Harga & HPP: {editingMenu.name}
                </A11yText>

                <A11yField
                  label="Harga Jual ke Pembeli (Bebas Ditentukan, Rp)"
                  keyboardType="numeric"
                  value={priceDraft}
                  onChangeText={setPriceDraft}
                />

                <A11yText variant="body" bold style={{ marginBottom: 6 }}>
                  Pilih Mode Perhitungan HPP (Modal):
                </A11yText>
                {(
                  [
                    {
                      id: 'unset',
                      label: '1. Belum Diisi (Rp 0 — Jual Pakai Harga Perkiraan Dulu)',
                    },
                    { id: 'manual', label: '2. Taksiran Manual (Ketik Angka Modal Perkiraan)' },
                    {
                      id: 'recipe_auto',
                      label: '3. Otomatis dari Takaran Resep & Harga Bahan Supply Chain',
                    },
                  ] as { id: HppMode; label: string }[]
                ).map((opt) => (
                  <A11yButton
                    key={opt.id}
                    compact
                    variant="secondary"
                    selected={hppModeDraft === opt.id}
                    label={opt.label}
                    onPress={() => setHppModeDraft(opt.id)}
                    style={{ marginBottom: 8 }}
                  />
                ))}

                {hppModeDraft === 'manual' ? (
                  <A11yField
                    label="Angka HPP Perkiraan Manual per Porsi (Rp)"
                    keyboardType="numeric"
                    value={manualHppDraft}
                    onChangeText={setManualHppDraft}
                  />
                ) : null}

                {editingMenu.kind === 'barang_jadi' ? (
                  <A11yField
                    label="Stok Barang Jadi Saat Ini"
                    keyboardType="numeric"
                    value={stockDraft}
                    onChangeText={setStockDraft}
                  />
                ) : null}

                {editingMenu.recipeId ? (
                  <A11yText variant="caption" color={palette.textSecondary} style={{ marginBottom: 12 }}>
                    Info Resep Terhubung: HPP terhitung saat ini{' '}
                    {formatRpLisan(
                      computeRecipeHpp(
                        state.recipes.find((r) => r.id === editingMenu.recipeId),
                        state.materials
                      ).hppPerPortion
                    )}
                    .
                  </A11yText>
                ) : null}

                <View style={[styles.rowBetween, { marginBottom: 24 }]}>
                  <A11yButton
                    variant="outline"
                    label="Batal"
                    onPress={() => setEditingMenu(null)}
                    style={{ flex: 1, marginRight: 8 }}
                  />
                  <A11yButton
                    variant="primary"
                    label="Simpan Perubahan"
                    onPress={handleSaveMenuPricing}
                    style={{ flex: 1 }}
                  />
                </View>
              </>
            ) : null}
          </ScrollView>
        </View>
      </Modal>

      {/* MODAL TAMBAH RESEP BARU */}
      <Modal
        visible={addRecipeOpen}
        animationType="slide"
        onRequestClose={() => setAddRecipeOpen(false)}
      >
        <ScrollView
          style={{ flex: 1, backgroundColor: palette.bgPage }}
          contentContainerStyle={{ padding: 16, paddingBottom: 48 }}
        >
          <A11yText variant="title" isHeader style={{ marginBottom: 12 }}>
            Tambah Resep / SOP Baru
          </A11yText>

          <A11yField
            label="Judul Resep atau SOP Layanan"
            placeholder="Misal: Kopi Tubruk Jahe KMH"
            value={newRecipeTitle}
            onChangeText={setNewRecipeTitle}
          />

          <A11yText variant="body" bold style={{ marginBottom: 6 }}>
            Unit Usaha:
          </A11yText>
          <View style={styles.wrapRow}>
            {state.units.map((u) => (
              <A11yButton
                key={u.id}
                compact
                variant="secondary"
                selected={newRecipeUnitId === u.id}
                label={u.code}
                onPress={() => setNewRecipeUnitId(u.id)}
                style={{ marginRight: 8, marginBottom: 8 }}
              />
            ))}
          </View>

          <A11yText variant="body" bold style={{ marginBottom: 6 }}>
            Pilih Bahan Baku Utama dari Supply Chain:
          </A11yText>
          <View style={styles.wrapRow}>
            {state.materials.map((m) => (
              <A11yButton
                key={m.id}
                compact
                variant="outline"
                selected={newRecipeMatId === m.id}
                label={`${m.name} (${m.recipeUnit})`}
                onPress={() => setNewRecipeMatId(m.id)}
                style={{ marginRight: 6, marginBottom: 6 }}
              />
            ))}
          </View>

          <A11yField
            label="Jumlah Takaran Bahan Utama per Porsi"
            keyboardType="numeric"
            value={newRecipeMatQty}
            onChangeText={setNewRecipeMatQty}
          />
          <A11yField
            label="Instruksi Langkah 1"
            multiline
            value={newRecipeStep1}
            onChangeText={setNewRecipeStep1}
          />
          <A11yField
            label="Instruksi Langkah 2 (Opsional)"
            multiline
            value={newRecipeStep2}
            onChangeText={setNewRecipeStep2}
          />
          <A11yField
            label="Tips Taktil / Suara untuk Teman Netra"
            multiline
            value={newRecipeTip}
            onChangeText={setNewRecipeTip}
          />

          <View style={styles.rowBetween}>
            <A11yButton
              variant="outline"
              label="Batal"
              onPress={() => setAddRecipeOpen(false)}
              style={{ flex: 1, marginRight: 8 }}
            />
            <A11yButton
              variant="primary"
              label="Simpan Resep"
              onPress={handleCreateRecipe}
              style={{ flex: 1 }}
            />
          </View>
        </ScrollView>
      </Modal>

      {/* MODAL TAMBAH MENU KASIR BARU */}
      <Modal
        visible={addMenuOpen}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setAddMenuOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <ScrollView
            style={[
              styles.modalSheet,
              { backgroundColor: palette.bgSurface, borderColor: palette.borderStrong },
            ]}
          >
            <A11yText variant="section" isHeader style={{ marginBottom: 10 }}>
              Tambah Menu Baru ke Kasir
            </A11yText>
            <A11yField
              label="Nama Lengkap Produk / Jasa"
              placeholder="Misal: Es Cokelat KoPiCek"
              value={newMenuName}
              onChangeText={setNewMenuName}
            />
            <A11yField
              label="Nama Panggilan Singkat Suara TalkBack"
              placeholder="Misal: Es Cokelat"
              value={newMenuShort}
              onChangeText={setNewMenuShort}
            />
            <A11yField
              label="Harga Jual (Rp)"
              keyboardType="numeric"
              value={newMenuPrice}
              onChangeText={setNewMenuPrice}
            />
            <A11yText variant="body" bold style={{ marginBottom: 6 }}>
              Jenis Item:
            </A11yText>
            <View style={styles.wrapRow}>
              {[
                { id: 'racikan_resep', label: 'Racikan' },
                { id: 'barang_jadi', label: 'Barang Jadi' },
                { id: 'jasa_layanan', label: 'Jasa/Pijat' },
              ].map((k) => (
                <A11yButton
                  key={k.id}
                  compact
                  variant="secondary"
                  selected={newMenuKind === k.id}
                  label={k.label}
                  onPress={() => setNewMenuKind(k.id as CatalogItemKind)}
                  style={{ marginRight: 8, marginBottom: 8 }}
                />
              ))}
            </View>
            <A11yText variant="body" bold style={{ marginBottom: 6 }}>
              Unit Usaha:
            </A11yText>
            <View style={styles.wrapRow}>
              {state.units.map((u) => (
                <A11yButton
                  key={u.id}
                  compact
                  variant="outline"
                  selected={newMenuUnitId === u.id}
                  label={u.code}
                  onPress={() => setNewMenuUnitId(u.id)}
                  style={{ marginRight: 8, marginBottom: 8 }}
                />
              ))}
            </View>
            <View style={[styles.rowBetween, { marginBottom: 24 }]}>
              <A11yButton
                variant="outline"
                label="Batal"
                onPress={() => setAddMenuOpen(false)}
                style={{ flex: 1, marginRight: 8 }}
              />
              <A11yButton
                variant="primary"
                label="Tambahkan"
                onPress={handleCreateMenu}
                style={{ flex: 1 }}
              />
            </View>
          </ScrollView>
        </View>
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
  tipBox: {
    marginTop: 8,
    padding: 10,
    borderRadius: 8,
    borderWidth: 1,
  },
  guidedContainer: {
    flex: 1,
    padding: 18,
    justifyContent: 'space-between',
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
