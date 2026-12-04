import { useState } from 'react';
import { Image, Modal, ScrollView, View } from 'react-native';

import { A11yButton, A11ySheetBackdrop, A11yText, useAccessibleTheme } from './A11yPrimitives';
import { confirmAction, notify } from '../services/a11yFeedback';
import { deleteReceiptPhoto, pickReceiptPhoto, PhotoSource } from '../services/receiptPhotos';

/** Melihat foto bukti satu per satu, layar penuh. */
export const PhotoViewer: React.FC<{ uris: string[]; startIndex?: number; visible: boolean; onClose: () => void; title?: string }> = ({
  uris,
  startIndex = 0,
  visible,
  onClose,
  title = 'Foto bukti',
}) => {
  const { palette } = useAccessibleTheme();
  const [i, setI] = useState(startIndex);
  const idx = Math.min(i, Math.max(0, uris.length - 1));
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <A11ySheetBackdrop style={{ backgroundColor: palette.bgPage, justifyContent: 'flex-start' }}>
        <ScrollView accessibilityViewIsModal contentContainerStyle={{ padding: 16, paddingBottom: 48 }}>
          <A11yText variant="title" isHeader style={{ marginBottom: 8 }}>
            {title} {uris.length > 1 ? `${idx + 1} dari ${uris.length}` : ''}
          </A11yText>
          {uris[idx] ? (
            <Image
              source={{ uri: uris[idx] }}
              accessible
              accessibilityLabel={`${title} ${idx + 1}`}
              resizeMode="contain"
              style={{ width: '100%', aspectRatio: 3 / 4, backgroundColor: palette.bgElevated, marginBottom: 12 }}
            />
          ) : null}
          {uris.length > 1 ? (
            <View style={{ flexDirection: 'row', gap: 8, marginBottom: 8 }}>
              <A11yButton variant="secondary" label="Sebelumnya" disabled={idx === 0} onPress={() => setI(idx - 1)} style={{ flex: 1 }} />
              <A11yButton variant="secondary" label="Berikutnya" disabled={idx >= uris.length - 1} onPress={() => setI(idx + 1)} style={{ flex: 1 }} />
            </View>
          ) : null}
          <A11yButton variant="outline" label="Tutup" onPress={onClose} />
        </ScrollView>
      </A11ySheetBackdrop>
    </Modal>
  );
};

/** Ambil foto bukti dari kamera atau galeri; menampilkan galat yang mudah dipahami. */
export async function addPhoto(source: PhotoSource): Promise<string | null> {
  try {
    const uri = await pickReceiptPhoto(source);
    if (uri) notify('Foto bukti ditambahkan', 'success');
    return uri;
  } catch (e) {
    notify(e instanceof Error ? e.message : 'Foto gagal disimpan', 'error');
    return null;
  }
}

/**
 * Bagian "Bukti" pada formulir catatan uang: foto nota boleh dilampirkan, tidak wajib.
 */
export const ReceiptPhotosField: React.FC<{ uris: string[]; onChange: (uris: string[]) => void }> = ({ uris, onChange }) => {
  const { palette } = useAccessibleTheme();
  const [viewing, setViewing] = useState<number | null>(null);
  const add = async (src: PhotoSource) => {
    const uri = await addPhoto(src);
    if (uri) onChange([...uris, uri]);
  };
  const remove = async (k: number) => {
    const ok = await confirmAction('Hapus foto bukti?', `Foto bukti ${k + 1} dihapus dari catatan ini.`, 'Hapus Foto');
    if (!ok) return;
    deleteReceiptPhoto(uris[k]);
    onChange(uris.filter((_, j) => j !== k));
  };
  return (
    <View style={{ marginBottom: 12 }}>
      <A11yText bold style={{ marginBottom: 4 }}>
        Foto bukti (boleh kosong)
      </A11yText>
      <A11yText variant="caption" color={palette.textSecondary} style={{ marginBottom: 8 }}>
        Foto nota atau kuitansi membuat catatan bisa diperiksa lagi nanti, misalnya untuk urusan pajak.
      </A11yText>
      {uris.map((u, k) => (
        <View key={u} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 }}>
          <Image source={{ uri: u }} style={{ width: 56, height: 56, backgroundColor: palette.bgElevated }} accessibilityElementsHidden importantForAccessibility="no" />
          <A11yButton compact variant="secondary" label={`Lihat Foto ${k + 1}`} onPress={() => setViewing(k)} style={{ flex: 1 }} />
          <A11yButton compact variant="outline" label="Hapus" accessibilityLabel={`Hapus foto bukti ${k + 1}`} onPress={() => remove(k)} />
        </View>
      ))}
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <A11yButton compact variant="secondary" label="Foto Nota" accessibilityHint="Membuka kamera" onPress={() => add('kamera')} style={{ flex: 1 }} />
        <A11yButton compact variant="secondary" label="Pilih dari Galeri" onPress={() => add('galeri')} style={{ flex: 1 }} />
      </View>
      <PhotoViewer uris={uris} startIndex={viewing ?? 0} visible={viewing !== null} onClose={() => setViewing(null)} />
    </View>
  );
};
