import { useState } from 'react';

import { A11yButton, A11yText, useAccessibleTheme } from './A11yPrimitives';

/** Jumlah catatan yang digambar sekali tampil. Daftar ribuan kartu membuat HP dan pembaca layar macet. */
export const PAGE_SIZE = 50;

/** Daftar panjang ditampilkan bertahap: 50 terbaru dulu, sisanya lewat tombol. */
export function usePaged<T>(
  items: readonly T[],
  pageSize = PAGE_SIZE,
  /** Berganti (mis. filter Hari Ini ke Semua): daftar kembali ke 50 terbaru. */
  resetKey?: string
): { visible: readonly T[]; total: number; more: () => void } {
  const [count, setCount] = useState(pageSize);
  const [lastKey, setLastKey] = useState(resetKey);
  if (lastKey !== resetKey) {
    setLastKey(resetKey);
    setCount(pageSize);
  }
  return { visible: items.slice(0, count), total: items.length, more: () => setCount((c) => c + pageSize) };
}

/** Keterangan jumlah dan tombol "Tampilkan Lagi" di bawah daftar. Tidak tampil bila semua sudah terlihat. */
export const ShowMoreButton: React.FC<{ shown: number; total: number; onPress: () => void; noun?: string }> = ({
  shown,
  total,
  onPress,
  noun = 'catatan',
}) => {
  const { palette } = useAccessibleTheme();
  if (shown >= total) return null;
  const next = Math.min(PAGE_SIZE, total - shown);
  return (
    <>
      <A11yText variant="caption" color={palette.textSecondary} style={{ marginTop: 8 }}>
        Menampilkan {shown} {noun} terbaru dari {total}.
      </A11yText>
      <A11yButton variant="outline" label={`Tampilkan ${next} Lagi`} onPress={onPress} style={{ marginTop: 8, marginBottom: 12 }} />
    </>
  );
};
