import { useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';

import { A11yField, A11yText, useAccessibleTheme } from '../components/A11yPrimitives';
import { GLOSSARY } from '../data/glossary';

/** Glosarium: penjelasan istilah pembukuan dengan bahasa sehari-hari. Tiap istilah adalah judul. */
export default function GlosariumScreen() {
  const { palette } = useAccessibleTheme();
  const [q, setQ] = useState('');
  const items = useMemo(() => {
    const k = q.trim().toLowerCase();
    if (!k) return GLOSSARY;
    return GLOSSARY.filter((g) => `${g.term} ${g.aka ?? ''} ${g.meaning}`.toLowerCase().includes(k));
  }, [q]);

  return (
    <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 48 }} keyboardShouldPersistTaps="handled">
      <A11yField label="Cari istilah" value={q} onChangeText={setQ} returnKeyType="search" />
      {items.length === 0 ? <A11yText>{`Tidak ada istilah yang cocok dengan "${q.trim()}".`}</A11yText> : null}
      {items.map((g) => (
        <View key={g.term} style={{ borderBottomWidth: 1, borderColor: palette.border, paddingVertical: 12 }}>
          <A11yText variant="subheading" isHeader>
            {g.term}
          </A11yText>
          {g.aka ? (
            <A11yText variant="caption" color={palette.textSecondary}>
              Disebut juga: {g.aka}
            </A11yText>
          ) : null}
          <A11yText style={{ marginTop: 4 }}>{g.meaning}</A11yText>
          {g.example ? (
            <A11yText variant="caption" color={palette.textSecondary} style={{ marginTop: 4 }}>
              Contoh: {g.example}
            </A11yText>
          ) : null}
        </View>
      ))}
    </ScrollView>
  );
}
