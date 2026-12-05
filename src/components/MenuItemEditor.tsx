import React, { useMemo, useState } from 'react';
import { Modal, ScrollView, StyleSheet, View } from 'react-native';
import { useKmhStore } from '../context/KmhStoreContext';
import {
  A11yButton,
  A11yCard,
  A11yField,
  A11ySheetBackdrop,
  A11yText,
  useAccessibleTheme,
} from './A11yPrimitives';
import { CatalogItemKind, CatalogMenuItem, RawMaterial, RecipeSop } from '../types/models';
import {
  formatAngka,
  formatRp,
  makeUid,
  parseDecimalInput,
  resolveMenuItemHppAndRecommendation,
} from '../utils/formatters';
import { computeOverhead, estimateOverheadForItem } from '../utils/overhead';
import { useRouter } from 'expo-router';
import { announceShort, notify, confirmAction } from '../services/a11yFeedback';
import { describeIntermediate, isIntermediateMaterial, unitCostOfMaterial } from '../utils/bom';
import { baseUnitName, convertQtyText, formatQty, isMeasureUnit, toBaseQty } from '../utils/units';
import { UnitQtyField } from './UnitQtyField';
import { GroupRow, groupsToRows, OptionGroupsEditor, rowsToGroups } from './OptionGroupsEditor';

/** Kelompok pilihan untuk permintaan cepat (kurang gula, tanpa es). */
const REQUEST_GROUP_ID = 'permintaan';

/** Jumlah bahan dalam satuan dasar, dari angka dan satuan yang diketik. */
const rowAmount = (mat: RawMaterial, r: { amountText: string; unit?: string }) =>
  toBaseQty(mat, parseDecimalInput(r.amountText), r.unit || baseUnitName(mat));

interface IngredientRow {
  key: string;
  rawMaterialId: string;
  amountText: string;
  /** Satuan yang diketik, mis. kg; disimpan tetap dalam satuan dasar bahan. Kosong = satuan dasar. */
  unit?: string;
}

const KIND_OPTIONS: { id: CatalogItemKind; label: string; hint: string; unit: string }[] = [
  {
    id: 'racikan_resep',
    label: 'Racikan / Olahan',
    hint: 'Dibuat saat dipesan dari bahan, mis. kopi seduh, nasi goreng. Stok bahan terpotong saat terjual.',
    unit: 'porsi',
  },
  {
    id: 'barang_jadi',
    label: 'Produk Jadi',
    hint: 'Punya stok sendiri: dibeli jadi (keripik kemasan, kaos) atau dibuat lebih dulu lalu disimpan (kopi botol, kue). Yang dibuat lebih dulu dicatat lewat Catat Produksi.',
    unit: 'pcs',
  },
  {
    id: 'jasa_layanan',
    label: 'Jasa / Layanan',
    hint: 'Menjual tenaga atau keahlian, mis. pijat, servis, potong rambut.',
    unit: 'sesi',
  },
];

const UNIT_PRESETS = ['gram', 'ml', 'pcs'];

/** Teks komposisi ringkas: "40 ml Espresso, 120 ml Susu" */
export function describeComposition(recipe: RecipeSop | undefined, materials: RawMaterial[]): string {
  if (!recipe || recipe.ingredients.length === 0) return '';
  return recipe.ingredients
    .map((ing) => {
      const mat = materials.find((m) => m.id === ing.rawMaterialId);
      return `${mat ? formatQty(mat, ing.amount) : `${formatAngka(ing.amount)} ${ing.recipeUnit}`} ${mat?.name || ing.rawMaterialName}`;
    })
    .join(', ');
}

interface MenuItemEditorProps {
  visible: boolean;
  /** Produk yang diubah; null/undefined = produk baru */
  item?: CatalogMenuItem | null;
  /** Prefill komposisi dari resep lama yang belum punya produk */
  fromRecipe?: RecipeSop | null;
  onClose: () => void;
}

