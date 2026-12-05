import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useKmhStore } from '../context/KmhStoreContext';
import {
  A11yButton,
  A11yCard,
  A11yField,
  A11yForm,
  A11yText,
  useAccessibleTheme, A11yGroup } from '../components/A11yPrimitives';
import { describeComposition, MenuItemEditor } from '../components/MenuItemEditor';
import { CatalogMenuItem, RecipeSop } from '../types/models';
import { formatRp, formatRpLisan, resolveMenuItemHppAndRecommendation } from '../utils/formatters';
import { computeOverhead, explainItemCost } from '../utils/overhead';
import { useRouter } from 'expo-router';
import { actionProps, ItemAction, OptionsButton, useActionSheet } from '../components/actions';
import { RestockGoodSheet } from '../components/RestockGoodSheet';
import { ProductionSheet } from '../components/ProductionSheet';
import { describeShelf, isProducedGood, shelfStatus } from '../utils/production';
import { CostExplainSheet } from '../components/CostExplainSheet';
import { WasteSheet } from '../components/WasteSheet';

const KIND_LABEL: Record<CatalogMenuItem['kind'], string> = {
  racikan_resep: 'Racikan',
  barang_jadi: 'Produk jadi',
  jasa_layanan: 'Jasa',
};

/**
 * Satu tempat untuk semua yang dijual: daftar produk + komposisi bahannya (resep sederhana).
 * Contoh tampilan: "Es Kopi Susu — 40 ml Espresso, 120 ml Susu, 15 ml Gula Aren".
 */
