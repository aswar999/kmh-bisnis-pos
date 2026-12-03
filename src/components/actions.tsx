import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  AccessibilityInfo,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type AccessibilityActionEvent,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { confirmAction } from '../services/a11yFeedback';
import { A11yGroup, HIDDEN_FROM_A11Y, useAccessibleTheme } from './A11yPrimitives';

/**
 * Tindakan untuk satu item (pola infiApp):
 * - TalkBack: muncul di menu Tindakan (usap ke atas lalu ke kanan, atau ketuk tiga jari).
 * - Semua orang: tekan lama (TalkBack: ketuk dua kali lalu tahan) membuka menu berisi tindakan yang sama.
 * `confirm` meminta konfirmasi dulu untuk tindakan yang tidak bisa dibatalkan.
 */
export type ItemAction = { key: string; label: string; onPress: () => void; confirm?: string; destructive?: boolean };

/** Menyala selama pembaca layar (TalkBack) aktif, dan ikut berubah saat dinyalakan atau dimatikan. */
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
 * Untuk tombol yang mengulang isi menu Tindakan sebuah kartu. Hanya disembunyikan dari alat
 * bantu saat pembaca layar aktif (supaya satu kartu satu fokus). Saat TalkBack mati, tombol
 * tetap terbaca oleh Voice Access, Switch Access, dan keyboard, jadi bisa disebut namanya.
 */
export function useDuplicateHidden(): {
  importantForAccessibility?: 'no-hide-descendants';
  'aria-hidden'?: boolean;
  accessibilityElementsHidden?: boolean;
} {
  const on = useScreenReaderOn();
  return on ? { importantForAccessibility: 'no-hide-descendants', 'aria-hidden': true, accessibilityElementsHidden: true } : {};
}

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
        <View style={[styles.backdrop, { backgroundColor: palette.scrim }]}>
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
                  ><A11yGroup>
                    <Text {...HIDDEN_FROM_A11Y}
                      style={[styles.itemText, { color: a.destructive ? palette.dangerText : palette.textPrimary, fontFamily: fontSemibold }]}
                    >
                      {a.label}
                    </Text>
                  </A11yGroup></Pressable>
                ))}
              </ScrollView>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Batal"
                onPress={close}
                style={[styles.cancel, { borderColor: palette.borderStrong }]}
              ><A11yGroup>
                <Text {...HIDDEN_FROM_A11Y} style={[styles.itemText, { color: palette.textPrimary, fontFamily: fontSemibold }]}>Batal</Text>
              </A11yGroup></Pressable>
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
  // Kosongkan secara tegas: bila prop dihapus begitu saja, Android bisa menyimpan tindakan lama.
  if (!actions.length) return { accessibilityActions: [], onAccessibilityAction: undefined, onLongPress: undefined };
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

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: 8, borderTopRightRadius: 8, borderWidth: 1, maxHeight: '80%' },
  inner: { padding: 16, gap: 12 },
  title: { fontSize: 22, lineHeight: 28 },
  item: { minHeight: 56, justifyContent: 'center', paddingHorizontal: 8, borderBottomWidth: 1 },
  itemText: { fontSize: 19, lineHeight: 26 },
  cancel: { minHeight: 56, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderRadius: 4 },
});
