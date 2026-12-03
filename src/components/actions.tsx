import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

import { confirmAction } from '../services/a11yFeedback';

/**
 * Tindakan untuk satu item, selalu tampil sebagai tombol yang terlihat dan bisa difokus.
 * Tidak memakai menu Tindakan pembaca layar atau tekan lama, supaya mudah bagi pengguna yang
 * belum mahir memakai pembaca layar. `confirm` meminta konfirmasi dulu untuk tindakan yang tidak bisa dibatalkan.
 */
export type ItemAction = { key: string; label: string; onPress: () => void; confirm?: string; destructive?: boolean };

/** Menjalankan tindakan, dengan konfirmasi dulu bila diminta. */
export function runAction(a: ItemAction): void {
  if (!a.confirm) {
    a.onPress();
    return;
  }
  confirmAction(a.label, a.confirm, a.label, !!a.destructive).then((ok) => ok && a.onPress());
}

/** Menyala selama pembaca layar aktif, dan ikut berubah saat dinyalakan atau dimatikan. */
export function useScreenReaderOn(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isScreenReaderEnabled()
      .then((v) => alive && setOn(v))
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener('screenReaderChanged', setOn);
    return () => {
      alive = false;
      sub.remove();
    };
  }, []);
  return on;
}

/**
 * Untuk tombol yang sama persis dengan mengetuk kartunya (mis. Tambah di Kasir). Hanya disembunyikan
 * dari alat bantu saat pembaca layar aktif, supaya tidak terbaca dua kali. Saat pembaca layar mati,
 * tombol tetap terbaca oleh Voice Access, Switch Access, dan keyboard.
 */
export function useDuplicateHidden(): {
  importantForAccessibility?: 'no-hide-descendants';
  'aria-hidden'?: boolean;
  accessibilityElementsHidden?: boolean;
} {
  const on = useScreenReaderOn();
  return on ? { importantForAccessibility: 'no-hide-descendants', 'aria-hidden': true, accessibilityElementsHidden: true } : {};
}
