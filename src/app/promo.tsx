import React, { useState } from 'react';
import { Modal, Pressable, ScrollView, View } from 'react-native';

import {
  A11yButton,
  A11yCard,
  A11yChoice,
  A11yField,
  A11ySheetBackdrop,
  A11ySwitchRow,
  A11yText,
  useAccessibleTheme,
} from '../components/A11yPrimitives';
import { actionProps, ItemAction, OptionsButton, useActionSheet, useDuplicateHidden } from '../components/actions';
import { TabScreen } from '../components/TabScreen';
import { useKmhStore } from '../context/KmhStoreContext';
import { notify } from '../services/a11yFeedback';
import { DiscountKind, DiscountShareBasis, Promo } from '../types/models';
import { formatRp, parseDecimalInput } from '../utils/formatters';
import { DEFAULT_SHARE_BASIS, DISCOUNT_KIND_LABEL, describePromo, promoUsage, SHARE_BASIS_LABEL, validatePromo } from '../utils/promo';

/**
 * Diskon dan Promo: diskon yang sering dipakai disimpan di sini, supaya kasir tinggal memilih
 * dan laporan bisa merinci potongan per promo.
 */
export default function PromoScreen() {
  const { state, savePromo, deletePromo, setDiscountShareBasis } = useKmhStore();
  const hasShare = state.catalog.some((c) => (c.operatorSharePercent || 0) > 0);
  const { palette } = useAccessibleTheme();
  const actionSheet = useActionSheet();
  const dupHidden = useDuplicateHidden();
  const promos = state.promos || [];
  const [editing, setEditing] = useState<Promo | 'baru' | null>(null);

  const promoActions = (p: Promo): ItemAction[] => [
    { key: 'ubah', label: 'Ubah promo', onPress: () => setEditing(p) },
    {
      key: 'aktif',
      label: p.active ? 'Matikan promo' : 'Nyalakan promo',
      onPress: () => {
        savePromo({ ...p, active: !p.active });
        notify(p.active ? `${p.name} dimatikan. Tidak muncul lagi di Kasir.` : `${p.name} dinyalakan`, 'success');
      },
    },
    {
      key: 'hapus',
      label: 'Hapus promo',
      destructive: true,
      confirm: `Hapus ${p.name}? Nota yang sudah memakai promo ini tetap tercatat dengan namanya.`,
      onPress: () => {
        deletePromo(p.id);
        notify(`${p.name} dihapus`, 'success');
      },
    },
  ];

  return (
    <TabScreen>
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 48 }}>
        <A11yText variant="caption" color={palette.textSecondary} style={{ marginBottom: 12 }}>
          Simpan diskon yang sering dipakai, supaya kasir tinggal memilih saat menerima bayaran. Diskon mengurangi penjualan, bukan
          biaya. Laporan Keuangan merinci potongan per promo.
        </A11yText>
        <A11yButton label="Tambah Promo" onPress={() => setEditing('baru')} style={{ marginBottom: 16 }} />

        {hasShare ? (
          <A11yCard>
            <A11yText variant="subheading" isHeader style={{ marginBottom: 8 }}>
              Bagi Hasil Saat Ada Diskon
            </A11yText>
            <A11yChoice<DiscountShareBasis>
              label="Bagian terapis atau barista dihitung"
              value={state.discountShareBasis || DEFAULT_SHARE_BASIS}
              onChange={(v) => {
                setDiscountShareBasis(v);
                notify(`Bagi hasil ${SHARE_BASIS_LABEL[v].label.toLowerCase()}. Berlaku untuk nota berikutnya.`, 'success');
              }}
              options={(Object.keys(SHARE_BASIS_LABEL) as DiscountShareBasis[]).map((k) => ({
                value: k,
                label: SHARE_BASIS_LABEL[k].label,
                description: SHARE_BASIS_LABEL[k].description,
              }))}
              style={{ marginBottom: 0 }}
            />
          </A11yCard>
        ) : null}

        <A11yText variant="subheading" isHeader style={{ marginTop: 8, marginBottom: 8 }}>
          Promo Tersimpan
        </A11yText>

        {promos.length === 0 ? <A11yText>Belum ada promo yang disimpan.</A11yText> : null}
        {promos.map((p) => {
          const use = promoUsage(state.sales, p.id);
          const status = p.active ? 'Aktif' : 'Tidak aktif';
          const desc = describePromo(p, state.catalog);
          const usage = use.count ? `Sudah dipakai ${use.count} kali, total potongan ${formatRp(use.total)}.` : 'Belum pernah dipakai.';
          return (
            <A11yCard key={p.id}>
              <Pressable
                accessible
                accessibilityRole="button"
                accessibilityLabel={`${p.name}. ${status}. ${desc}. ${usage}`}
                accessibilityHint="Ketuk dua kali untuk mengubah"
                onPress={() => setEditing(p)}
                {...actionProps(actionSheet, p.name, promoActions(p))}
              >
                <A11yText bold a11yHidden>
                  {p.name} ({status})
                </A11yText>
                <A11yText a11yHidden>{desc}</A11yText>
                <A11yText variant="caption" color={palette.textSecondary} a11yHidden>
                  {usage}
                </A11yText>
              </Pressable>
              <View {...dupHidden} style={{ flexDirection: 'row', justifyContent: 'flex-end', marginTop: 8 }}>
                <OptionsButton title={p.name} actions={promoActions(p)} />
              </View>
            </A11yCard>
          );
        })}
      </ScrollView>

      {editing ? (
        <PromoForm
          promo={editing === 'baru' ? null : editing}
          onClose={() => setEditing(null)}
          onSave={(p) => {
            savePromo(p);
            notify(editing === 'baru' ? `${p.name.trim()} disimpan` : `${p.name.trim()} diubah`, 'success');
            setEditing(null);
          }}
        />
      ) : null}
    </TabScreen>
  );
}

