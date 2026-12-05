import React from 'react';
import { View } from 'react-native';

import { A11yButton, A11yCard, A11yChoice, A11yField, A11yText, useAccessibleTheme } from './A11yPrimitives';
import { OptionGroup, RawMaterial } from '../types/models';
import { formatAngka, parseDecimalInput } from '../utils/formatters';

/**
 * Isian Pilihan Produk di Ubah Produk: kelompok seperti Ukuran (wajib pilih satu) atau Tambahan
 * (boleh beberapa). Setiap pilihan boleh mengubah harga dan bahan per satuan. Permintaan cepat
 * (tanpa harga) punya isian sendiri dan tidak diatur di sini.
 */

export interface MatRow {
  key: string;
  matId: string;
  amount: string;
}
export interface OptRow {
  key: string;
  id: string;
  name: string;
  price: string;
  mats: MatRow[];
  /** Lama kerja jasa untuk pilihan ini (menit). */
  minutes: string;
}
export interface GroupRow {
  key: string;
  id: string;
  name: string;
  mode: 'satu' | 'beberapa';
  options: OptRow[];
}

let seq = 0;
const k = (p: string) => `${p}-${Date.now().toString(36)}-${++seq}`;

/** Angka rupiah boleh minus, mis. -2000 untuk ukuran kecil. */
const parseSignedRp = (t: string) => (t.trim().startsWith('-') ? -1 : 1) * parseInt(t.replace(/\D/g, '') || '0', 10);

export function groupsToRows(groups: OptionGroup[] | undefined, skipId: string): GroupRow[] {
  return (groups || [])
    .filter((g) => g.id !== skipId)
    .map((g) => ({
      key: k('g'),
      id: g.id,
      name: g.name,
      mode: g.multi ? 'beberapa' : 'satu',
      options: g.options.map((o) => ({
        key: k('o'),
        id: o.id,
        name: o.name,
        price: o.priceDelta ? String(o.priceDelta) : '',
        mats: (o.materials || []).map((m) => ({ key: k('m'), matId: m.rawMaterialId, amount: String(m.amount).replace('.', ',') })),
        minutes: o.durationMinutes ? String(o.durationMinutes) : '',
      })),
    }));
}

export function rowsToGroups(rows: GroupRow[]): OptionGroup[] {
  return rows.map((g) => ({
    id: g.id,
    name: g.name,
    multi: g.mode === 'beberapa',
    // Pilih satu berarti wajib: selalu ada pilihan, bawaannya pilihan pertama.
    required: g.mode === 'satu',
    options: g.options.map((o) => ({
      id: o.id,
      name: o.name,
      priceDelta: parseSignedRp(o.price),
      materials: o.mats
        .map((m) => ({ rawMaterialId: m.matId, amount: (m.amount.trim().startsWith('-') ? -1 : 1) * Math.abs(parseDecimalInput(m.amount)) }))
        .filter((m) => m.rawMaterialId && m.amount !== 0),
      durationMinutes: parseDecimalInput(o.minutes) || undefined,
    })),
  }));
}

