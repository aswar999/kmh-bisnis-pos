import React, {
  createContext,
  forwardRef,
  useCallback,
  useContext,
  useEffect,
  useId,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  TextInput,
  TextInputInstance,
  TextInputProps,
  TextStyle,
  View,
  ViewStyle,
} from 'react-native';
import { useOptionalKmhStore } from '../context/KmhStoreContext';
import { DEFAULT_A11Y_SETTINGS } from '../data/seedData';
import {
  isNativeTextFieldAvailable,
  NativeTextField,
  NativeTextFieldHandle,
} from '../../modules/native-text-field';
import { FONT, getScaleMultiplier, getThemePalette, ThemePalette } from '../theme/themeTokens';
import { CircleAlert, CircleCheck, Info, TriangleAlert, X } from 'lucide-react-native';
import { NoticeMessage, redeliverNotice, registerNoticeListener } from '../services/a11yFeedback';

export function useAccessibleTheme(): {
  palette: ThemePalette;
  scale: number;
  fontRegular: string;
  fontSemibold: string;
  fontBold: string;
} {
  // Di luar provider (layar error) pakai pengaturan bawaan.
  const a11y = useOptionalKmhStore()?.a11y ?? DEFAULT_A11Y_SETTINGS;
  const palette = getThemePalette(a11y.theme);
  const scale = getScaleMultiplier(a11y.fontScale);
  return {
    palette,
    scale,
    // Atkinson Hyperlegible bawaan; OpenDyslexic bila pengguna memilihnya.
    fontRegular: a11y.useDyslexicFont ? 'OpenDyslexic-Regular' : FONT.regular,
    fontSemibold: a11y.useDyslexicFont ? 'OpenDyslexic-Bold' : FONT.semibold,
    fontBold: a11y.useDyslexicFont ? 'OpenDyslexic-Bold' : FONT.bold,
  };
}

/**
 * Teks di dalam kartu atau tombol yang sudah punya label lengkap. Pembaca layar seperti Jieshuo
 * (TalkMan) membaca label kartu lalu membaca lagi teks di dalamnya; TalkBack menggabungkannya.
 * Teks di dalam A11yGroup disembunyikan dari alat bantu supaya tidak terdengar dua kali.
 */
const GroupCtx = React.createContext(false);
export const A11yGroup: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <GroupCtx.Provider value={true}>{children}</GroupCtx.Provider>
);
/** Props untuk menyembunyikan isi dari semua alat bantu (labelnya sudah ada di induk). */
export const HIDDEN_FROM_A11Y = {
  importantForAccessibility: 'no-hide-descendants' as const,
  accessibilityElementsHidden: true,
  'aria-hidden': true,
};

interface A11yTextProps {
  children: React.ReactNode;
  variant?: 'title' | 'section' | 'subheading' | 'body' | 'caption';
  bold?: boolean;
  color?: string;
  style?: StyleProp<TextStyle>;
  isHeader?: boolean;
  accessibilityLabel?: string;
  /** Sembunyikan dari alat bantu (isinya sudah dibacakan di tempat lain). */
  a11yHidden?: boolean;
}

export const A11yText: React.FC<A11yTextProps> = ({
  children,
  variant = 'body',
  bold = false,
  color,
  style,
  isHeader = false,
  accessibilityLabel,
  a11yHidden = false,
}) => {
  const { palette, scale, fontRegular, fontBold } = useAccessibleTheme();
  const inGroup = React.useContext(GroupCtx);

  // Skala huruf mengikuti infiApp: tidak ada yang lebih kecil dari 15.
  const baseSizes = {
    title: 26,
    section: 22,
    subheading: 19,
    body: 19,
    caption: 15,
  };

  const isBold = bold || variant === 'title' || variant === 'section' || variant === 'subheading';
  const fontSize = Math.round(baseSizes[variant] * scale);

  return (
    <Text
      accessibilityRole={isHeader ? 'header' : 'text'}
      accessibilityLabel={accessibilityLabel}
      {...(inGroup || a11yHidden ? HIDDEN_FROM_A11Y : {})}
      style={[
        {
          fontSize,
          lineHeight: Math.round(fontSize * 1.4),
          color: color || palette.textPrimary,
          // Di Android tiap ketebalan adalah keluarga huruf sendiri, jadi tanpa fontWeight.
          fontFamily: isBold ? fontBold : fontRegular,
        },
        style,
      ]}
    >
      {children}
    </Text>
  );
};