export const MenuAndRecipeScreen: React.FC = () => {
  const { state, sheetsConfig } = useKmhStore();
  const router = useRouter();
  const actionSheet = useActionSheet();
  const [restockItem, setRestockItem] = useState<CatalogMenuItem | null>(null);
  const [productionItem, setProductionItem] = useState<{ kind: 'item'; id: string } | null>(null);
  const [explain, setExplain] = useState<{ title: string; lines: string[] } | null>(null);
  const [wasteItemId, setWasteItemId] = useState<string | null>(null);
  // Modal penuh hanya ditampilkan setelah pemilik menghitung biaya lainnya
  const overhead = useMemo(() => (state.overheadSettings?.reviewedAt ? computeOverhead(state) : null), [state]);
  const losingCount = overhead ? overhead.items.filter((x) => x.netProfit !== null && x.netProfit < 0).length : 0;
  const { palette, scale } = useAccessibleTheme();
  const isReadOnlyViewer = sheetsConfig.drivePermissionRole === 'reader';

  const [searchText, setSearchText] = useState('');
  const [unitFilter, setUnitFilter] = useState('all');
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<CatalogMenuItem | null>(null);
  const [recipeSeed, setRecipeSeed] = useState<RecipeSop | null>(null);

  const openEditor = (item: CatalogMenuItem | null, fromRecipe: RecipeSop | null = null) => {
    setEditingItem(item);
    setRecipeSeed(fromRecipe);
    setEditorOpen(true);
  };

  const filteredMenu = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return state.catalog.filter((item) => {
      if (unitFilter !== 'all' && item.unitId !== unitFilter) return false;
      if (!q) return true;
      const recipe = state.recipes.find((r) => r.id === item.recipeId);
      return (
        item.name.toLowerCase().includes(q) ||
        (recipe?.ingredients || []).some((i) => i.rawMaterialName.toLowerCase().includes(q))
      );
    });
  }, [state.catalog, state.recipes, unitFilter, searchText]);

  // Resep lama yang belum ditautkan ke produk mana pun
  const orphanRecipes = useMemo(
    () =>
      state.recipes.filter(
        (r) =>
          r.ingredients.length > 0 &&
          !state.catalog.some((c) => c.recipeId === r.id) &&
          (unitFilter === 'all' || r.unitId === unitFilter)
      ),
    [state.recipes, state.catalog, unitFilter]
  );

  return (
    <A11yForm>
      <ScrollView
        style={{ flex: 1, backgroundColor: palette.bgPage }}
        contentContainerStyle={{ padding: 14, paddingBottom: 48 }}
        keyboardShouldPersistTaps="handled"
      >
        {/* Judul layar sudah ada di kepala tab, jadi di sini langsung tindakan */}
        {!isReadOnlyViewer ? (
          <View style={[styles.rowBetween, { marginBottom: 10, gap: 8 }]}>
            <A11yButton
              compact
              variant="primary"
              label="+ Tambah Produk"
              accessibilityHint="Membuat produk atau jasa baru untuk dijual di kasir"
              onPress={() => openEditor(null)}
              style={{ flex: 1 }}
            />
            <A11yButton
              compact
              variant="outline"
              label="Bantu Hitung"
              accessibilityHint="Hitung harga jual, gaji karyawan, bagi hasil acara, dan biaya lain"
              onPress={() => router.push('/bantu-hitung')}
              style={{ flex: 1 }}
            />
          </View>
        ) : null}

        {overhead && losingCount > 0 ? (
          <A11yText color={palette.dangerText} style={{ marginBottom: 10 }}>
            Perhatian: {losingCount} produk dijual di bawah modal penuhnya setelah biaya lain dihitung.
            {overhead.provisional
              ? ` Ini perkiraan dari ${overhead.daysOfData} hari penjualan.`
              : ''}{' '}
            Buka Pilihan pada produk itu, lalu pilih Kenapa rugi.
          </A11yText>
        ) : null}

        {state.catalog.length > 0 ? (
          <A11yField
            label="Cari produk atau bahan"
            value={searchText}
            onChangeText={setSearchText}
            returnKeyType="search"
          />
        ) : null}

        {state.units.length > 1 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ paddingBottom: 10 }}
          >
            {[{ id: 'all', name: 'Semua' }, ...state.units].map((u) => (
              <A11yButton
                key={u.id}
                compact
                variant="outline"
                role="tab"
                selected={unitFilter === u.id}
                label={u.name}
                accessibilityLabel={`Filter ${u.name}`}
                onPress={() => setUnitFilter(u.id)}
                style={{ marginRight: 8 }}
              />
            ))}
          </ScrollView>
        ) : null}

        {state.catalog.length === 0 ? (
          <A11yCard style={{ backgroundColor: palette.bgElevated }}>
            <A11yText variant="subheading" isHeader style={{ marginBottom: 6 }}>
              Belum ada produk
            </A11yText>
            <A11yText variant="body" color={palette.textSecondary} style={{ marginBottom: 12 }}>
              Tambahkan produk atau jasa yang Anda jual. Untuk racikan, isi komposisi bahannya
              agar modal dan stok bahan terhitung otomatis.
            </A11yText>
            {!isReadOnlyViewer ? (
              <A11yButton label="+ Tambah Produk Pertama" onPress={() => openEditor(null)} />
            ) : null}
          </A11yCard>
        ) : null}

        {state.catalog.length > 0 && filteredMenu.length === 0 ? (
          <A11yText style={{ marginBottom: 12 }}>
            {searchText.trim() ? `Tidak ada produk yang cocok dengan "${searchText.trim()}".` : 'Tidak ada produk di filter ini.'}
          </A11yText>
        ) : null}
        {filteredMenu.map((item) => {
          const recipe = state.recipes.find((r) => r.id === item.recipeId);
          const composition = describeComposition(recipe, state.materials);
          const info = resolveMenuItemHppAndRecommendation(item, state.recipes, state.materials);
          const produced = isProducedGood(item);
          const shelf = produced ? shelfStatus(state.stockMutations, { kind: 'item', id: item.id, shelfLifeDays: item.shelfLifeDays }) : null;
          const detailLine =
            (produced
              ? `Dibuat sendiri, stok ${item.finishedStock} ${item.unitLabel}. Bahan per ${item.unitLabel}: ${composition}${shelf ? `. ${describeShelf(shelf, item.unitLabel)}` : ''}`
              : '') ||
            composition ||
            (item.kind === 'barang_jadi'
              ? `Produk jadi, stok ${item.finishedStock} ${item.unitLabel}`
              : item.kind === 'jasa_layanan'
              ? 'Jasa, tanpa bahan'
              : 'Komposisi belum diisi');
          const canRestock = item.kind === 'barang_jadi' && !produced && !isReadOnlyViewer;
          const profitLine = info.hppKnown
            ? `Modal bahan ${formatRp(info.effectiveHpp)}, untung ${overhead ? 'sebelum biaya lain ' : ''}${formatRp(info.grossProfitPerUnit)}${
                info.marginPercent !== null ? ` (${info.marginPercent}%)` : ''
              }`
            : '';
          const cost = overhead?.items.find((x) => x.itemId === item.id);
          const rugi = cost && cost.netProfit !== null && cost.netProfit < 0 ? -cost.netProfit : 0;
          const estimate = overhead?.provisional ? ` (perkiraan dari ${overhead.daysOfData} hari penjualan)` : '';
          const openExplain = () =>
            overhead &&
            cost &&
            setExplain({
              title: `${rugi ? 'Kenapa rugi' : 'Rincian modal penuh'}: ${item.name}`,
              lines: explainItemCost(overhead, cost, item),
            });
          const actions: ItemAction[] = [
            ...(isReadOnlyViewer ? [] : [{ key: 'ubah', label: 'Ubah produk', onPress: () => openEditor(item) }]),
            ...(cost ? [{ key: 'kenapa', label: rugi ? 'Kenapa rugi?' : 'Rincian modal penuh', onPress: openExplain }] : []),
            ...(canRestock ? [{ key: 'belanja', label: 'Catat belanja stok', onPress: () => setRestockItem(item) }] : []),
            ...(produced && !isReadOnlyViewer
              ? [{ key: 'produksi', label: 'Catat produksi', onPress: () => setProductionItem({ kind: 'item' as const, id: item.id }) }]
              : []),
            ...(item.kind === 'barang_jadi' && item.finishedStock > 0 && !isReadOnlyViewer
              ? [{ key: 'rusak', label: 'Catat rusak, tumpah, atau terbuang', onPress: () => setWasteItemId(item.id) }]
              : []),
          ];
          const spoken = [
            `${item.name}, ${formatRpLisan(item.sellingPrice)} per ${item.unitLabel}`,
            rugi ? `Rugi ${formatRpLisan(rugi)} per ${item.unitLabel} setelah biaya lain${estimate}` : '',
            produced ? detailLine : composition ? `Komposisi: ${composition}` : detailLine,
            item.active ? '' : 'Tidak tampil di kasir',
          ]
            .filter(Boolean)
            .join('. ');

          return (
            <View key={item.id}>
            <Pressable
              accessible={true}
              accessibilityRole="button"
              accessibilityLabel={spoken}
              accessibilityHint={
                isReadOnlyViewer
                  ? undefined
                  : 'Ketuk dua kali untuk mengubah'
              }
              disabled={isReadOnlyViewer}
              onPress={() => openEditor(item)}
              {...actionProps(actionSheet, item.name, actions)}
              style={({ pressed }) => [
                styles.menuCard,
                {
                  minHeight: Math.round(56 * scale),
                  backgroundColor: palette.bgSurface,
                  borderColor: palette.border,
                  opacity: pressed ? 0.85 : item.active ? 1 : 0.6,
                },
              ]}
            ><A11yGroup>
              <View style={styles.rowBetween}>
                <A11yText variant="subheading" style={{ flex: 1, marginRight: 8 }}>
                  {item.name}
                </A11yText>
                <A11yText variant="subheading">{formatRp(item.sellingPrice)}</A11yText>
              </View>
              <A11yText variant="body" style={{ marginTop: 4 }}>
                {produced ? detailLine : composition ? `= ${composition}` : detailLine}
              </A11yText>
              {rugi ? (
                <A11yText variant="caption" bold color={palette.dangerText} style={{ marginTop: 4 }}>
                  Rugi {formatRp(rugi)} per {item.unitLabel} setelah biaya lain{estimate}
                </A11yText>
              ) : null}
              <A11yText variant="caption" color={palette.textSecondary} style={{ marginTop: 4 }}>
                {[KIND_LABEL[item.kind], `per ${item.unitLabel}`, profitLine, item.active ? '' : 'nonaktif']
                  .filter(Boolean)
                  .join(' • ')}
              </A11yText>
            </A11yGroup></Pressable>
            {/* Tombol Pilihan muncul bila ada tindakan selain mengetuk kartu, supaya tidak ada yang hanya lewat jalan pintas */}
            {actions.some((a) => a.key !== 'ubah') ? (
              <View style={{ flexDirection: 'row', justifyContent: 'flex-end', marginTop: -4, marginBottom: 12 }}>
                <OptionsButton title={item.name} actions={actions} />
              </View>
            ) : null}
            </View>
          );
        })}

        {orphanRecipes.length > 0 ? (
          <>
            <A11yText variant="section" isHeader style={{ marginTop: 12, marginBottom: 6 }}>
              Resep belum jadi produk
            </A11yText>
            {orphanRecipes.map((r) => (
              <A11yCard key={r.id}>
                <A11yText variant="subheading">{r.title}</A11yText>
                <A11yText variant="body" style={{ marginTop: 4 }}>
                  = {describeComposition(r, state.materials)}
                </A11yText>
                {!isReadOnlyViewer ? (
                  <A11yButton
                    compact
                    variant="outline"
                    label="Jadikan Produk"
                    accessibilityLabel={`Jadikan ${r.title} produk jual`}
                    onPress={() => openEditor(null, r)}
                    style={{ marginTop: 8, alignSelf: 'flex-start' }}
                  />
                ) : null}
              </A11yCard>
            ))}
          </>
        ) : null}
      </ScrollView>

      <RestockGoodSheet item={restockItem} onClose={() => setRestockItem(null)} />
      <ProductionSheet visible={Boolean(productionItem)} initial={productionItem} onClose={() => setProductionItem(null)} />
      <WasteSheet
        visible={Boolean(wasteItemId)}
        initialKey={wasteItemId ? `item:${wasteItemId}` : undefined}
        onClose={() => setWasteItemId(null)}
      />
      <CostExplainSheet
        title={explain?.title ?? null}
        lines={explain?.lines ?? []}
        onClose={() => setExplain(null)}
        onOpenOverhead={() => {
          setExplain(null);
          router.push('/biaya-lain');
        }}
      />
      <MenuItemEditor
        visible={editorOpen}
        item={editingItem}
        fromRecipe={recipeSeed}
        onClose={() => setEditorOpen(false)}
      />
    </A11yForm>
  );
};

const styles = StyleSheet.create({
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  menuCard: {
    borderWidth: 1.5,
    borderRadius: 12,
    padding: 14,
    marginBottom: 10,
  },
});
