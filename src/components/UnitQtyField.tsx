import React from 'react';
import { View } from 'react-native';

import { A11yChoice, A11yField } from './A11yPrimitives';
import { RawMaterial } from '../types/models';
import { findUnit, unitChoices } from '../utils/units';

/** Nilai pilihan "kemasan lain" di daftar satuan. */
export const NEW_PACK = '__kemasan_baru__';

type UnitSource = Pick<RawMaterial, 'recipeUnit' | 'purchaseUnit' | 'conversionFactor' | 'packUnits'>;

/**
 * Kolom jumlah dengan pilihan satuan, mis. 3 dus, 2,5 kilogram, atau 500 gram.
 * Nama satuan baku ditulis lengkap (kilogram, mililiter) supaya terbaca jelas oleh pembaca layar.
 * Jumlah diubah ke satuan dasar oleh pemanggil lewat toBaseQty.
 */
export const UnitQtyField: React.FC<{
  material: UnitSource;
  label: string;
  value: string;
  onChangeText: (v: string) => void;
  unit: string;
  onUnitChange: (unit: string) => void;
  error?: string;
  helperText?: string;
  /** Tampilkan pilihan "Kemasan lain" untuk menambah kemasan baru, mis. saat belanja. */
  allowNewPack?: boolean;
}> = ({ material, label, value, onChangeText, unit, onUnitChange, error, helperText, allowNewPack }) => {
  const options = unitChoices(material, unit).map((u) => ({
    value: u.name,
    label: u.kind === 'kemasan' && u.note ? `${u.spoken}, ${u.note}` : u.spoken,
  }));
  if (allowNewPack) options.push({ value: NEW_PACK, label: 'Kemasan lain, isi sendiri' });
  const current = unit === NEW_PACK ? 'kemasan baru' : findUnit(material, unit)?.spoken || unit;
  return (
    <View>
      <A11yField
        label={`${label} (dalam ${current})`}
        keyboardType="decimal-pad"
        value={value}
        error={error}
        helperText={helperText}
        onChangeText={onChangeText}
      />
      {options.length > 1 ? (
        <A11yChoice<string> label={`Satuan ${label.toLowerCase()}`} horizontal value={unit} onChange={onUnitChange} options={options} />
      ) : null}
    </View>
  );
};
