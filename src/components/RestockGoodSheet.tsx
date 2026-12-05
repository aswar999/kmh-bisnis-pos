import React, { useState } from 'react';
import { Modal, ScrollView, View } from 'react-native';

import { useKmhStore } from '../context/KmhStoreContext';
import { confirmWalletShortfall, notify } from '../services/a11yFeedback';
import { CatalogMenuItem } from '../types/models';
import { formatRp } from '../utils/formatters';
import { A11yButton, A11yChoice, A11yField, A11ySheetBackdrop, A11yText, useAccessibleTheme } from './A11yPrimitives';
import { actorName, PERSONAL_WALLET, PERSONAL_WALLET_LABEL, walletIdOfType } from '../utils/defaults';

/**
 * Catat belanja barang jadi (beras, ban, minyak kemasan): stok bertambah dan modal per barang
 * menjadi rata-rata dari stok lama dan belanja baru.
 */
export const RestockGoodSheet: React.FC<{ item: CatalogMenuItem | null; onClose: () => void }> = ({ item, onClose }) =>
  // Dibuat ulang untuk tiap barang, jadi isian selalu mulai bersih
  item ? <RestockGoodForm key={item.id} item={item} onClose={onClose} /> : null;

const RestockGoodForm: React.FC<{ item: CatalogMenuItem; onClose: () => void }> = ({ item, onClose }) => {
  const { state, walletBalances, restockFinishedGood, addManualCashEntry } = useKmhStore();
  const { palette } = useAccessibleTheme();
  const [qty, setQty] = useState('');
  const [price, setPrice] = useState(item.hppMode === 'manual' && item.manualHpp > 0 ? String(item.manualHpp) : '');
  const [mode, setMode] = useState<'lunas_kas' | 'tempo_utang'>('lunas_kas');
  const [walletId, setWalletId] = useState(state.wallets[0]?.id || walletIdOfType(state.wallets, 'tunai'));
  const [supplier, setSupplier] = useState('');
  const [errors, setErrors] = useState<{ qty?: string; price?: string }>({});

  const q = parseInt(qty.replace(/\D/g, '') || '0', 10);
  const p = parseInt(price.replace(/\D/g, '') || '0', 10);
  const oldCost = item.hppMode === 'manual' && item.manualHpp > 0 ? item.manualHpp : p;
  const newAvg = q > 0 && p > 0 && item.finishedStock + q > 0 ? Math.round((item.finishedStock * oldCost + q * p) / (item.finishedStock + q)) : 0;

  const save = async () => {
    const next = {
      qty: q > 0 ? undefined : 'Isi jumlah barang yang dibeli',
      price: p > 0 ? undefined : 'Isi harga beli per barang',
    };
    setErrors(next);
    const first = next.qty || next.price;
    if (first) {
      notify(first, 'error');
      return;
    }
    // Uang pribadi: dicatat sebagai setoran modal ke laci tunai, lalu belanja dibayar dari sana.
    const personal = mode === 'lunas_kas' && walletId === PERSONAL_WALLET;
    const payWalletId = personal ? walletIdOfType(state.wallets, 'tunai') : walletId;
    if (mode === 'lunas_kas' && !personal) {
      const w = state.wallets.find((x) => x.id === walletId);
      if (w && !(await confirmWalletShortfall(w.name, walletBalances[w.id] || 0, q * p))) return;
    }
    if (personal) {
      addManualCashEntry({
        direction: 'in',
        activity: 'pendanaan',
        category: 'modal_dan_hibah',
        unitId: 'all',
        walletId: payWalletId,
        amount: q * p,
        description: `Uang pribadi untuk belanja ${item.name}`,
        recordedBy: actorName(state),
      });
    }
    restockFinishedGood({
      itemId: item.id,
      quantity: q,
      pricePerUnit: p,
      paymentMode: mode,
      walletId: payWalletId,
      supplierName: supplier.trim(),
      recordedBy: actorName(state),
    });
    notify(
      mode === 'lunas_kas'
        ? `Belanja ${q} ${item.unitLabel} ${item.name} dicatat, stok sekarang ${item.finishedStock + q}`
        : `Belanja ${q} ${item.unitLabel} ${item.name} dicatat sebagai utang`,
      'success',
      'saved'
    );
    onClose();
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <A11ySheetBackdrop>
        <View style={{ backgroundColor: palette.bgSurface, maxHeight: '92%', borderTopLeftRadius: 8, borderTopRightRadius: 8 }}>
          <ScrollView contentContainerStyle={{ padding: 16 }} keyboardShouldPersistTaps="handled">
            <A11yText variant="section" isHeader style={{ marginBottom: 4 }}>
              Catat Belanja Stok: {item.name}
            </A11yText>
            <A11yText variant="caption" color={palette.textSecondary} style={{ marginBottom: 12 }}>
              Stok sekarang {item.finishedStock} {item.unitLabel}
              {item.hppMode === 'manual' && item.manualHpp > 0 ? `, modal ${formatRp(item.manualHpp)} per ${item.unitLabel}` : ''}.
            </A11yText>
            <A11yField
              label={`Jumlah dibeli (${item.unitLabel})`}
              keyboardType="number-pad"
              value={qty}
              error={errors.qty}
              onChangeText={(v) => {
                setQty(v);
                setErrors((e) => ({ ...e, qty: undefined }));
              }}
            />
            <A11yField
              label={`Harga beli per ${item.unitLabel} (Rp)`}
              keyboardType="number-pad"
              value={price}
              error={errors.price}
              onChangeText={(v) => {
                setPrice(v);
                setErrors((e) => ({ ...e, price: undefined }));
              }}
            />
            {newAvg > 0 ? (
              <A11yText style={{ marginBottom: 12 }}>
                Total belanja {formatRp(q * p)}. Modal per {item.unitLabel} menjadi {formatRp(newAvg)} (rata-rata stok lama
                dan baru).
              </A11yText>
            ) : null}
            <A11yChoice<'lunas_kas' | 'tempo_utang'>
              label="Pembayaran"
              horizontal
              value={mode}
              onChange={setMode}
              options={[
                { value: 'lunas_kas', label: 'Dibayar sekarang' },
                { value: 'tempo_utang', label: 'Utang ke pemasok' },
              ]}
            />
            {mode === 'lunas_kas' ? (
              <A11yChoice<string>
                label="Dibayar dari"
                horizontal
                value={walletId}
                onChange={setWalletId}
                options={[...state.wallets.map((w) => ({ value: w.id, label: w.name })), { value: PERSONAL_WALLET, label: PERSONAL_WALLET_LABEL }]}
              />
            ) : null}
            <A11yField label="Nama pemasok (tidak wajib)" value={supplier} onChangeText={setSupplier} />
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
              <A11yButton variant="outline" label="Batal" onPress={onClose} style={{ flex: 1 }} />
              <A11yButton label="Simpan Belanja" onPress={save} style={{ flex: 1 }} />
            </View>
          </ScrollView>
        </View>
      </A11ySheetBackdrop>
    </Modal>
  );
};