type PromoDraft = Omit<Promo, 'id' | 'createdAt'> & { id?: string };

const PromoForm: React.FC<{ promo: Promo | null; onClose: () => void; onSave: (p: PromoDraft) => void }> = ({ promo, onClose, onSave }) => {
  const { state } = useKmhStore();
  const { palette } = useAccessibleTheme();
  const [name, setName] = useState(promo?.name || '');
  const [kind, setKind] = useState<DiscountKind>(promo?.kind || 'persen');
  const [valueText, setValueText] = useState(promo ? String(promo.value) : '');
  const [maxText, setMaxText] = useState(promo?.maxDiscount ? String(promo.maxDiscount) : '');
  const [scope, setScope] = useState<'semua' | 'pilih'>(promo?.itemIds?.length ? 'pilih' : 'semua');
  const [itemIds, setItemIds] = useState<string[]>(promo?.itemIds || []);
  const [active, setActive] = useState(promo ? promo.active : true);
  const [err, setErr] = useState('');
  const items = state.catalog.filter((c) => c.active || itemIds.includes(c.id));

  const save = () => {
    const draft: PromoDraft = {
      id: promo?.id,
      name,
      kind,
      value: parseDecimalInput(valueText),
      itemIds: scope === 'pilih' ? itemIds : undefined,
      maxDiscount: kind === 'persen' ? parseDecimalInput(maxText) || undefined : undefined,
      active,
    };
    const problem = validatePromo(draft, scope === 'pilih');
    if (problem) {
      setErr(problem);
      notify(problem, 'error');
      return;
    }
    onSave(draft);
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <A11ySheetBackdrop>
        <View style={{ backgroundColor: palette.bgSurface, maxHeight: '92%', borderTopLeftRadius: 8, borderTopRightRadius: 8 }}>
          <ScrollView contentContainerStyle={{ padding: 16 }} keyboardShouldPersistTaps="handled">
            <A11yText variant="section" isHeader style={{ marginBottom: 8 }}>
              {promo ? `Ubah Promo: ${promo.name}` : 'Tambah Promo'}
            </A11yText>
            <A11yField label="Nama promo" placeholder="Misal: Promo Pelajar" value={name} onChangeText={setName} />
            <A11yChoice<DiscountKind>
              label="Jenis diskon"
              value={kind}
              onChange={setKind}
              options={(Object.keys(DISCOUNT_KIND_LABEL) as DiscountKind[]).map((k) => ({ value: k, label: DISCOUNT_KIND_LABEL[k] }))}
            />
            <A11yField
              label={kind === 'persen' ? 'Besar diskon (persen)' : 'Besar diskon (Rp)'}
              keyboardType="numeric"
              value={valueText}
              onChangeText={setValueText}
            />
            {kind === 'persen' ? (
              <A11yField
                label="Potongan paling banyak per nota (Rp, boleh kosong)"
                keyboardType="numeric"
                value={maxText}
                onChangeText={setMaxText}
              />
            ) : null}
            <A11yChoice<'semua' | 'pilih'>
              label="Berlaku untuk"
              value={scope}
              onChange={setScope}
              options={[
                { value: 'semua', label: 'Semua produk' },
                { value: 'pilih', label: 'Produk tertentu' },
              ]}
            />
            {scope === 'pilih' ? (
              <View style={{ marginBottom: 12 }}>
                {items.length === 0 ? <A11yText>Belum ada produk. Tambahkan produk dulu di tab Produk.</A11yText> : null}
                {items.map((c) => (
                  <A11ySwitchRow
                    key={c.id}
                    label={c.name}
                    description={formatRp(c.sellingPrice)}
                    value={itemIds.includes(c.id)}
                    onValueChange={(on) => setItemIds((prev) => (on ? [...prev, c.id] : prev.filter((x) => x !== c.id)))}
                  />
                ))}
              </View>
            ) : null}
            <A11ySwitchRow
              label="Promo aktif"
              description="Hanya promo aktif yang muncul di Kasir"
              value={active}
              onValueChange={setActive}
            />
            {err ? (
              <A11yText color={palette.dangerText} style={{ marginTop: 8 }}>
                {err}
              </A11yText>
            ) : null}
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
              <A11yButton variant="outline" label="Batal" onPress={onClose} style={{ flex: 1 }} />
              <A11yButton label="Simpan Promo" onPress={save} style={{ flex: 1 }} />
            </View>
          </ScrollView>
        </View>
      </A11ySheetBackdrop>
    </Modal>
  );
};