export const OptionGroupsEditor: React.FC<{
  rows: GroupRow[];
  onChange: (fn: (prev: GroupRow[]) => GroupRow[]) => void;
  materials: RawMaterial[];
  unitLabel: string;
  /** Jasa: setiap pilihan boleh punya lama kerja sendiri, mis. pijat 60 dan 90 menit. */
  isService?: boolean;
}> = ({ rows, onChange, materials, unitLabel, isService }) => {
  const { palette } = useAccessibleTheme();
  const setGroup = (gk: string, fn: (g: GroupRow) => GroupRow) => onChange((prev) => prev.map((g) => (g.key === gk ? fn(g) : g)));
  const setOpt = (gk: string, ok: string, fn: (o: OptRow) => OptRow) =>
    setGroup(gk, (g) => ({ ...g, options: g.options.map((o) => (o.key === ok ? fn(o) : o)) }));
  const matName = (id: string) => materials.find((m) => m.id === id);

  return (
    <A11yCard style={{ backgroundColor: palette.bgElevated }}>
      <A11yText variant="subheading" isHeader style={{ marginBottom: 4 }}>
        Pilihan produk (opsional)
      </A11yText>
      <A11yText variant="caption" style={{ marginBottom: 8 }}>
        Misalnya Ukuran (sedang, besar) atau Tambahan (extra shot, susu oat). Setiap pilihan boleh menambah harga dan bahan per{' '}
        {unitLabel || 'pcs'}. Pada kelompok pilih satu, pilihan pertama menjadi bawaan, jadi satu ketukan di Kasir tetap cukup.
      </A11yText>
      {rows.map((g, gi) => (
        <A11yCard key={g.key}>
          <A11yField
            label={`Nama kelompok ${gi + 1}`}
            placeholder="Misal: Ukuran, Tambahan, Durasi"
            value={g.name}
            onChangeText={(v) => setGroup(g.key, (x) => ({ ...x, name: v }))}
          />
          <A11yChoice<'satu' | 'beberapa'>
            label={`Cara memilih ${g.name.trim() || `kelompok ${gi + 1}`}`}
            value={g.mode}
            onChange={(v) => setGroup(g.key, (x) => ({ ...x, mode: v }))}
            options={[
              { value: 'satu', label: 'Wajib pilih satu', description: 'Misalnya ukuran atau durasi.' },
              { value: 'beberapa', label: 'Boleh beberapa atau tidak sama sekali', description: 'Misalnya tambahan.' },
            ]}
          />
          {g.options.map((o, oi) => (
            <View key={o.key} style={{ borderTopWidth: 1, borderColor: palette.border, paddingTop: 8, marginBottom: 8 }}>
              <A11yField
                label={`Pilihan ${oi + 1}${oi === 0 && g.mode === 'satu' ? ', bawaan' : ''}`}
                placeholder="Misal: Besar"
                value={o.name}
                onChangeText={(v) => setOpt(g.key, o.key, (x) => ({ ...x, name: v }))}
              />
              <A11yField
                label={`Tambahan harga ${o.name.trim() || ''} (Rp, boleh kosong)`}
                helperText="Tulis minus untuk harga lebih murah, misalnya -2000."
                keyboardType="numbers-and-punctuation"
                value={o.price}
                onChangeText={(v) => setOpt(g.key, o.key, (x) => ({ ...x, price: v }))}
              />
              {isService ? (
                <A11yField
                  label={`Lama kerja ${o.name.trim() || 'pilihan ini'} (menit, boleh kosong)`}
                  helperText="Untuk membagi biaya lain sesuai waktu kerja, misalnya pijat 90 menit menanggung lebih banyak dari 60 menit."
                  keyboardType="number-pad"
                  value={o.minutes}
                  onChangeText={(v) => setOpt(g.key, o.key, (x) => ({ ...x, minutes: v }))}
                />
              ) : null}
              {o.mats.map((m, mi) => (
                <View key={m.key} style={{ marginBottom: 6 }}>
                  <A11yChoice<string>
                    label={`Bahan ${mi + 1} untuk ${o.name.trim() || 'pilihan ini'}`}
                    value={m.matId}
                    onChange={(v) =>
                      setOpt(g.key, o.key, (x) => ({ ...x, mats: x.mats.map((y) => (y.key === m.key ? { ...y, matId: v } : y)) }))
                    }
                    options={materials.map((mat) => ({ value: mat.id, label: `${mat.name} (${mat.recipeUnit})` }))}
                  />
                  <A11yField
                    label={`Jumlah ${matName(m.matId)?.name || 'bahan'} per ${unitLabel || 'pcs'} (${matName(m.matId)?.recipeUnit || ''})`}
                    helperText="Tulis minus bila bahan resep berkurang, misalnya -150 untuk susu yang diganti."
                    keyboardType="numbers-and-punctuation"
                    value={m.amount}
                    onChangeText={(v) =>
                      setOpt(g.key, o.key, (x) => ({ ...x, mats: x.mats.map((y) => (y.key === m.key ? { ...y, amount: v } : y)) }))
                    }
                  />
                  <A11yButton
                    compact
                    variant="outline"
                    label={`Hapus Bahan ${matName(m.matId)?.name || mi + 1}`}
                    onPress={() => setOpt(g.key, o.key, (x) => ({ ...x, mats: x.mats.filter((y) => y.key !== m.key) }))}
                  />
                </View>
              ))}
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {materials.length ? (
                  <A11yButton
                    compact
                    variant="secondary"
                    label={`Tambah Bahan untuk ${o.name.trim() || `Pilihan ${oi + 1}`}`}
                    onPress={() =>
                      setOpt(g.key, o.key, (x) => ({ ...x, mats: [...x.mats, { key: k('m'), matId: materials[0].id, amount: '' }] }))
                    }
                  />
                ) : null}
                <A11yButton
                  compact
                  variant="outline"
                  label={`Hapus Pilihan ${o.name.trim() || oi + 1}`}
                  onPress={() => setGroup(g.key, (x) => ({ ...x, options: x.options.filter((y) => y.key !== o.key) }))}
                />
              </View>
            </View>
          ))}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            <A11yButton
              compact
              variant="secondary"
              label={`Tambah Pilihan ke ${g.name.trim() || `Kelompok ${gi + 1}`}`}
              onPress={() => setGroup(g.key, (x) => ({ ...x, options: [...x.options, { key: k('o'), id: k('opt'), name: '', price: '', mats: [], minutes: '' }] }))}
            />
            <A11yButton
              compact
              variant="outline"
              label={`Hapus Kelompok ${g.name.trim() || gi + 1}`}
              onPress={() => onChange((prev) => prev.filter((x) => x.key !== g.key))}
            />
          </View>
          {g.mode === 'satu' && g.options.length === 1 ? (
            <A11yText variant="caption" style={{ marginTop: 6 }}>
              Kelompok pilih satu sebaiknya punya paling sedikit dua pilihan, misalnya Sedang dan Besar.
            </A11yText>
          ) : null}
        </A11yCard>
      ))}
      <A11yButton
        variant="secondary"
        label="Tambah Kelompok Pilihan"
        onPress={() =>
          onChange((prev) => [...prev, { key: k('g'), id: k('grp'), name: '', mode: 'satu', options: [{ key: k('o'), id: k('opt'), name: '', price: '', mats: [], minutes: '' }] }])
        }
      />
      {rows.some((g) => g.options.some((o) => o.mats.some((m) => parseDecimalInput(m.amount) !== 0))) ? (
        <A11yText variant="caption" style={{ marginTop: 6 }}>
          Bahan pilihan ikut dipotong dari stok dan menambah modal, misalnya {formatAngka(18)} gram biji kopi untuk extra shot.
        </A11yText>
      ) : null}
    </A11yCard>
  );
};