interface A11yButtonProps {
  label: string;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'outline' | 'danger' | 'success';
  selected?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  compact?: boolean;
  /**
   * Peran untuk tombol yang punya keadaan "selected":
   * radio = satu pilihan dari beberapa (bergambar lingkaran), tab = pindah bagian,
   * switch = nyala atau mati. Tanpa role, tombol biasa.
   */
  role?: 'radio' | 'tab' | 'switch' | 'checkbox';
}

export const A11yButton: React.FC<A11yButtonProps> = ({
  label,
  accessibilityLabel,
  accessibilityHint,
  onPress,
  variant = 'primary',
  selected,
  disabled = false,
  style,
  compact = false,
  role,
}) => {
  const { palette, scale, fontBold } = useAccessibleTheme();
  const isOn = Boolean(selected);

  let bg = palette.primary;
  let fg = palette.onPrimary;
  let borderCol = palette.borderStrong;

  if (variant === 'secondary') {
    bg = selected ? palette.primary : palette.bgElevated;
    fg = selected ? palette.onPrimary : palette.textPrimary;
    borderCol = selected ? palette.borderStrong : palette.border;
  } else if (variant === 'outline') {
    bg = selected ? palette.bgAccentSoft : palette.bgSurface;
    fg = palette.textPrimary;
    borderCol = selected ? palette.primary : palette.border;
  } else if (variant === 'danger') {
    bg = palette.dangerBg;
    fg = palette.dangerText;
    borderCol = palette.dangerBorder;
  } else if (variant === 'success') {
    bg = palette.successBg;
    fg = palette.successText;
    borderCol = palette.successBorder;
  }

  return (
    <Pressable
      accessible={true}
      accessibilityRole={role ?? 'button'}
      accessibilityLabel={accessibilityLabel || label}
      accessibilityHint={accessibilityHint}
      accessibilityState={
        role === 'radio' || role === 'switch' || role === 'checkbox'
          ? { disabled, checked: isOn }
          : { disabled, selected: typeof selected === 'boolean' ? selected : undefined }
      }
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.buttonBase,
        {
          // Standar WCAG 2.2 2.5.8 & Android TalkBack: minimal tinggi & lebar 48dp!
          minHeight: Math.round(52 * scale),
          minWidth: Math.round(48 * scale),
          paddingHorizontal: compact ? 12 : 16,
          paddingVertical: compact ? 10 : 12,
          backgroundColor: bg,
          borderColor: borderCol,
          borderWidth: selected ? 3 : 2,
          opacity: disabled ? 0.5 : pressed ? 0.84 : 1,
        },
        role === 'radio' ? { flexDirection: 'row' } : null,
        style,
      ]}
    >
      {role === 'radio' ? (
        // Lingkaran radio: bentuk, bukan hanya warna, yang menandai pilihan
        <View
          importantForAccessibility="no-hide-descendants" aria-hidden
          accessibilityElementsHidden
          style={[choiceDot.dot, { borderColor: fg }]}
        >
          {isOn ? <View style={[choiceDot.inner, { backgroundColor: fg }]} /> : null}
        </View>
      ) : null}
      <Text
        {...HIDDEN_FROM_A11Y}
        style={{
          color: fg,
          fontSize: Math.round((compact ? 16 : 17) * scale),
          fontFamily: fontBold,
          textAlign: 'center',
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
};

/* ==================== RANTAI FOKUS FORM (TOMBOL "BERIKUTNYA" KEYBOARD) ==================== */

/** Apa pun yang bisa difokuskan & diukur: TextInput RN maupun EditText Kotlin. */
export interface FocusableField {
  focus: () => void;
  measureInWindow: (cb: (x: number, y: number, w: number, h: number) => void) => void;
}

interface FormChainEntry {
  id: string;
  ref: React.RefObject<FocusableField | null>;
  setIsLast: (isLast: boolean) => void;
}

interface FormChainApi {
  register: (entry: FormChainEntry) => () => void;
  focusNext: (id: string) => void;
  refresh: () => void;
}

const FormChainContext = createContext<FormChainApi | null>(null);

/**
 * Membungkus sekumpulan A11yField agar berperilaku seperti form Android native:
 * tombol keyboard menampilkan "Berikutnya" (→) lalu pindah ke kolom berikutnya sesuai
 * urutan tampil di layar, dan kolom terakhir menampilkan "Selesai" (✓) yang menutup keyboard.
 * React Native sengaja memblokir lompatan fokus otomatis Android, jadi urutannya
 * dihitung dari posisi kolom di layar (atas→bawah, kiri→kanan).
 */
export const A11yForm: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const entries = useRef(new Map<string, FormChainEntry>());
  const order = useRef<string[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const measureOrder = useCallback(async () => {
    const list = Array.from(entries.current.values());
    const measured = await Promise.all(
      list.map(
        (entry) =>
          new Promise<{ id: string; x: number; y: number } | null>((resolve) => {
            const node = entry.ref.current;
            if (!node || typeof node.measureInWindow !== 'function') {
              resolve(null);
              return;
            }
            node.measureInWindow((x, y) => resolve({ id: entry.id, x, y }));
          })
      )
    );
    const sorted = measured
      .filter((m): m is { id: string; x: number; y: number } => m !== null)
      .sort((a, b) => (Math.abs(a.y - b.y) < 6 ? a.x - b.x : a.y - b.y))
      .map((m) => m.id);
    order.current = sorted;
    sorted.forEach((id, idx) => entries.current.get(id)?.setIsLast(idx === sorted.length - 1));
  }, []);

  const api = useMemo<FormChainApi>(() => {
    const schedule = () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        measureOrder();
      }, 60);
    };
    return {
      register: (entry) => {
        entries.current.set(entry.id, entry);
        schedule();
        return () => {
          entries.current.delete(entry.id);
          schedule();
        };
      },
      refresh: schedule,
      focusNext: async (id) => {
        await measureOrder();
        const idx = order.current.indexOf(id);
        const nextId = idx >= 0 ? order.current[idx + 1] : undefined;
        const nextRef = nextId !== undefined ? entries.current.get(nextId)?.ref.current : null;
        if (nextRef) {
          nextRef.focus();
        } else {
          Keyboard.dismiss();
        }
      },
    };
  }, [measureOrder]);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    []
  );

  return <FormChainContext.Provider value={api}>{children}</FormChainContext.Provider>;
};