export const MenuItemEditor: React.FC<MenuItemEditorProps> = ({
  visible,
  item,
  fromRecipe,
  onClose,
}) => {
  const router = useRouter();
  const { state, saveMenuItem, deleteMenuItem, addRawMaterial } = useKmhStore();
  const { palette } = useAccessibleTheme();

  const [name, setName] = useState('');

  const [fieldErr, setFieldErr] = useState<{ name?: string; newMat?: string }>({});
  const [priceText, setPriceText] = useState('');
  const [durationText, setDurationText] = useState('');
  const [minQtyText, setMinQtyText] = useState('');
  const [packRows, setPackRows] = useState<{ key: string; name: string; contains: string; price: string }[]>([]);
  /** Permintaan cepat, mis. kurang gula: dipilih kasir tanpa mengetik, tanpa mengubah harga. */
  const [requestRows, setRequestRows] = useState<{ key: string; name: string }[]>([]);
  /** Harga grosir: mulai beli berapa, harga per satuan. */
  const [groupRows, setGroupRows] = useState<GroupRow[]>([]);
  const [tierRows, setTierRows] = useState<{ key: string; minQty: string; price: string }[]>([]);
  const [kind, setKind] = useState<CatalogItemKind>('racikan_resep');
  const [unitId, setUnitId] = useState('');
  const [unitLabel, setUnitLabel] = useState('porsi');
  const [stockText, setStockText] = useState('0');
  const [manualHppText, setManualHppText] = useState('');
  const [shortName, setShortName] = useState('');
  const [shareText, setShareText] = useState('0');
  const [staffPriceText, setStaffPriceText] = useState('');
  const [staffFreeText, setStaffFreeText] = useState('');
  const [active, setActive] = useState(true);
  const [rows, setRows] = useState<IngredientRow[]>([]);
  const [showMore, setShowMore] = useState(false);

  // Pemilih bahan
  const [pickerRowKey, setPickerRowKey] = useState<string | null>(null);
  const [pickerSearch, setPickerSearch] = useState('');
  const [newMatOpen, setNewMatOpen] = useState(false);
  const [newMatName, setNewMatName] = useState('');
  const [newMatUnit, setNewMatUnit] = useState('gram');
  const [newMatPrice, setNewMatPrice] = useState('');
  const [newMatContent, setNewMatContent] = useState('');
  // Bahan olahan: dibuat dari bahan lain (mis. Espresso dari biji kopi)
  const [newMatIsIntermediate, setNewMatIsIntermediate] = useState(false);
  const [newMatComponents, setNewMatComponents] = useState<{ rawMaterialId: string; amountText: string }[]>([]);
  const [newMatYield, setNewMatYield] = useState('');

  // Isi ulang form setiap kali lembar dibuka untuk produk/resep yang berbeda
  // (pola "sesuaikan state saat prop berubah" dari dokumentasi React).
  const openKey = visible ? `${item?.id ?? ''}|${fromRecipe?.id ?? ''}` : null;
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  if (openKey !== loadedKey) {
    setLoadedKey(openKey);
    if (openKey !== null) loadForm();
  }

  function loadForm() {
    const recipe = item?.recipeId
      ? state.recipes.find((r) => r.id === item.recipeId)
      : fromRecipe || undefined;
    setName(item?.name || fromRecipe?.title || '');
    setPriceText(item ? String(item.sellingPrice) : '');
    setKind(item?.kind || 'racikan_resep');
    setUnitId(item?.unitId || fromRecipe?.unitId || state.units[0]?.id || '');
    setUnitLabel(item?.unitLabel || 'porsi');
    setStockText(String(item?.finishedStock ?? 0));
    setManualHppText(item && item.manualHpp > 0 ? String(item.manualHpp) : '');
    setShortName(item?.shortSpokenName || '');
    setShareText(String(item?.operatorSharePercent ?? 0));
    setDurationText(item?.durationMinutes ? String(item.durationMinutes) : '');
    setMinQtyText(item?.minQty ? String(item.minQty).replace('.', ',') : '');
    setPackRows((item?.sellPacks || []).map((p) => ({ key: makeUid('pk'), name: p.name, contains: String(p.contains), price: String(p.price) })));
    setGroupRows(groupsToRows(item?.optionGroups, REQUEST_GROUP_ID));
    setTierRows((item?.tierPrices || []).map((t) => ({ key: makeUid('tier'), minQty: String(t.minQty).replace('.', ','), price: String(t.price) })));
    setRequestRows(
      (item?.optionGroups?.find((g) => g.id === REQUEST_GROUP_ID)?.options || []).map((o) => ({ key: o.id, name: o.name }))
    );
    setStaffPriceText(item?.staffPrice ? String(item.staffPrice) : '');
    setStaffFreeText(item?.staffFreePerShift ? String(item.staffFreePerShift) : '');
    setActive(item?.active ?? true);
    setRows(
      (recipe?.ingredients || []).map((ing) => ({
        key: makeUid('row'),
        rawMaterialId: ing.rawMaterialId,
        amountText: formatAngka(ing.amount),
      }))
    );
    setShowMore(false);
  }

  // Barang jadi juga boleh punya resep: artinya dibuat sendiri, stoknya bertambah lewat Catat Produksi.
  const usesComposition = true;
  const filledRows = rows.filter((r) => r.rawMaterialId);

  const compositionCost = useMemo(
    () =>
      filledRows.reduce((acc, r) => {
        const mat = state.materials.find((m) => m.id === r.rawMaterialId);
        return acc + (mat ? rowAmount(mat, r) * unitCostOfMaterial(mat.id, state.materials) : 0);
      }, 0),
    [filledRows, state.materials]
  );

  const previewInfo = useMemo(() => {
    const price = parseDecimalInput(priceText);
    const hasComposition = usesComposition && filledRows.length > 0;
    const pseudo: CatalogMenuItem = {
      id: 'preview',
      sku: '',
      name,
      shortSpokenName: name,
      unitId,
      kind,
      sellingPrice: price,
      hppMode: hasComposition ? 'manual' : parseDecimalInput(manualHppText) > 0 ? 'manual' : 'unset',
      manualHpp: hasComposition ? Math.round(compositionCost) : parseDecimalInput(manualHppText),
      autoDeductBom: false,
      finishedStock: 0,
      minFinishedStock: 0,
      unitLabel: unitLabel || 'pcs',
      operatorSharePercent: parseDecimalInput(shareText),
      active: true,
    };
    return resolveMenuItemHppAndRecommendation(pseudo, [], []);
  }, [priceText, usesComposition, filledRows.length, compositionCost, manualHppText, name, unitId, kind, unitLabel, shareText]);

  const overheadResult = useMemo(() => computeOverhead(state), [state]);
  const fullCost = useMemo(() => {
    const price = parseDecimalInput(priceText);
    const overhead = estimateOverheadForItem(overheadResult, {
      sellingPrice: price,
      kind,
      durationMinutes: parseDecimalInput(durationText) || undefined,
    });
    const share = Math.round((price * parseDecimalInput(shareText)) / 100);
    const total = (previewInfo.hppKnown ? previewInfo.effectiveHpp : 0) + overhead + share;
    return { overhead, share, total, net: price - total };
  }, [overheadResult, priceText, kind, durationText, shareText, previewInfo]);

  const pickerMaterials = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    return state.materials.filter((m) => !q || m.name.toLowerCase().includes(q));
  }, [state.materials, pickerSearch]);

  const addRow = () => {
    const key = makeUid('row');
    setRows((prev) => [...prev, { key, rawMaterialId: '', amountText: '' }]);
    setPickerSearch('');
    setPickerRowKey(key);
  };

  const chooseMaterial = (mat: RawMaterial) => {
    if (!pickerRowKey) return;
    setRows((prev) =>
      prev.map((r) => (r.key === pickerRowKey ? { ...r, rawMaterialId: mat.id } : r))
    );
    setPickerRowKey(null);
    announceShort(`${mat.name} dipilih. Isi jumlahnya dalam ${mat.recipeUnit}`);
  };

  const closePicker = () => {
    // Baris baru yang batal dipilih bahannya dibuang
    setRows((prev) => prev.filter((r) => r.key !== pickerRowKey || r.rawMaterialId));
    setPickerRowKey(null);
    setNewMatOpen(false);
  };

  const createMaterialFromPicker = () => {
    const matName = newMatName.trim();
    if (!matName) {
      setFieldErr((e) => ({ ...e, newMat: 'Nama bahan wajib diisi' }));
      notify('Nama bahan wajib diisi', 'error');
      return;
    }
    const unit = newMatUnit.trim() || 'pcs';
    if (newMatIsIntermediate) {
      const components = newMatComponents
        .map((c) => ({ rawMaterialId: c.rawMaterialId, amount: parseDecimalInput(c.amountText) }))
        .filter((c) => c.amount > 0);
      const batchYield = parseDecimalInput(newMatYield);
      if (components.length === 0 || batchYield <= 0) {
        notify('Pilih bahan dasar, isi jumlahnya, dan isi hasil jadinya', 'error');
        return;
      }
      const id = addRawMaterial({
        code: `OLH-${String(state.materials.length + 1).padStart(3, '0')}`,
        name: matName,
        unitId: unitId || state.units[0]?.id || '',
        category: 'bahan_utama',
        purchaseUnit: '-',
        recipeUnit: unit,
        conversionFactor: 1,
        lastPurchasePackPrice: 0,
        costPerRecipeUnit: 0,
        stockBasecamp: 0,
        stockBooth: 0,
        minStockAlert: 0,
        madeFrom: components,
        batchYield,
      });
      if (pickerRowKey) {
        setRows((prev) => prev.map((r) => (r.key === pickerRowKey ? { ...r, rawMaterialId: id } : r)));
      }
      setNewMatName('');
      setNewMatComponents([]);
      setNewMatYield('');
      setNewMatIsIntermediate(false);
      setNewMatOpen(false);
      setPickerRowKey(null);
      notify(`Bahan olahan ${matName} ditambahkan. Isi jumlahnya dalam ${unit}`, 'success');
      return;
    }
    const price = parseDecimalInput(newMatPrice);
    const content = Math.max(1, parseDecimalInput(newMatContent) || 1);
    const costPerUnit = price > 0 ? price / content : 0;
    const newMat: Omit<RawMaterial, 'id'> = {
      code: `BHN-${String(state.materials.length + 1).padStart(3, '0')}`,
      name: matName,
      unitId: unitId || state.units[0]?.id || '',
      category: 'bahan_utama',
      purchaseUnit: content > 1 ? `kemasan (${formatAngka(content)} ${unit})` : unit,
      recipeUnit: unit,
      conversionFactor: content,
      lastPurchasePackPrice: price,
      costPerRecipeUnit: costPerUnit,
      stockBasecamp: 0,
      stockBooth: 0,
      minStockAlert: 0,
    };
    const id = addRawMaterial(newMat);
    if (pickerRowKey) {
      setRows((prev) => prev.map((r) => (r.key === pickerRowKey ? { ...r, rawMaterialId: id } : r)));
    }
    setNewMatName('');
    setNewMatPrice('');
    setNewMatContent('');
    setNewMatOpen(false);
    setPickerRowKey(null);
    notify(`Bahan ${matName} ditambahkan. Isi jumlahnya dalam ${unit}`, 'success');
  };

  const handleSave = () => {
    if (!name.trim()) {
      setFieldErr((e) => ({ ...e, name: 'Nama produk wajib diisi' }));
      notify('Nama produk wajib diisi', 'error');
      return;
    }
    saveMenuItem({
      id: item?.id,
      name,
      shortSpokenName: shortName,
      unitId: unitId || state.units[0]?.id || '',
      kind,
      sellingPrice: parseDecimalInput(priceText),
      unitLabel,
      finishedStock: parseDecimalInput(stockText),
      operatorSharePercent: parseDecimalInput(shareText),
      manualHpp: usesComposition && filledRows.length > 0 ? 0 : parseDecimalInput(manualHppText),
      ingredients: usesComposition
        ? filledRows.map((r) => {
            const mat = state.materials.find((m) => m.id === r.rawMaterialId);
            return { rawMaterialId: r.rawMaterialId, amount: mat ? rowAmount(mat, r) : parseDecimalInput(r.amountText) };
          })
        : [],
      active,
      durationMinutes: kind === 'jasa_layanan' ? parseDecimalInput(durationText) || undefined : undefined,
      minQty: parseDecimalInput(minQtyText) || undefined,
      // Kelompok lain (nanti: ukuran, tambahan, durasi) tetap dipertahankan.
      optionGroups: [
        ...rowsToGroups(groupRows),
        {
          id: REQUEST_GROUP_ID,
          name: 'Permintaan',
          multi: true,
          required: false,
          options: requestRows.filter((r) => r.name.trim()).map((r) => ({ id: r.key, name: r.name.trim(), priceDelta: 0 })),
        },
      ],
      tierPrices: tierRows.map((r) => ({ minQty: parseDecimalInput(r.minQty), price: parseInt(r.price.replace(/\D/g, '') || '0', 10) })),
      sellPacks: packRows.map((r) => ({ name: r.name, contains: parseDecimalInput(r.contains), price: parseInt(r.price.replace(/\D/g, '') || '0', 10) })),
      staffPrice: parseDecimalInput(staffPriceText) || undefined,
      staffFreePerShift: parseDecimalInput(staffFreeText) || undefined,
    });
    notify(item ? `Produk ${name.trim()} diperbarui` : `Produk ${name.trim()} ditambahkan ke kasir`, 'success');
    onClose();
  };

  const handleDelete = async () => {
    if (!item) return;
    const ok = await confirmAction(
      'Hapus produk?',
      `"${item.name}" akan dihapus dari daftar produk dan kasir. Riwayat penjualan lama tetap tersimpan.`,
      'Hapus Produk'
    );
    if (!ok) return;
    deleteMenuItem(item.id);
    notify(`Produk ${item.name} dihapus`, 'success');
    onClose();
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <A11ySheetBackdrop style={{ backgroundColor: palette.bgPage, justifyContent: 'flex-start' }}>
        <ScrollView
          accessibilityViewIsModal={true}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ padding: 16, paddingBottom: 48 }}
        >
          <View style={[styles.rowBetween, { marginBottom: 12 }]}>
            <A11yText variant="title" isHeader style={{ flex: 1, marginRight: 8 }}>
              {item ? 'Ubah Produk' : 'Tambah Produk Baru'}
            </A11yText>
            <A11yButton compact variant="outline" label="Tutup" onPress={onClose} />
          </View>

          <A11yField
            label="Nama produk"
            placeholder="mis. Es Kopi Susu"
            value={name}
            error={fieldErr.name}
            onChangeText={(v) => {
              setName(v);
              if (fieldErr.name) setFieldErr((e) => ({ ...e, name: undefined }));
            }}
            autoCapitalize="words"
          />
          <A11yField
            label="Harga jual (Rp)"
            keyboardType="number-pad"
            value={priceText}
            onChangeText={setPriceText}
          />
          {!item ? (
            <A11yButton
              compact
              variant="outline"
              label="Bantu Hitung Harga"
              accessibilityHint="Menutup editor ini lalu membuka panduan Hitung Harga Jual"
              onPress={() => {
                onClose();
                router.push('/hitung-harga');
              }}
              style={{ marginBottom: 12 }}
            />
          ) : null}

          <A11yText variant="body" bold style={{ marginBottom: 6 }}>
            Jenis
          </A11yText>
          <View accessibilityRole="radiogroup" accessibilityLabel="Jenis produk">
            {KIND_OPTIONS.map((opt) => (
              <A11yButton
                key={opt.id}
                compact
                variant="secondary"
                role="radio"
                selected={kind === opt.id}
                label={opt.label}
                accessibilityLabel={`${opt.label}. ${opt.hint}`}
                onPress={() => {
                  setKind(opt.id);
                  if (!item) setUnitLabel(opt.unit);
                }}
                style={{ marginBottom: 6, alignItems: 'flex-start' }}
              />
            ))}
          </View>
          <A11yText variant="caption" color={palette.textSecondary} style={{ marginBottom: 12 }}>
            {KIND_OPTIONS.find((k) => k.id === kind)?.hint}
          </A11yText>

          {state.units.length > 1 ? (
            <>
              <A11yText variant="body" bold style={{ marginBottom: 6 }}>
                Unit usaha
              </A11yText>
              <View style={styles.wrapRow}>
                {state.units.map((u) => (
                  <A11yButton
                    key={u.id}
                    compact
                    variant="outline"
                    role="radio"
                    selected={unitId === u.id}
                    label={u.name}
                    onPress={() => setUnitId(u.id)}
                    style={{ marginRight: 8, marginBottom: 8 }}
                  />
                ))}
              </View>
            </>
          ) : null}

          <A11yField
            label="Satuan jual"
            placeholder="mis. gelas, porsi, pcs, sesi"
            value={unitLabel}
            onChangeText={setUnitLabel}
          />

          {kind === 'barang_jadi' ? (
            <A11yField
              label="Stok saat ini"
              helperText={
                item
                  ? 'Mengubah angka ini dicatat seperti hitung ulang stok: kekurangannya dihitung sebagai kerugian. Untuk barang rusak, tumpah, atau terbuang, lebih jelas lewat tombol Pilihan, Catat rusak, tumpah, atau terbuang.'
                  : undefined
              }
              keyboardType="number-pad"
              value={stockText}
              onChangeText={setStockText}
            />
          ) : null}

          <OptionGroupsEditor rows={groupRows} onChange={setGroupRows} materials={state.materials} unitLabel={unitLabel} isService={kind === 'jasa_layanan'} />

          <A11yCard style={{ backgroundColor: palette.bgElevated }}>
            <A11yText variant="subheading" isHeader style={{ marginBottom: 4 }}>
              Permintaan cepat (opsional)
            </A11yText>
            <A11yText variant="caption" style={{ marginBottom: 8 }}>
              Permintaan yang sering, misalnya kurang gula, kurang es, atau tanpa es. Di Kasir tinggal dipilih tanpa mengetik, dan tercetak di struk.
              Harganya tidak berubah.
            </A11yText>
            {requestRows.map((r, i) => (
              <View key={r.key} style={{ marginBottom: 8 }}>
                <A11yField
                  label={`Permintaan ${i + 1}`}
                  placeholder="Misal: Kurang gula"
                  value={r.name}
                  onChangeText={(v) => setRequestRows((prev) => prev.map((x) => (x.key === r.key ? { ...x, name: v } : x)))}
                />
                <A11yButton
                  compact
                  variant="outline"
                  label={`Hapus ${r.name.trim() || `Permintaan ${i + 1}`}`}
                  onPress={() => setRequestRows((prev) => prev.filter((x) => x.key !== r.key))}
                />
              </View>
            ))}
            <A11yButton
              variant="secondary"
              label="Tambah Permintaan"
              onPress={() => setRequestRows((prev) => [...prev, { key: makeUid('opt'), name: '' }])}
            />
          </A11yCard>

          <A11yCard style={{ backgroundColor: palette.bgElevated }}>
            <A11yText variant="subheading" isHeader style={{ marginBottom: 4 }}>
              Harga grosir (opsional)
            </A11yText>
            <A11yText variant="caption" style={{ marginBottom: 8 }}>
              Harga per {unitLabel || 'pcs'} lebih murah bila beli banyak, misalnya mulai 10 {unitLabel || 'pcs'} jadi Rp3.500 per {unitLabel || 'pcs'}.
              Kasir memakainya otomatis sesuai jumlah di keranjang.
            </A11yText>
            {tierRows.map((r, i) => (
              <View key={r.key} style={{ marginBottom: 8 }}>
                <A11yField
                  label={`Mulai beli berapa ${unitLabel || 'pcs'} (harga grosir ${i + 1})`}
                  keyboardType="decimal-pad"
                  value={r.minQty}
                  onChangeText={(v) => setTierRows((prev) => prev.map((x) => (x.key === r.key ? { ...x, minQty: v } : x)))}
                />
                <A11yField
                  label={`Harga per ${unitLabel || 'pcs'} (Rp)`}
                  keyboardType="number-pad"
                  value={r.price}
                  onChangeText={(v) => setTierRows((prev) => prev.map((x) => (x.key === r.key ? { ...x, price: v } : x)))}
                />
                <A11yButton
                  compact
                  variant="outline"
                  label={`Hapus Harga Grosir ${i + 1}`}
                  onPress={() => setTierRows((prev) => prev.filter((x) => x.key !== r.key))}
                />
              </View>
            ))}
            <A11yButton
              variant="secondary"
              label="Tambah Harga Grosir"
              onPress={() => setTierRows((prev) => [...prev, { key: makeUid('tier'), minQty: '', price: '' }])}
            />
          </A11yCard>

          {kind === 'barang_jadi' ? (
            <A11yCard style={{ backgroundColor: palette.bgElevated }}>
              <A11yText variant="subheading" isHeader style={{ marginBottom: 4 }}>
                Harga per kemasan (opsional)
              </A11yText>
              <A11yText variant="caption" style={{ marginBottom: 8 }}>
                Untuk barang yang juga dijual per kemasan dengan harga sendiri, misalnya air mineral per dus isi 24. Di Kasir, pilih kemasannya lewat Pilihan, Ketik jumlah.
              </A11yText>
              {packRows.map((r, i) => (
                <View key={r.key} style={{ marginBottom: 8 }}>
                  <A11yField
                    label={`Nama kemasan ${i + 1}`}
                    placeholder="Misal: dus, pak, karung"
                    value={r.name}
                    onChangeText={(v) => setPackRows((prev) => prev.map((x) => (x.key === r.key ? { ...x, name: v } : x)))}
                  />
                  <A11yField
                    label={`Isi 1 ${r.name.trim() || 'kemasan'} (${unitLabel || 'pcs'})`}
                    keyboardType="decimal-pad"
                    value={r.contains}
                    onChangeText={(v) => setPackRows((prev) => prev.map((x) => (x.key === r.key ? { ...x, contains: v } : x)))}
                  />
                  <A11yField
                    label={`Harga jual per ${r.name.trim() || 'kemasan'} (Rp)`}
                    keyboardType="number-pad"
                    value={r.price}
                    onChangeText={(v) => setPackRows((prev) => prev.map((x) => (x.key === r.key ? { ...x, price: v } : x)))}
                  />
                  <A11yButton
                    compact
                    variant="outline"
                    label={`Hapus Kemasan ${r.name.trim() || i + 1}`}
                    onPress={() => setPackRows((prev) => prev.filter((x) => x.key !== r.key))}
                  />
                </View>
              ))}
              <A11yButton
                variant="secondary"
                label="Tambah Harga Kemasan"
                onPress={() => setPackRows((prev) => [...prev, { key: makeUid('pk'), name: '', contains: '', price: '' }])}
              />
            </A11yCard>
          ) : null}

          {kind === 'jasa_layanan' ? (
            <A11yField
              label="Lama pengerjaan (menit, opsional)"
              helperText="Dipakai untuk membagi biaya lain sesuai waktu kerja, mis. pijat 60 menit menanggung dua kali pijat 30 menit."
              keyboardType="number-pad"
              value={durationText}
              onChangeText={setDurationText}
            />
          ) : null}

          {isMeasureUnit(unitLabel) ? (
            <A11yField
              label={`Paling sedikit ditagih (${unitLabel}, opsional)`}
              helperText={`Misal laundry minimal 3 kg. Bila kurang, Kasir menagih jumlah ini dan mencatat jumlah sebenarnya.`}
              keyboardType="decimal-pad"
              value={minQtyText}
              onChangeText={setMinQtyText}
            />
          ) : null}

          {usesComposition ? (
            <A11yCard style={{ backgroundColor: palette.bgElevated }}>
              <A11yText variant="subheading" isHeader style={{ marginBottom: 4 }}>
                {kind === 'barang_jadi' ? `Bahan per ${unitLabel || 'pcs'}, bila dibuat sendiri` : `Komposisi bahan per ${unitLabel || 'porsi'}`}
              </A11yText>
              <A11yText variant="caption" color={palette.textSecondary} style={{ marginBottom: 10 }}>
                {kind === 'jasa_layanan'
                  ? 'Opsional. Isi bila jasa memakai bahan habis pakai, mis. minyak pijat.'
                  : kind === 'barang_jadi'
                    ? 'Opsional. Isi bila barang ini dibuat sendiri, mis. kopi botol. Stoknya bertambah lewat Catat Produksi. Kosongkan bila barang dibeli jadi.'
                    : 'Tambahkan semua bahan, mis. 40 ml Espresso dan 120 ml Susu.'}
              </A11yText>

              {rows.map((row, idx) => {
                const mat = state.materials.find((m) => m.id === row.rawMaterialId);
                if (!mat) return null;
                return (
                  <View key={row.key} style={[styles.ingRow, { borderColor: palette.border }]}>
                    <A11yText variant="body" bold style={{ marginBottom: 6 }}>
                      {idx + 1}. {mat.name}
                    </A11yText>
                    <View style={styles.rowBetween}>
                      <View style={{ flex: 1, marginRight: 8 }}>
                        <UnitQtyField
                          material={mat}
                          label={`Jumlah ${mat.name}`}
                          value={row.amountText}
                          onChangeText={(v) =>
                            setRows((prev) =>
                              prev.map((r) => (r.key === row.key ? { ...r, amountText: v } : r))
                            )
                          }
                          unit={row.unit || baseUnitName(mat)}
                          onUnitChange={(u) =>
                            setRows((prev) =>
                              prev.map((r) =>
                                r.key === row.key
                                  ? { ...r, unit: u, amountText: convertQtyText(mat, r.amountText, r.unit || baseUnitName(mat), u, parseDecimalInput) }
                                  : r
                              )
                            )
                          }
                        />
                      </View>
                      <A11yButton
                        compact
                        variant="danger"
                        label="Hapus"
                        accessibilityLabel={`Hapus bahan ${mat.name}`}
                        onPress={() => {
                          setRows((prev) => prev.filter((r) => r.key !== row.key));
                          notify(`${mat.name} dihapus dari komposisi`, 'success');
                        }}
                      />
                    </View>
                  </View>
                );
              })}

              <A11yButton
                variant="outline"
                label="+ Tambah Bahan"
                accessibilityHint="Membuka daftar bahan untuk dipilih atau dibuat baru"
                onPress={addRow}
              />
              {filledRows.length > 0 ? (
                <A11yText variant="body" bold style={{ marginTop: 10 }}>
                  Modal bahan: {formatRp(compositionCost)} per {unitLabel || 'porsi'}
                </A11yText>
              ) : null}
            </A11yCard>
          ) : null}

          {!usesComposition || filledRows.length === 0 ? (
            <A11yField
              label="Modal per item (Rp, opsional)"
              helperText="Boleh dikosongkan. Dipakai untuk menghitung untung di laporan."
              keyboardType="number-pad"
              value={manualHppText}
              onChangeText={setManualHppText}
            />
          ) : null}

          {parseDecimalInput(priceText) > 0 ? (
            <A11yText
              variant="caption"
              color={previewInfo.hppKnown ? palette.successText : palette.textSecondary}
              style={{ marginBottom: 12 }}
            >
              {previewInfo.advisoryNote}
            </A11yText>
          ) : null}

          {parseDecimalInput(priceText) > 0 ? (
            <A11yCard style={{ backgroundColor: palette.bgElevated }}>
              <A11yText variant="subheading" isHeader style={{ marginBottom: 4 }}>
                Modal penuh per {unitLabel || 'porsi'}
              </A11yText>
              {state.overheadSettings?.reviewedAt ? (
                <View accessible>
                  <A11yText variant="caption">
                    Modal bahan: {previewInfo.hppKnown ? formatRp(previewInfo.effectiveHpp) : 'belum diisi'}
                  </A11yText>
                  <A11yText variant="caption">Biaya lain (perkiraan): {formatRp(fullCost.overhead)}</A11yText>
                  {fullCost.share > 0 ? <A11yText variant="caption">Bagi hasil petugas: {formatRp(fullCost.share)}</A11yText> : null}
                  {previewInfo.hppKnown ? (
                    <A11yText bold color={fullCost.net < 0 ? palette.dangerText : palette.successText}>
                      Modal penuh {formatRp(fullCost.total)},{' '}
                      {fullCost.net < 0 ? `rugi ${formatRp(-fullCost.net)}` : `untung bersih ${formatRp(fullCost.net)}`}
                    </A11yText>
                  ) : null}
                </View>
              ) : (
                <>
                  <A11yText variant="body" style={{ marginBottom: 8 }}>
                    Tahukah Anda? Modal produk bukan hanya bahan. Ada juga bagian sewa, listrik, gaji, dan alat. Tanpa
                    itu, harga bisa terlihat untung padahal rugi.
                  </A11yText>
                  <A11yButton
                    compact
                    variant="outline"
                    label="Hitung Biaya Lain Saya"
                    accessibilityHint="Menutup editor ini lalu membuka halaman Hitung Biaya Lain"
                    onPress={() => {
                      onClose();
                      router.push('/biaya-lain');
                    }}
                  />
                </>
              )}
            </A11yCard>
          ) : null}

          <A11yButton
            compact
            variant="outline"
            selected={showMore}
            label={showMore ? 'Sembunyikan Pengaturan Lain' : 'Pengaturan Lain'}
            onPress={() => setShowMore((v) => !v)}
            style={{ marginBottom: 12 }}
          />
          {showMore ? (
            <>
              <A11yField
                label="Nama singkat untuk suara kasir"
                placeholder="mis. Kopi Susu"
                value={shortName}
                onChangeText={setShortName}
              />
              <A11yField
                label="Bagi hasil petugas (%)"
                helperText="Untuk usaha yang membagi hasil ke karyawan/mitra per penjualan. Isi 0 bila tidak ada."
                keyboardType="number-pad"
                value={shareText}
                onChangeText={setShareText}
              />
              <A11yField
                label="Harga karyawan (boleh kosong)"
                helperText="Harga tetap bila yang membeli karyawan sendiri. Kosongkan bila karyawan membayar harga biasa."
                keyboardType="number-pad"
                value={staffPriceText}
                onChangeText={setStaffPriceText}
              />
              <A11yField
                label="Jatah gratis karyawan per shift"
                helperText="Misalnya 1 berarti tiap karyawan boleh mengambil 1 gratis setiap shift. Bila tidak ada shift, dihitung per hari. Kosongkan bila tidak ada jatah."
                keyboardType="number-pad"
                value={staffFreeText}
                onChangeText={setStaffFreeText}
              />
              <A11yButton
                compact
                variant="secondary"
                role="switch"
                selected={active}
                accessibilityLabel="Tampil di kasir"
                label={active ? 'Tampil di Kasir: Ya' : 'Tampil di Kasir: Tidak'}
                onPress={() => setActive((v) => !v)}
                style={{ marginBottom: 12 }}
              />
            </>
          ) : null}

          <View style={styles.rowBetween}>
            <A11yButton
              variant="outline"
              label="Batal"
              onPress={onClose}
              style={{ flex: 1, marginRight: 8 }}
            />
            <A11yButton
              variant="primary"
              label={item ? 'Simpan' : 'Tambahkan Produk'}
              onPress={handleSave}
              style={{ flex: 1 }}
            />
          </View>
          {item ? (
            <A11yButton
              variant="danger"
              label="Hapus Produk Ini"
              onPress={handleDelete}
              style={{ marginTop: 16 }}
            />
          ) : null}
        </ScrollView>
      </A11ySheetBackdrop>

      {/* PEMILIH BAHAN (bisa sekaligus membuat bahan baru) */}
      <Modal
        visible={pickerRowKey !== null}
        animationType="slide"
        transparent={true}
        onRequestClose={closePicker}
      >
        <A11ySheetBackdrop>
          <ScrollView
            accessibilityViewIsModal={true}
            keyboardShouldPersistTaps="handled"
            style={[styles.sheet, { backgroundColor: palette.bgSurface, borderColor: palette.borderStrong }]}
            contentContainerStyle={{ paddingBottom: 32 }}
          >
            <View style={[styles.rowBetween, { marginBottom: 10 }]}>
              <A11yText variant="section" isHeader style={{ flex: 1, marginRight: 8 }}>
                {newMatOpen ? 'Bahan Baru' : 'Pilih Bahan'}
              </A11yText>
              <A11yButton compact variant="outline" label="Tutup" onPress={closePicker} />
            </View>

            {newMatOpen ? (
              <>
                <A11yField
                  label="Nama bahan"
                  placeholder="mis. Susu UHT"
                  value={newMatName}
                  error={fieldErr.newMat}
                  onChangeText={(v) => {
                    setNewMatName(v);
                    if (fieldErr.newMat) setFieldErr((e) => ({ ...e, newMat: undefined }));
                  }}
                  autoCapitalize="words"
                />
                <View style={styles.wrapRow}>
                  <A11yButton
                    compact
                    variant="secondary"
                    role="radio"
                    selected={!newMatIsIntermediate}
                    label="Bahan Dibeli"
                    accessibilityLabel="Bahan dibeli, mis. biji kopi, susu UHT"
                    onPress={() => setNewMatIsIntermediate(false)}
                    style={{ marginRight: 8, marginBottom: 8 }}
                  />
                  <A11yButton
                    compact
                    variant="secondary"
                    role="radio"
                    selected={newMatIsIntermediate}
                    label="Bahan Olahan"
                    accessibilityLabel="Bahan olahan, dibuat dari bahan lain, mis. espresso dari biji kopi"
                    onPress={() => setNewMatIsIntermediate(true)}
                    style={{ marginBottom: 8 }}
                  />
                </View>
                <A11yText variant="body" bold style={{ marginBottom: 6 }}>
                  Satuan takaran
                </A11yText>
                <View style={styles.wrapRow}>
                  {UNIT_PRESETS.map((u) => (
                    <A11yButton
                      key={u}
                      compact
                      variant="secondary"
                      role="radio"
                      selected={newMatUnit === u}
                      label={u}
                      onPress={() => setNewMatUnit(u)}
                      style={{ marginRight: 8, marginBottom: 8 }}
                    />
                  ))}
                </View>
                <A11yField
                  label="Satuan lain (opsional)"
                  placeholder="mis. lembar, sdm"
                  value={UNIT_PRESETS.includes(newMatUnit) ? '' : newMatUnit}
                  onChangeText={(v) => setNewMatUnit(v || 'gram')}
                />
                {newMatIsIntermediate ? (
                  <>
                    <A11yText variant="body" bold style={{ marginBottom: 4 }}>
                      Dibuat dari bahan apa saja?
                    </A11yText>
                    <A11yText variant="caption" color={palette.textSecondary} style={{ marginBottom: 8 }}>
                      Contoh Espresso: 13 gram Biji Kopi menghasilkan 40 ml. Stok yang terpotong saat
                      produk terjual adalah bahan dasarnya.
                    </A11yText>
                    <View style={styles.wrapRow}>
                      {state.materials
                        .filter((m) => !isIntermediateMaterial(m))
                        .map((m) => {
                          const picked = newMatComponents.some((c) => c.rawMaterialId === m.id);
                          return (
                            <A11yButton
                              key={m.id}
                              compact
                              variant="outline"
                              role="checkbox"
                              selected={picked}
                              label={m.name}
                              onPress={() =>
                                setNewMatComponents((prev) =>
                                  picked
                                    ? prev.filter((c) => c.rawMaterialId !== m.id)
                                    : [...prev, { rawMaterialId: m.id, amountText: '' }]
                                )
                              }
                              style={{ marginRight: 8, marginBottom: 8 }}
                            />
                          );
                        })}
                    </View>
                    {newMatComponents.map((c) => {
                      const m = state.materials.find((x) => x.id === c.rawMaterialId);
                      if (!m) return null;
                      return (
                        <A11yField
                          key={c.rawMaterialId}
                          label={`Jumlah ${m.name} (${m.recipeUnit})`}
                          keyboardType="decimal-pad"
                          value={c.amountText}
                          onChangeText={(v) =>
                            setNewMatComponents((prev) =>
                              prev.map((x) => (x.rawMaterialId === c.rawMaterialId ? { ...x, amountText: v } : x))
                            )
                          }
                        />
                      );
                    })}
                    <A11yField
                      label={`Hasil jadi (${newMatUnit})`}
                      placeholder="mis. 40"
                      keyboardType="decimal-pad"
                      value={newMatYield}
                      onChangeText={setNewMatYield}
                    />
                    {parseDecimalInput(newMatYield) > 0 && newMatComponents.length > 0 ? (
                      <A11yText variant="caption" color={palette.textSecondary} style={{ marginBottom: 10 }}>
                        Modal per {newMatUnit}:{' '}
                        {formatRp(
                          newMatComponents.reduce(
                            (acc, c) =>
                              acc +
                              parseDecimalInput(c.amountText) * unitCostOfMaterial(c.rawMaterialId, state.materials),
                            0
                          ) / parseDecimalInput(newMatYield)
                        )}
                      </A11yText>
                    ) : null}
                  </>
                ) : (
                <>
                <A11yField
                  label="Harga beli per kemasan (Rp, opsional)"
                  placeholder="mis. 20000"
                  keyboardType="number-pad"
                  value={newMatPrice}
                  onChangeText={setNewMatPrice}
                />
                <A11yField
                  label={`Isi per kemasan (${newMatUnit})`}
                  placeholder="mis. 1000"
                  keyboardType="decimal-pad"
                  value={newMatContent}
                  onChangeText={setNewMatContent}
                />
                {parseDecimalInput(newMatPrice) > 0 ? (
                  <A11yText variant="caption" color={palette.textSecondary} style={{ marginBottom: 10 }}>
                    Modal per {newMatUnit}:{' '}
                    {formatRp(parseDecimalInput(newMatPrice) / Math.max(1, parseDecimalInput(newMatContent) || 1))}
                  </A11yText>
                ) : null}
                </>
                )}
                <View style={styles.rowBetween}>
                  <A11yButton
                    variant="outline"
                    label="Kembali"
                    onPress={() => setNewMatOpen(false)}
                    style={{ flex: 1, marginRight: 8 }}
                  />
                  <A11yButton
                    variant="primary"
                    label="Simpan Bahan"
                    onPress={createMaterialFromPicker}
                    style={{ flex: 1 }}
                  />
                </View>
              </>
            ) : (
              <>
                <A11yButton
                  variant="primary"
                  label="+ Bahan Baru"
                  accessibilityHint="Membuat bahan yang belum ada di daftar"
                  onPress={() => {
                    setNewMatName(pickerSearch.trim());
                    setNewMatOpen(true);
                  }}
                  style={{ marginBottom: 12 }}
                />
                {state.materials.length > 5 ? (
                  <A11yField
                    label="Cari bahan"
                    value={pickerSearch}
                    onChangeText={setPickerSearch}
                    returnKeyType="search"
                  />
                ) : null}
                {pickerMaterials.length === 0 ? (
                  <A11yText variant="body" color={palette.textSecondary}>
                    {state.materials.length === 0
                      ? 'Belum ada bahan. Tekan "+ Bahan Baru" untuk membuatnya.'
                      : 'Bahan tidak ditemukan.'}
                  </A11yText>
                ) : null}
                {pickerMaterials.map((m) => (
                  <A11yButton
                    key={m.id}
                    variant="outline"
                    label={`${m.name} (${m.recipeUnit})`}
                    accessibilityLabel={
                      isIntermediateMaterial(m)
                        ? `${m.name}, bahan olahan: ${describeIntermediate(m, state.materials)}`
                        : `${m.name}, satuan ${m.recipeUnit}`
                    }
                    onPress={() => chooseMaterial(m)}
                    style={{ marginBottom: 8, alignItems: 'flex-start' }}
                  />
                ))}
              </>
            )}
          </ScrollView>
        </A11ySheetBackdrop>
      </Modal>
    </Modal>
  );
};

const styles = StyleSheet.create({
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  wrapRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
  },
  ingRow: {
    borderBottomWidth: 1,
    marginBottom: 10,
    paddingBottom: 4,
  },
  sheet: {
    maxHeight: '90%',
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    borderTopWidth: 2,
    padding: 18,
  },
});
