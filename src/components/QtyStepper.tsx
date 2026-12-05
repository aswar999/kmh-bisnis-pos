import React from 'react';
import { View } from 'react-native';

import { A11yButton, A11yField } from './A11yPrimitives';
import { announceShort } from '../services/a11yFeedback';
import { formatAngka, parseDecimalInput } from '../utils/formatters';

/**
 * Kolom jumlah dengan tombol kurang dan tambah, supaya kasir tidak selalu harus mengetik.
 * Tombol berlabel lengkap untuk pembaca layar, dan angka baru diumumkan setiap berubah.
 */
export const QtyStepper: React.FC<{
  label: string;
  value: string;
  onChangeText: (v: string) => void;
  /** Satuan untuk label tombol, mis. gelas. */
  unit: string;
  min?: number;
  max?: number;
  error?: string;
  helperText?: string;
  decimal?: boolean;
}> = ({ label, value, onChangeText, unit, min = 1, max, error, helperText, decimal }) => {
  const current = parseDecimalInput(value) || 0;
  const step = (delta: number) => {
    let next = Math.round((current + delta) * 100) / 100;
    if (next < min) next = min;
    if (max !== undefined && next > max) next = max;
    onChangeText(String(next).replace('.', ','));
    announceShort(`${formatAngka(next)} ${unit}`);
  };
  return (
    <View>
      <A11yField
        label={label}
        keyboardType={decimal ? 'decimal-pad' : 'number-pad'}
        value={value}
        error={error}
        helperText={helperText}
        onChangeText={onChangeText}
      />
      <View style={{ flexDirection: 'row', gap: 8, marginTop: -6, marginBottom: 12 }}>
        <A11yButton
          compact
          variant="outline"
          label="Kurangi (-)"
          accessibilityLabel={`Kurangi satu ${unit}`}
          disabled={current <= min}
          onPress={() => step(-1)}
          style={{ flex: 1 }}
        />
        <A11yButton
          compact
          variant="outline"
          label="Tambah (+)"
          accessibilityLabel={`Tambah satu ${unit}`}
          disabled={max !== undefined && current >= max}
          onPress={() => step(1)}
          style={{ flex: 1 }}
        />
      </View>
    </View>
  );
};
