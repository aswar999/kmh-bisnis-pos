import React, { useMemo, useState } from 'react';
import { Modal, ScrollView, View } from 'react-native';

import { A11yButton, A11yCard, A11yChoice, A11yField, A11ySheetBackdrop, A11yText, useAccessibleTheme } from './A11yPrimitives';
import { useKmhStore } from '../context/KmhStoreContext';
import { notify } from '../services/a11yFeedback';
import { formatRp, parseDecimalInput } from '../utils/formatters';
import { actorName } from '../utils/defaults';
import { samePlace } from '../utils/eventShare';
import { baseUnitName, convertQtyText, formatQty, toBaseQty } from '../utils/units';
import { UnitQtyField } from './UnitQtyField';

const REASONS = ['Rusak', 'Basi atau kedaluwarsa', 'Dibuang atau hilang'];

/**
 * Mencatat sisa barang yang rusak, basi, atau dibuang. Stok berkurang dan modalnya menjadi kerugian.
 * Bila diisi nama acara, kerugian ikut mengurangi laba acara di Bagi Hasil Acara.
 */
export const WasteSheet: React.FC<{
  visible: boolean;
  onClose: () => void;
  eventName?: string;
  /** Barang yang langsung terpilih, mis. 'item:<id>' dari tombol Pilihan di tab Produk. */
  initialKey?: string;
}> = ({ visible, onClose, eventName, initialKey }) => {
  const { state, recordLeftoverWaste } = useKmhStore();
  const { palette } = useAccessibleTheme();
  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState(initialKey || '');
  // Dibuka lagi untuk barang lain: pilihan ikut berganti (disesuaikan saat render, bukan efek).
  const [lastInitial, setLastInitial] = useState(initialKey);
  if (lastInitial !== initialKey) {
    setLastInitial(initialKey);
    setPicked(initialKey || '');
  }
  const [qty, setQty] = useState('');
  const [unit, setUnit] = useState('');
  const [reason, setReason] = useState(REASONS[0]);

  const candidates = useMemo(() => {
    const q = search.trim().toLowerCase();
    const items = state.catalog
      .filter((c) => c.kind === 'barang_jadi' && c.finishedStock > 0)
      .map((c) => ({ key: `item:${c.id}`, name: c.name, label: `${c.name}, stok ${c.finishedStock} ${c.unitLabel}`, unit: c.unitLabel }));
    const mats = state.materials
      // Racikan hasil produksi (mis. sisa susu cream) juga bisa dicatat dibuang.
      .filter((m) => m.stockBooth + m.stockBasecamp > 0)
      .map((m) => ({
        key: `material:${m.id}`,
        name: m.name,
        label: `${m.name}, stok ${formatQty(m, m.stockBooth + m.stockBasecamp, { spoken: true })}`,
        unit: m.recipeUnit,
      }));
    return [...items, ...mats].filter((c) => !q || c.name.toLowerCase().includes(q));
  }, [state.catalog, state.materials, search]);

  const recorded = useMemo(
    () =>
      eventName
        ? state.stockMutations.filter((m) => samePlace(m.eventName, eventName) && m.mutationType === 'stok_opname_waste' && m.quantityRecipeUnit < 0)
        : [],
    [state.stockMutations, eventName]
  );
  const chosen = candidates.find((c) => c.key === picked);
  const chosenMat = chosen?.key.startsWith('material:') ? state.materials.find((m) => `material:${m.id}` === chosen.key) : undefined;
  // Satuan ikut berganti saat barang lain dipilih; bawaannya satuan dasar.
  const [unitFor, setUnitFor] = useState('');
  if (chosenMat && unitFor !== chosenMat.id) {
    setUnitFor(chosenMat.id);
    setUnit(baseUnitName(chosenMat));
  }

  const save = () => {
    if (!chosen) {
      notify('Pilih dulu barang atau bahan yang rusak', 'error');
      return;
    }
    const [kind, id] = chosen.key.split(':') as ['item' | 'material', string];
    const amount = chosenMat ? toBaseQty(chosenMat, parseDecimalInput(qty), unit) : parseDecimalInput(qty);
    const res = recordLeftoverWaste({ kind, id, qty: amount, reason, eventName, by: actorName(state) });
    notify(res.message, res.ok ? 'success' : 'error', res.ok ? 'saved' : undefined);
    if (res.ok) {
      setPicked('');
      setQty('');
    }
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <A11ySheetBackdrop style={{ backgroundColor: palette.bgPage, justifyContent: 'flex-start' }}>
        <ScrollView accessibilityViewIsModal contentContainerStyle={{ padding: 16, paddingBottom: 48 }} keyboardShouldPersistTaps="handled">
          <A11yText variant="title" isHeader style={{ marginBottom: 8 }}>
            Sisa Barang Rusak atau Dibuang
          </A11yText>
          <A11yText style={{ marginBottom: 12 }}>
            Catat barang yang tidak bisa dijual lagi. Stoknya berkurang dan modalnya dicatat sebagai kerugian
            {eventName ? `, termasuk mengurangi laba acara ${eventName}` : ''}. Barang yang masih bagus tidak perlu dicatat,
            karena tetap menjadi stok.
          </A11yText>

          <A11yField label="Cari barang atau bahan" value={search} onChangeText={setSearch} />
          {candidates.length === 0 ? (
            <A11yText style={{ marginBottom: 12 }}>
              {search.trim() ? `Tidak ada barang atau bahan bernama "${search.trim()}" yang punya stok.` : 'Tidak ada barang atau bahan yang punya stok.'}
            </A11yText>
          ) : (
            <A11yChoice<string>
              label="Barang atau bahan"
              value={picked}
              onChange={setPicked}
              options={candidates.map((c) => ({ value: c.key, label: c.label }))}
            />
          )}
          {chosen ? (
            <>
              {chosenMat ? (
                <UnitQtyField
                  material={chosenMat}
                  label={`Jumlah ${chosen.name}`}
                  value={qty}
                  onChangeText={setQty}
                  unit={unit}
                  onUnitChange={(u) => {
                    setQty((t) => convertQtyText(chosenMat, t, unit, u, parseDecimalInput));
                    setUnit(u);
                  }}
                />
              ) : (
                <A11yField label={`Jumlah ${chosen.name} (${chosen.unit})`} keyboardType="decimal-pad" value={qty} onChangeText={setQty} />
              )}
              <A11yChoice<string>
                label="Kenapa?"
                value={reason}
                onChange={setReason}
                options={REASONS.map((r) => ({ value: r, label: r }))}
              />
              <A11yButton label="Catat" onPress={save} style={{ marginBottom: 12 }} />
            </>
          ) : null}

          {recorded.length > 0 ? (
            <A11yCard>
              <A11yText variant="subheading" isHeader style={{ marginBottom: 6 }}>
                Sudah dicatat untuk acara {eventName}
              </A11yText>
              {recorded.map((m) => (
                <A11yText key={m.id}>
                  {m.rawMaterialName}, {-m.quantityRecipeUnit} {m.recipeUnit}, modal {formatRp(m.totalCostImpact)}
                </A11yText>
              ))}
            </A11yCard>
          ) : null}
          <View style={{ marginTop: 8 }}>
            <A11yButton variant="outline" label="Selesai" onPress={onClose} />
          </View>
        </ScrollView>
      </A11ySheetBackdrop>
    </Modal>
  );
};
