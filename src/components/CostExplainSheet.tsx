import React from 'react';
import { Modal, ScrollView, View } from 'react-native';

import { A11yButton, A11ySheetBackdrop, A11yText, useAccessibleTheme } from './A11yPrimitives';

/**
 * Penjelasan modal penuh satu produk ("Kenapa rugi?"). Satu kalimat per baris, dibaca TalkBack
 * berurutan dari atas, sama dengan urutan cara menghitungnya.
 */
export const CostExplainSheet: React.FC<{
  title: string | null;
  lines: string[];
  onClose: () => void;
  onOpenOverhead: () => void;
}> = ({ title, lines, onClose, onOpenOverhead }) => {
  const { palette } = useAccessibleTheme();
  if (!title) return null;
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <A11ySheetBackdrop>
        <View style={{ backgroundColor: palette.bgSurface, maxHeight: '92%', borderTopLeftRadius: 8, borderTopRightRadius: 8 }}>
          <ScrollView contentContainerStyle={{ padding: 16 }}>
            <A11yText variant="section" isHeader style={{ marginBottom: 10 }}>
              {title}
            </A11yText>
            {lines.map((line, i) => (
              <A11yText key={i} variant="body" style={{ marginBottom: 10 }}>
                {line}
              </A11yText>
            ))}
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
              <A11yButton variant="outline" label="Lihat Biaya Lain" onPress={onOpenOverhead} style={{ flex: 1 }} />
              <A11yButton label="Tutup" onPress={onClose} style={{ flex: 1 }} />
            </View>
          </ScrollView>
        </View>
      </A11ySheetBackdrop>
    </Modal>
  );
};
