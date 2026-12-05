import React, { useMemo, useState } from 'react';
import { Modal, ScrollView, View } from 'react-native';

import { A11yButton, A11yChoice, A11yField, A11ySheetBackdrop, A11yText, useAccessibleTheme } from './A11yPrimitives';
import { useKmhStore } from '../context/KmhStoreContext';
import { confirmAction, notify } from '../services/a11yFeedback';
import { actorName } from '../utils/defaults';
import { formatAngka, formatRp, parseDecimalInput } from '../utils/formatters';
import { formatQty } from '../utils/units';
import { consumeMaterials, defaultShelfLife, productionTargets, productionUsage } from '../utils/production';

type Target = { kind: 'material' | 'item'; id: string };

/**
 * Catat Produksi: racikan (mis. Susu Cream, Espresso) atau barang jadi buatan sendiri
 * (mis. Kopsuren botol) dibuat lebih dulu. Bahan berkurang sekarang, hasilnya punya stok sendiri.
 * `initial` dipakai bila dibuka dari Pilihan satu barang.
 */
export const ProductionSheet: React.FC<{ visible: boolean; initial?: Target | null; onClose: () => void }> = ({ visible, initial, onClose }) =>
  visible ? <ProductionForm key={initial ? `${initial.kind}:${initial.id}` : 'semua'} initial={initial || null} onClose={onClose} /> : null;

