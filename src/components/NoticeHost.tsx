import React, { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { CircleAlert, CircleCheck, Info, TriangleAlert, X } from 'lucide-react-native';
import { NoticeMessage, registerNoticeListener } from '../services/a11yFeedback';
import { useAccessibleTheme, A11yGroup } from './A11yPrimitives';

/** Lama pesan tampil sebelum hilang sendiri. Pesan gagal tidak hilang sendiri. */
const AUTO_HIDE_MS = 5000;

/**
 * Kotak pesan hasil tindakan di bagian bawah layar, untuk pengguna awas.
 * Pembaca layar sudah mendengar pesannya lewat notify(), jadi kotak ini bukan live region
 * di Android (supaya tidak dibaca dua kali), tapi tetap bisa difokus untuk dibaca ulang.
 */
export const NoticeHost: React.FC<{ bottomOffset?: number }> = ({ bottomOffset = 0 }) => {
  const { palette, scale, fontRegular } = useAccessibleTheme();
  const [notice, setNotice] = useState<NoticeMessage | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    registerNoticeListener((n) => {
      setNotice(n);
      if (timer.current) clearTimeout(timer.current);
      if (n.tone !== 'error' && !n.sticky) {
        timer.current = setTimeout(() => setNotice((cur) => (cur?.id === n.id ? null : cur)), AUTO_HIDE_MS);
      }
    });
    return () => {
      registerNoticeListener(null);
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  if (!notice) return null;

  const tone = {
    info: { bg: palette.bgSurface, border: palette.borderStrong, fg: palette.textPrimary, Icon: Info },
    success: { bg: palette.successBg, border: palette.successBorder, fg: palette.successText, Icon: CircleCheck },
    warning: { bg: palette.warnBg, border: palette.warnBorder, fg: palette.warnText, Icon: TriangleAlert },
    error: { bg: palette.dangerBg, border: palette.dangerBorder, fg: palette.dangerText, Icon: CircleAlert },
  }[notice.tone];
  const prefix = { info: '', success: 'Berhasil: ', warning: 'Perhatian: ', error: 'Gagal: ' }[notice.tone];

  return (
    <View pointerEvents="box-none" style={[styles.wrap, { bottom: bottomOffset + 8 }]}>
      <View
        accessibilityLiveRegion={Platform.OS === 'web' ? 'polite' : 'none'}
        style={[styles.box, { backgroundColor: tone.bg, borderColor: tone.border }]}
      >
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden>
          <tone.Icon size={Math.round(24 * scale)} color={tone.fg} />
        </View>
        <Text
          style={{ flex: 1, marginHorizontal: 10, color: tone.fg, fontFamily: fontRegular, fontSize: Math.round(17 * scale), lineHeight: Math.round(24 * scale) }}
        >
          {/* Awalan kata supaya status tidak hanya ditandai warna */}
          {prefix}
          {notice.message}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Tutup pesan"
          onPress={() => setNotice(null)}
          hitSlop={8}
          style={styles.close}
        ><A11yGroup>
          <X size={Math.round(22 * scale)} color={tone.fg} />
        </A11yGroup></Pressable>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 12, right: 12 },
  box: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 2,
    borderRadius: 4,
    paddingLeft: 12,
    paddingVertical: 8,
  },
  close: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
});
