import React, { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type AccessibilityActionEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { confirmAction } from '../services/a11yFeedback';
import { useAccessibleTheme } from './A11yPrimitives';

/**
 * Tindakan untuk satu item (pola infiApp):
 * - TalkBack: muncul di menu Tindakan (usap ke atas lalu ke kanan, atau ketuk tiga jari).
 * - Semua orang: tekan lama (TalkBack: ketuk dua kali lalu tahan) membuka menu berisi tindakan yang sama.
 * `confirm` meminta konfirmasi dulu untuk tindakan yang tidak bisa dibatalkan.
 */
export type ItemAction = { key: string; label: string; onPress: () => void; confirm?: string; destructive?: boolean };

type Sheet = { open: (title: string, actions: ItemAction[]) => void; run: (a: ItemAction) => void };
const ActionsContext = createContext<Sheet>({ open: () => {}, run: (a) => a.onPress() });

export function ActionsProvider({ children }: { children: ReactNode }) {
  const { palette, fontBold, fontSemibold } = useAccessibleTheme();
  const [sheet, setSheet] = useState<{ title: string; actions: ItemAction[] } | null>(null);
  const open = useCallback((title: string, actions: ItemAction[]) => setSheet({ title, actions }), []);
  const run = useCallback((a: ItemAction) => {
    if (!a.confirm) {
      a.onPress();
      return;
    }
    confirmAction(a.label, a.confirm, a.label, !!a.destructive).then((ok) => ok && a.onPress());
  }, []);
  const value = useMemo(() => ({ open, run }), [open, run]);
  const close = () => setSheet(null);
  return (
    <ActionsContext.Provider value={value}>
      {children}
      {/* Dibuat saat dibuka supaya selalu di atas jendela lain yang sedang terbuka (mis. Riwayat Nota) */}
      {sheet ? (
      <Modal visible transparent animationType="fade" onRequestClose={close} statusBarTranslucent>
        <View style={styles.backdrop}>
          <SafeAreaView edges={['bottom']} style={[styles.sheet, { backgroundColor: palette.bgSurface, borderColor: palette.border }]}>
            <View accessibilityViewIsModal style={styles.inner}>
              <Text accessibilityRole="header" style={[styles.title, { color: palette.textPrimary, fontFamily: fontBold }]}>
                {sheet ? `Tindakan untuk ${sheet.title}` : ''}
              </Text>
              <ScrollView style={{ flexGrow: 0 }}>
                {sheet?.actions.map((a) => (
                  <Pressable
                    key={a.key}
                    accessibilityRole="button"
                    accessibilityLabel={a.label}
                    onPress={() => {
                      close();
                      // Beri waktu menu tertutup dulu supaya dialog konfirmasi mendapat fokus TalkBack.
                      setTimeout(() => run(a), 250);
                    }}
                    style={({ pressed }) => [
                      styles.item,
                      { borderColor: palette.border, backgroundColor: pressed ? palette.bgElevated : palette.bgSurface },
                    ]}
                  >
                    <Text
                      style={[styles.itemText, { color: a.destructive ? palette.dangerText : palette.textPrimary, fontFamily: fontSemibold }]}
                    >
                      {a.label}
                    </Text>
                  </Pressable>
                ))}
              </ScrollView>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Batal"
                onPress={close}
                style={[styles.cancel, { borderColor: palette.borderStrong }]}
              >
                <Text style={[styles.itemText, { color: palette.textPrimary, fontFamily: fontSemibold }]}>Batal</Text>
              </Pressable>
            </View>
          </SafeAreaView>
        </View>
      </Modal>
      ) : null}
    </ActionsContext.Provider>
  );
}

export function useActionSheet(): Sheet {
  return useContext(ActionsContext);
}

/** Props untuk elemen yang punya tindakan: menu Tindakan TalkBack + tekan lama. */
export function actionProps(sheet: Sheet, title: string, actions: ItemAction[]) {
  if (!actions.length) return {};
  return {
    accessibilityActions: actions.map((a) => ({ name: a.key, label: a.label })),
    onAccessibilityAction: (e: AccessibilityActionEvent) => {
      const a = actions.find((x) => x.key === e.nativeEvent.actionName);
      if (a) sheet.run(a);
    },
    onLongPress: () => sheet.open(title, actions),
    delayLongPress: 450,
  };
}

/**
 * Item daftar yang dibaca sebagai satu fokus. Ketuk dua kali menjalankan `onPress`;
 * tindakan lain lewat menu Tindakan TalkBack, tekan lama, atau tombol "Lainnya" untuk pengguna awas.
 */
export function ActionItem({
  label,
  title,
  actions,
  onPress,
  hint,
  style,
  children,
}: {
  label: string;
  title: string;
  actions: ItemAction[];
  onPress?: () => void;
  hint?: string;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const sheet = useActionSheet();
  const { palette, scale, fontSemibold } = useAccessibleTheme();
  return (
    <View style={[styles.row, style]}>
      <Pressable
        accessible
        accessibilityRole={onPress ? 'button' : undefined}
        accessibilityLabel={label}
        accessibilityHint={hint}
        onPress={onPress}
        style={({ pressed }) => [{ flex: 1, opacity: pressed ? 0.85 : 1 }]}
        {...actionProps(sheet, title, actions)}
      >
        {children}
      </Pressable>
      {actions.length ? (
        // Tombol untuk pengguna awas; TalkBack memakai menu Tindakan pada baris, jadi tombol ini disembunyikan.
        <Pressable
          importantForAccessibility="no-hide-descendants" aria-hidden
          accessibilityElementsHidden
          onPress={() => sheet.open(title, actions)}
          hitSlop={4}
          style={[styles.more, { borderColor: palette.border, minHeight: Math.round(48 * scale) }]}
        >
          <Text style={{ fontFamily: fontSemibold, fontSize: Math.round(15 * scale), color: palette.textPrimary }}>Lainnya</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.5)' },
  sheet: { borderTopLeftRadius: 8, borderTopRightRadius: 8, borderWidth: 1, maxHeight: '80%' },
  inner: { padding: 16, gap: 12 },
  title: { fontSize: 22, lineHeight: 28 },
  item: { minHeight: 56, justifyContent: 'center', paddingHorizontal: 8, borderBottomWidth: 1 },
  itemText: { fontSize: 19, lineHeight: 26 },
  cancel: { minHeight: 56, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderRadius: 4 },
  row: { flexDirection: 'row', alignItems: 'center' },
  more: { marginLeft: 8, paddingHorizontal: 12, borderWidth: 2, borderRadius: 4, justifyContent: 'center' },
});