const ProductionForm: React.FC<{ initial: Target | null; onClose: () => void }> = ({ initial, onClose }) => {
  const { state, recordProduction, makeProducedGood } = useKmhStore();
  /** Racikan dengan resep yang bisa dijadikan barang yang dibuat lebih dulu. */
  const mixable = state.catalog.filter((c) => c.active && c.kind === 'racikan_resep' && c.recipeId);
  const { palette } = useAccessibleTheme();
  const targets = useMemo(() => productionTargets(state), [state]);
  const [picked, setPicked] = useState(initial ? `${initial.kind}:${initial.id}` : targets.length === 1 ? `${targets[0].kind}:${targets[0].id}` : '');
  const chosen = targets.find((t) => `${t.kind}:${t.id}` === picked);
  const current =
    chosen?.kind === 'material' ? state.materials.find((m) => m.id === chosen.id) : chosen ? state.catalog.find((c) => c.id === chosen.id) : undefined;
  const [qty, setQty] = useState('');
  const [location, setLocation] = useState<'basecamp' | 'booth'>('basecamp');
  const [shelf, setShelf] = useState(defaultShelfLife(current?.shelfLifeDays));
  const [error, setError] = useState<string | undefined>();

  const q = parseDecimalInput(qty);
  /** Bahan terpakai ditulis dalam satuan yang mudah dibaca, mis. 1,5 kg, bukan 1500 gram. */
  const lineQty = (l: { id?: string; name: string; unit: string; qty: number }) => {
    const mat = state.materials.find((m) => m.name === l.name);
    return mat ? formatQty(mat, l.qty) : `${formatAngka(Math.round(l.qty * 100) / 100)} ${l.unit}`;
  };
  const preview = useMemo(() => {
    if (!chosen || q <= 0) return null;
    const usage = productionUsage(state, { kind: chosen.kind, id: chosen.id, quantity: q });
    if (usage.size === 0) return null;
    // Hitung coba saja, tanpa menyimpan, supaya pengguna tahu bahan apa yang akan berkurang.
    const dry = consumeMaterials(state.materials, usage, location, { nowIso: '', by: '', makeId: () => '', mutationType: 'produksi_bahan', note: '' });
    const lines = new Map<string, { name: string; unit: string; qty: number }>();
    dry.mutations.forEach((m) => {
      const prev = lines.get(m.rawMaterialId);
      lines.set(m.rawMaterialId, { name: m.rawMaterialName, unit: m.recipeUnit, qty: (prev?.qty || 0) - m.quantityRecipeUnit });
    });
    const short = dry.materials.filter((m) => m.stockBasecamp + m.stockBooth < -0.005).map((m) => m.name);
    return { lines: Array.from(lines.values()), cost: dry.cost, short };
  }, [chosen, q, location, state]);

  const save = () => {
    if (!chosen) {
      notify('Pilih dulu apa yang dibuat', 'error');
      return;
    }
    if (q <= 0) {
      setError(`Isi jumlah yang dibuat dalam ${chosen.unit}`);
      notify(`Isi jumlah yang dibuat dalam ${chosen.unit}`, 'error');
      return;
    }
    const res = recordProduction({
      kind: chosen.kind,
      id: chosen.id,
      quantity: q,
      location,
      shelfLifeDays: parseInt(shelf.replace(/\D/g, '') || '0', 10) || undefined,
      by: actorName(state),
    });
    notify(res.message, res.ok ? 'success' : 'error', res.ok ? 'saved' : undefined);
    if (res.ok) onClose();
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <A11ySheetBackdrop>
        <View style={{ backgroundColor: palette.bgSurface, maxHeight: '92%', borderTopLeftRadius: 8, borderTopRightRadius: 8 }}>
          <ScrollView contentContainerStyle={{ padding: 16 }} keyboardShouldPersistTaps="handled">
            <A11yText variant="section" isHeader style={{ marginBottom: 4 }}>
              Catat Produksi
            </A11yText>
            <A11yText variant="caption" color={palette.textSecondary} style={{ marginBottom: 12 }}>
              Untuk racikan atau botolan yang dibuat lebih dulu, sebelum ada pembeli. Bahannya berkurang sekarang, dan hasilnya
              punya stok sendiri.
            </A11yText>

            {targets.length === 0 ? (
              <A11yText style={{ marginBottom: 12 }}>
                Belum ada yang bisa diproduksi. Buat dulu bahan olahan di tab Stok, misalnya Susu Cream dari susu UHT dan
                creamer. Atau isi bahan per satu botol di produk berjenis barang jadi buatan sendiri.
              </A11yText>
            ) : null}
            {mixable.length > 0 ? (
              <View style={{ marginBottom: 12 }}>
                <A11yText variant="subheading" isHeader style={{ marginBottom: 6 }}>
                  Racikan yang ingin dibuat lebih dulu
                </A11yText>
                <A11yText variant="caption" style={{ marginBottom: 8 }}>
                  Racikan dibuat saat dipesan. Bila dibuat lebih dulu lalu disimpan, misalnya kopi botol untuk pesanan, jadikan barang yang
                  dibuat lebih dulu. Resepnya tetap, dan stoknya bertambah lewat Catat Produksi.
                </A11yText>
                {mixable.map((c) => (
                  <A11yButton
                    key={c.id}
                    compact
                    variant="outline"
                    label={`Buat ${c.name} Lebih Dulu`}
                    onPress={async () => {
                      const ok = await confirmAction(
                        `Buat ${c.name} lebih dulu?`,
                        `${c.name} akan punya stok sendiri. Bahan terpotong saat produksi dicatat, bukan saat terjual.`,
                        'Ya, Ubah',
                        false
                      );
                      if (!ok) return;
                      makeProducedGood(c.id);
                      setPicked(`item:${c.id}`);
                      notify(`${c.name} sekarang dibuat lebih dulu. Isi jumlah yang dibuat.`, 'success');
                    }}
                    style={{ marginBottom: 6 }}
                  />
                ))}
              </View>
            ) : null}
            {targets.length === 0 ? null : (
              <A11yChoice<string>
                label="Yang dibuat"
                value={picked}
                onChange={(v) => {
                  setPicked(v);
                  const t = targets.find((x) => `${x.kind}:${x.id}` === v);
                  const item = t?.kind === 'material' ? state.materials.find((m) => m.id === t.id) : state.catalog.find((c) => c.id === t?.id);
                  setShelf(defaultShelfLife(item?.shelfLifeDays));
                }}
                options={targets.map((t) => ({ value: `${t.kind}:${t.id}`, label: `${t.name} (${t.kind === 'material' ? 'racikan' : 'barang jadi'})` }))}
              />
            )}

            {chosen ? (
              <>
                <A11yField
                  label={`Jumlah yang dibuat (${chosen.unit})`}
                  keyboardType="decimal-pad"
                  value={qty}
                  error={error}
                  onChangeText={(v) => {
                    setQty(v);
                    setError(undefined);
                  }}
                />
                <A11yChoice<'basecamp' | 'booth'>
                  label="Disimpan di"
                  horizontal
                  value={location}
                  onChange={setLocation}
                  options={[
                    { value: 'basecamp', label: 'Gudang' },
                    { value: 'booth', label: 'Toko atau stan' },
                  ]}
                />
                <A11yField
                  label="Batas simpan (hari, boleh kosong)"
                  helperText="Isi bila hasil produksi disimpan untuk hari berikutnya. PeKa mengingatkan bila sudah melewati batas ini. Isian ini diingat untuk produksi berikutnya."
                  keyboardType="number-pad"
                  value={shelf}
                  onChangeText={setShelf}
                />
                {preview ? (
                  <View style={{ marginBottom: 12 }}>
                    <A11yText bold style={{ marginBottom: 4 }}>
                      Bahan yang terpakai
                    </A11yText>
                    {preview.lines.map((l) => (
                      <A11yText key={l.name}>
                        {lineQty(l)} {l.name}
                      </A11yText>
                    ))}
                    <A11yText style={{ marginTop: 4 }}>
                      Modal {formatRp(preview.cost)}, atau {formatRp(Math.round(preview.cost / q))} per {chosen.unit}.
                    </A11yText>
                    {preview.short.length > 0 ? (
                      <A11yText style={{ marginTop: 4 }}>
                        Perhatian: stok {preview.short.join(', ')} tercatat kurang. Produksi tetap dicatat, dan stoknya menjadi
                        minus sampai dihitung ulang atau dibelanjakan.
                      </A11yText>
                    ) : null}
                  </View>
                ) : null}
              </>
            ) : null}

            <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
              <A11yButton variant="outline" label="Batal" onPress={onClose} style={{ flex: 1 }} />
              {targets.length > 0 ? <A11yButton label="Simpan Produksi" onPress={save} style={{ flex: 1 }} /> : null}
            </View>
          </ScrollView>
        </View>
      </A11ySheetBackdrop>
    </Modal>
  );
};