interface A11yInputProps extends TextInputProps {
  label: string;
  helperText?: string;
  /** Pesan galat, ditulis tepat di bawah kolom dan ikut dibacakan bersama labelnya. */
  error?: string | null;
}

/**
 * Kolom isian bergaya Android native (seperti WhatsApp):
 * - Label dipasang sebagai "hint" EditText, sehingga TalkBack membaca satu kali saja:
 *   "Nama produk, kotak edit" (kosong) atau "Es Kopi, kotak edit, Nama produk" (terisi).
 *   Label visual di atas kolom disembunyikan dari TalkBack agar tidak dibaca dua kali.
 * - Di dalam A11yForm / A11ySheet, tombol Enter keyboard menjadi "Berikutnya" lalu "Selesai".
 */
export const A11yField = forwardRef<FocusableField, A11yInputProps>(function A11yField(
  {
    label,
    helperText,
    error,
    style,
    placeholder,
    multiline,
    returnKeyType,
    onSubmitEditing,
    onFocus,
    submitBehavior,
    ...inputProps
  },
  forwardedRef
) {
  const { palette, scale, fontRegular, fontBold } = useAccessibleTheme();
  const innerRef = useRef<FocusableField>(null);
  useImperativeHandle(forwardedRef, () => innerRef.current as FocusableField);

  const chain = useContext(FormChainContext);
  const fieldId = useId();
  const [isLast, setIsLast] = useState(false);

  useEffect(() => {
    if (!chain) return undefined;
    return chain.register({ id: fieldId, ref: innerRef, setIsLast });
  }, [chain, fieldId]);

  const inChain = Boolean(chain) && !multiline;
  const autoReturnKey = inChain && !isLast ? 'next' : 'done';
  const baseHint = placeholder ? `${label}, ${placeholder}` : label;
  const hintText = error ? `${baseHint}. Galat: ${error}` : baseHint;

  return (
    <View style={styles.fieldWrap}>
      <Text
        importantForAccessibility="no"
        accessibilityElementsHidden={true}
        style={{
          marginBottom: 6,
          fontSize: Math.round(17 * scale),
          fontFamily: fontBold,
          color: palette.textPrimary,
        }}
      >
        {label}
      </Text>
      {helperText ? (
        <A11yText variant="caption" color={palette.textSecondary} style={{ marginBottom: 6 }}>
          {helperText}
        </A11yText>
      ) : null}
      {isNativeTextFieldAvailable ? (
        <NativeTextField
          ref={innerRef as React.Ref<NativeTextFieldHandle>}
          placeholder={hintText}
          placeholderTextColor={palette.textMuted}
          multiline={multiline}
          returnKeyType={multiline ? undefined : returnKeyType ?? autoReturnKey}
          value={inputProps.value}
          defaultValue={inputProps.defaultValue}
          keyboardType={inputProps.keyboardType}
          autoCapitalize={inputProps.autoCapitalize}
          editable={inputProps.editable}
          onChangeText={inputProps.onChangeText}
          onEndEditing={(e) =>
            inputProps.onEndEditing?.(e as Parameters<NonNullable<TextInputProps['onEndEditing']>>[0])
          }
          onBlur={() => inputProps.onBlur?.(undefined as never)}
          onSubmitEditing={(e) => {
            onSubmitEditing?.(e as Parameters<NonNullable<TextInputProps['onSubmitEditing']>>[0]);
            if (inChain && !isLast && !returnKeyType) {
              chain?.focusNext(fieldId);
            }
          }}
          onFocus={() => {
            chain?.refresh();
            onFocus?.(undefined as never);
          }}
          style={[
            styles.inputBase,
            {
              minHeight: Math.round(52 * scale),
              fontSize: Math.round(19 * scale),
              color: palette.textPrimary,
              backgroundColor: palette.bgSurface,
              borderColor: error ? palette.dangerBorder : palette.borderStrong,
              borderWidth: error ? 3 : 2,
              fontFamily: fontRegular,
            },
            multiline ? { minHeight: Math.round(88 * scale) } : null,
            style,
          ]}
        />
      ) : (
      <TextInput
        ref={innerRef as React.Ref<TextInputInstance>}
        placeholder={hintText}
        placeholderTextColor={palette.textMuted}
        multiline={multiline}
        disableFullscreenUI={true}
        textAlignVertical={multiline ? 'top' : 'center'}
        returnKeyType={multiline ? returnKeyType : returnKeyType ?? autoReturnKey}
        submitBehavior={
          multiline
            ? submitBehavior
            : submitBehavior ?? (inChain && !isLast ? 'submit' : 'blurAndSubmit')
        }
        onSubmitEditing={(e) => {
          onSubmitEditing?.(e);
          if (inChain && !isLast && !returnKeyType) {
            chain?.focusNext(fieldId);
          }
        }}
        onFocus={(e) => {
          chain?.refresh();
          onFocus?.(e);
        }}
        {...inputProps}
        style={[
          styles.inputBase,
          {
            minHeight: Math.round(52 * scale),
            fontSize: Math.round(19 * scale),
            color: palette.textPrimary,
            backgroundColor: palette.bgSurface,
            borderColor: error ? palette.dangerBorder : palette.borderStrong,
            borderWidth: error ? 3 : 2,
            fontFamily: fontRegular,
          },
          multiline ? { minHeight: Math.round(88 * scale) } : null,
          style,
        ]}
      />
      )}
      {error ? (
        <Text
          importantForAccessibility="no"
          accessibilityElementsHidden
          style={{ marginTop: 6, fontFamily: fontBold, fontSize: Math.round(15 * scale), color: palette.dangerText }}
        >
          Galat: {error}
        </Text>
      ) : null}
    </View>
  );
});

