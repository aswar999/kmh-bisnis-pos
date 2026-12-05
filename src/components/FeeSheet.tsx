import React, { useState } from 'react';
import { Modal, ScrollView, View } from 'react-native';

import { A11yButton, A11yCard, A11yChoice, A11yField, A11ySheetBackdrop, A11yText, useAccessibleTheme } from './A11yPrimitives';
import { useKmhStore } from '../context/KmhStoreContext';
import { notify } from '../services/a11yFeedback';
import { CatalogMenuItem } from '../types/models';
import { formatRp, parseDecimalInput } from '../utils/formatters';

/**
 * Tambah Biaya Lain: ongkos jalan, ongkos kirim, biaya bungkus. Disimpan sebagai jasa tanpa stok
 * dan tanpa modal, supaya tercatat sebagai baris sendiri di struk dan laporan, dan lain kali
 * tinggal dipilih. Bagi hasil ke petugas bisa diatur.
 */
export const FeeSheet: React.FC<{ visible: boolean; onClose: () => void; onAdd: (itemId: string) => void }> = ({ visible, onClose, onAdd }) => {
  const { state, saveMenuItem } = useKmhStore();
  const { palette } = useAccessibleTheme();
  const fees = state.catalog.filter((c) => c.feeItem && c.active);
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [shared, setShared] = useState<'usaha' | 'petugas'>('usaha');
  const [share, setShare] = useState('100');
  const [err, setErr] = useState('');

  const create = () => {
    const amount = parseInt(price.replace(/\D/g, '') || '0', 10);
    const pct = shared === 'petugas' ? Math.min(100, Math.max(0, parseDecimalInput(share))) : 0;
    const msg = !name.trim() ? 'Isi nama biaya, misalnya Ongkos jalan' : amount <= 0 ? 'Isi besar biayanya' : shared === 'petugas' && pct <= 0 ? 'Isi bagian petugas dalam persen' : '';
    if (msg) {
      setErr(msg);
      notify(msg, 'error');
      return;
    }
    const id = saveMenuItem({
      name: name.trim(),
      unitId: state.units[0]?.id || '',
      kind: 'jasa_layanan',
      sellingPrice: amount,
      unitLabel: 'kali',
      finishedStock: 0,
      operatorSharePercent: pct,
      manualHpp: 0,
      ingredients: [],
      active: true,
      feeItem: true,
    });
    setName('');
    setPrice('');
    setShared('usaha');
    setShare('100');
    onAdd(id);
  };

  const add = (c: CatalogMenuItem) => onAdd(c.id);

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <A11ySheetBackdrop>
        <View style={{ backgroundColor: palette.bgSurface, maxHeight: '92%', borderTopLeftRadius: 8, borderTopRightRadius: 8 }}>
          <ScrollView accessibilityViewIsModal contentContainerStyle={{ padding: 16 }} keyboardShouldPersistTaps="handled">
            <A11yText variant="section" isHeader style={{ marginBottom: 4 }}>
              Tambah Biaya Lain
            </A11yText>
            <A11yText variant="caption" color={palette.textSecondary} style={{ marginBottom: 12 }}>
              Misalnya ongkos jalan, ongkos kirim, atau biaya bungkus. Tercatat sebagai baris sendiri di struk dan laporan, tanpa mengubah harga produk.
            </A11yText>
            {fees.length > 0 ? (
              <View style={{ marginBottom: 12 }}>
                {fees.map((c) => (
                  <A11yButton
                    key={c.id}
                    variant="secondary"
                    label={`Tambah ${c.name}, ${formatRp(c.sellingPrice)}`}
                    onPress={() => add(c)}
                    style={{ marginBottom: 8 }}
                  />
                ))}
              </View>
            ) : null}
            <A11yCard>
              <A11yText variant="subheading" isHeader style={{ marginBottom: 8 }}>
                Biaya baru
              </A11yText>
              <A11yField
                label="Nama biaya"
                placeholder="Misal: Ongkos jalan rumah jauh"
                value={name}
                error={err}
                onChangeText={(v) => {
                  setName(v);
                  setErr('');
                }}
              />
              <A11yField label="Besar biaya (Rp)" keyboardType="number-pad" value={price} onChangeText={(v) => { setPrice(v); setErr(''); }} />
              <A11yChoice<'usaha' | 'petugas'>
                label="Uangnya untuk siapa?"
                value={shared}
                onChange={setShared}
                options={[
                  { value: 'usaha', label: 'Masuk usaha' },
                  { value: 'petugas', label: 'Dibagi ke petugas yang mengerjakan' },
                ]}
              />
              {shared === 'petugas' ? (
                <A11yField label="Bagian petugas (persen)" keyboardType="number-pad" value={share} onChangeText={setShare} />
              ) : null}
              <A11yButton label="Simpan dan Tambahkan" onPress={create} />
            </A11yCard>
            <A11yButton variant="outline" label="Tutup" onPress={onClose} style={{ marginTop: 12, marginBottom: 12 }} />
          </ScrollView>
        </View>
      </A11ySheetBackdrop>
    </Modal>
  );
};