/**
 * Latar lembar modal bawah yang ikut naik saat keyboard muncul (Android edge-to-edge
 * tidak lagi mengecilkan jendela otomatis), sekaligus menjadi A11yForm untuk rantai fokus.
 */
export const A11ySheetBackdrop: React.FC<{
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}> = ({ children, style }) => {
  const { palette } = useAccessibleTheme();
  return (
    <KeyboardAvoidingView behavior="padding" style={[styles.sheetBackdrop, { backgroundColor: palette.scrim }, style]}>
      <A11yForm>{children}</A11yForm>
      {/* Lembar (Modal) tampil di atas kotak pesan utama, jadi tiap lembar punya kotak pesannya sendiri. */}
      <NoticeHost />
    </KeyboardAvoidingView>
  );
};

export const A11yCard: React.FC<{
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}> = ({ children, style }) => {
  const { palette } = useAccessibleTheme();
  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: palette.bgSurface,
          borderColor: palette.border,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
};

const choiceDot = StyleSheet.create({
  dot: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, marginRight: 8, alignItems: 'center', justifyContent: 'center' },
  inner: { width: 10, height: 10, borderRadius: 5 },
});

const styles = StyleSheet.create({
  buttonBase: {
    borderRadius: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fieldWrap: {
    marginBottom: 14,
  },
  sheetBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  inputBase: {
    borderWidth: 2,
    borderRadius: 4,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  card: {
    borderWidth: 1,
    borderRadius: 4,
    padding: 16,
    marginBottom: 12,
  },
});

/**
 * Sakelar satu baris (seperti SwitchRow di infiApp): seluruh baris bisa diketuk, TalkBack
 * membaca "Label, sakelar, aktif". Label menyebut hal yang diatur, bukan tindakan.
 */
export const A11ySwitchRow: React.FC<{
  label: string;
  description?: string;
  value: boolean;
  onValueChange: (next: boolean) => void;
}> = ({ label, description, value, onValueChange }) => {
  const { palette, scale, fontRegular, fontSemibold } = useAccessibleTheme();
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityHint={description}
      accessibilityState={{ checked: value }}
      onPress={() => onValueChange(!value)}
      style={[rowStyles.row, { borderColor: palette.border, minHeight: Math.round(56 * scale) }]}
    >
      <View {...HIDDEN_FROM_A11Y} style={{ flex: 1, marginRight: 12 }}>
        <Text style={{ fontFamily: fontSemibold, fontSize: Math.round(19 * scale), color: palette.textPrimary }}>
          {label}
        </Text>
        {description ? (
          <Text
            style={{ fontFamily: fontRegular, fontSize: Math.round(15 * scale), lineHeight: Math.round(21 * scale), color: palette.textSecondary, marginTop: 2 }}
          >
            {description}
          </Text>
        ) : null}
      </View>
      <View
        importantForAccessibility="no-hide-descendants" aria-hidden
        accessibilityElementsHidden
        style={[
          rowStyles.track,
          { backgroundColor: value ? palette.primary : palette.bgElevated, borderColor: value ? palette.primary : palette.borderStrong },
        ]}
      >
        <View style={[rowStyles.knob, { backgroundColor: value ? palette.onPrimary : palette.borderStrong, alignSelf: value ? 'flex-end' : 'flex-start' }]} />
      </View>
      {/* Status juga dengan kata, bukan hanya posisi dan warna */}
      <Text
        importantForAccessibility="no"
        accessibilityElementsHidden
        style={{ fontFamily: fontSemibold, fontSize: Math.round(15 * scale), color: palette.textPrimary, marginLeft: 8, minWidth: 52 }}
      >
        {value ? 'Aktif' : 'Mati'}
      </Text>
    </Pressable>
  );
};

/** Baris daftar yang membuka halaman lain: ikon, judul, keterangan, dan panah. Satu fokus. */
export const A11yListRow: React.FC<{
  title: string;
  description?: string;
  icon?: React.ReactNode;
  onPress: () => void;
  hint?: string;
}> = ({ title, description, icon, onPress, hint }) => {
  const { palette, scale, fontRegular, fontSemibold } = useAccessibleTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={description ? `${title}. ${description}` : title}
      accessibilityHint={hint}
      onPress={onPress}
      style={({ pressed }) => [
        rowStyles.row,
        { borderColor: palette.border, minHeight: Math.round(64 * scale), backgroundColor: pressed ? palette.bgElevated : 'transparent' },
      ]}
    >
      {icon ? (
        <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={{ marginRight: 14 }} aria-hidden>
          {icon}
        </View>
      ) : null}
      <View {...HIDDEN_FROM_A11Y} style={{ flex: 1 }}>
        <Text style={{ fontFamily: fontSemibold, fontSize: Math.round(19 * scale), color: palette.textPrimary }}>{title}</Text>
        {description ? (
          <Text
            style={{ fontFamily: fontRegular, fontSize: Math.round(15 * scale), lineHeight: Math.round(21 * scale), color: palette.textSecondary, marginTop: 2 }}
          >
            {description}
          </Text>
        ) : null}
      </View>
      <Text importantForAccessibility="no" accessibilityElementsHidden style={{ fontSize: Math.round(22 * scale), color: palette.textSecondary, marginLeft: 8 }}>
        {'\u203A'}
      </Text>
    </Pressable>
  );
};

const rowStyles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 4,
    borderBottomWidth: 1,
  },
  track: {
    width: 52,
    height: 30,
    borderRadius: 15,
    borderWidth: 2,
    padding: 3,
    justifyContent: 'center',
  },
  knob: { width: 20, height: 20, borderRadius: 10 },
});

/**
 * Grup pilihan (radio), seperti Choice di infiApp. TalkBack membaca
 * "Terang, tombol pilihan, terpilih, 1 dari 3". Dipakai sebagai ganti deretan tombol "terpilih".
 */
export function A11yChoice<T extends string>({
  label,
  options,
  value,
  onChange,
  horizontal = false,
  style,
}: {
  label: string;
  options: { value: T; label: string; description?: string }[];
  value: T | null | undefined;
  onChange: (value: T) => void;
  /** Pilihan pendek boleh berjajar; bawaannya tersusun ke bawah. */
  horizontal?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const { palette, scale, fontRegular, fontSemibold, fontBold } = useAccessibleTheme();
  return (
    <View style={[{ marginBottom: 14 }, style]}>
      <Text
        importantForAccessibility="no"
        accessibilityElementsHidden
        style={{ fontFamily: fontBold, fontSize: Math.round(17 * scale), color: palette.textPrimary, marginBottom: 6 }}
      >
        {label}
      </Text>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={label}
        style={horizontal ? { flexDirection: 'row', flexWrap: 'wrap', gap: 8 } : { gap: 8 }}
      >
        {options.map((o) => {
          const checked = o.value === value;
          return (
            <Pressable
              key={o.value}
              accessibilityRole="radio"
              accessibilityLabel={o.label}
              accessibilityHint={o.description}
              accessibilityState={{ checked }}
              onPress={() => onChange(o.value)}
              style={[
                choiceStyles.item,
                {
                  minHeight: Math.round(52 * scale),
                  borderColor: checked ? palette.primary : palette.borderStrong,
                  borderWidth: checked ? 3 : 2,
                  backgroundColor: checked ? palette.bgAccentSoft : palette.bgSurface,
                },
              ]}
            >
              {/* Lingkaran radio: bentuk, bukan hanya warna, yang menandai pilihan */}
              <View
                importantForAccessibility="no-hide-descendants" aria-hidden
                accessibilityElementsHidden
                style={[choiceStyles.dot, { borderColor: checked ? palette.primary : palette.borderStrong }]}
              >
                {checked ? <View style={[choiceStyles.dotInner, { backgroundColor: palette.primary }]} /> : null}
              </View>
              <View {...HIDDEN_FROM_A11Y} style={{ flexShrink: 1 }}>
                <Text style={{ fontFamily: fontSemibold, fontSize: Math.round(17 * scale), color: palette.textPrimary }}>
                  {o.label}
                </Text>
                {o.description ? (
                  <Text style={{ fontFamily: fontRegular, fontSize: Math.round(15 * scale), color: palette.textSecondary }}>
                    {o.description}
                  </Text>
                ) : null}
              </View>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const choiceStyles = StyleSheet.create({
  item: { flexDirection: 'row', alignItems: 'center', borderRadius: 4, paddingHorizontal: 12, paddingVertical: 8 },
  dot: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, marginRight: 10, alignItems: 'center', justifyContent: 'center' },
  dotInner: { width: 12, height: 12, borderRadius: 6 },
});

/** Lama pesan tampil sebelum hilang sendiri. Pesan gagal tidak hilang sendiri. */
const NOTICE_AUTO_HIDE_MS = 5000;

/**
 * Kotak pesan hasil tindakan di bagian bawah layar, untuk pengguna awas. Satu di akar aplikasi, dan
 * satu di setiap lembar yang terbuka; pesan tampil di kotak paling atas.
 * Pembaca layar sudah mendengar pesannya lewat notify(), jadi kotak ini bukan live region
 * di Android (supaya tidak dibaca dua kali), tapi tetap bisa difokus untuk dibaca ulang.
 */
export const NoticeHost: React.FC<{ bottomOffset?: number }> = ({ bottomOffset = 0 }) => {
  const { palette, scale, fontRegular } = useAccessibleTheme();
  const [notice, setNotice] = useState<NoticeMessage | null>(null);
  const current = useRef<NoticeMessage | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const show = (n: NoticeMessage | null) => {
      current.current = n;
      setNotice(n);
    };
    const unregister = registerNoticeListener((n) => {
      show(n);
      if (timer.current) clearTimeout(timer.current);
      if (n.tone !== 'error' && !n.sticky) {
        timer.current = setTimeout(() => {
          if (current.current?.id === n.id) show(null);
        }, NOTICE_AUTO_HIDE_MS);
      }
    });
    return () => {
      unregister();
      if (timer.current) clearTimeout(timer.current);
      // Pesan yang masih tampil pindah ke layar di bawahnya, supaya tidak hilang bersama lembar.
      // Ini juga menangkap pesan berhasil yang dikirim tepat saat lembar ditutup.
      const n = current.current;
      if (n) redeliverNotice(n);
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
    <View pointerEvents="box-none" style={[noticeStyles.wrap, { bottom: bottomOffset + 8 }]}>
      <View
        accessibilityLiveRegion={Platform.OS === 'web' ? 'polite' : 'none'}
        style={[noticeStyles.box, { backgroundColor: tone.bg, borderColor: tone.border }]}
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
          onPress={() => {
            current.current = null;
            setNotice(null);
          }}
          hitSlop={8}
          style={noticeStyles.close}
        ><A11yGroup>
          <X size={Math.round(22 * scale)} color={tone.fg} />
        </A11yGroup></Pressable>
      </View>
    </View>
  );
};

const noticeStyles = StyleSheet.create({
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
