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
import { getScaleMultiplier, getThemePalette, ThemePalette } from '../theme/themeTokens';

export function useAccessibleTheme(): {
  palette: ThemePalette;
  scale: number;
  fontRegular?: string;
  fontBold?: string;
} {
  // Di luar provider (layar error) pakai pengaturan bawaan.
  const a11y = useOptionalKmhStore()?.a11y ?? DEFAULT_A11Y_SETTINGS;
  const palette = getThemePalette(a11y.theme);
  const scale = getScaleMultiplier(a11y.fontScale);
  return {
    palette,
    scale,
    fontRegular: a11y.useDyslexicFont ? 'OpenDyslexic-Regular' : undefined,
    fontBold: a11y.useDyslexicFont ? 'OpenDyslexic-Bold' : undefined,
  };
}

interface A11yTextProps {
  children: React.ReactNode;
  variant?: 'title' | 'section' | 'subheading' | 'body' | 'caption';
  bold?: boolean;
  color?: string;
  style?: StyleProp<TextStyle>;
  isHeader?: boolean;
  accessibilityLabel?: string;
}

export const A11yText: React.FC<A11yTextProps> = ({
  children,
  variant = 'body',
  bold = false,
  color,
  style,
  isHeader = false,
  accessibilityLabel,
}) => {
  const { palette, scale, fontRegular, fontBold } = useAccessibleTheme();

  const baseSizes = {
    title: 22,
    section: 18,
    subheading: 16,
    body: 15,
    caption: 13,
  };

  const isBold = bold || variant === 'title' || variant === 'section' || variant === 'subheading';
  const fontSize = Math.round(baseSizes[variant] * scale);

  return (
    <Text
      accessibilityRole={isHeader ? 'header' : 'text'}
      accessibilityLabel={accessibilityLabel}
      style={[
        {
          fontSize,
          lineHeight: Math.round(fontSize * 1.42),
          color: color || palette.textPrimary,
          fontWeight: isBold ? '700' : '400',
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
}) => {
  const { palette, scale, fontBold } = useAccessibleTheme();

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
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel || label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{
        disabled,
        selected: typeof selected === 'boolean' ? selected : undefined,
      }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.buttonBase,
        {
          // Standar WCAG 2.2 2.5.8 & Android TalkBack: minimal tinggi & lebar 48dp!
          minHeight: Math.round(48 * scale),
          minWidth: Math.round(48 * scale),
          paddingHorizontal: compact ? 12 : 16,
          paddingVertical: compact ? 10 : 12,
          backgroundColor: bg,
          borderColor: borderCol,
          borderWidth: selected ? 2.5 : 1.5,
          opacity: disabled ? 0.5 : pressed ? 0.84 : 1,
        },
        style,
      ]}
    >
      <Text
        style={{
          color: fg,
          fontSize: Math.round((compact ? 14 : 15) * scale),
          fontWeight: '700',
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
  const hintText = placeholder ? `${label}, ${placeholder}` : label;

  return (
    <View style={styles.fieldWrap}>
      <Text
        importantForAccessibility="no"
        accessibilityElementsHidden={true}
        style={{
          marginBottom: 6,
          fontSize: Math.round(15 * scale),
          fontWeight: '700',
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
              minHeight: Math.round(48 * scale),
              fontSize: Math.round(16 * scale),
              color: palette.textPrimary,
              backgroundColor: palette.bgSurface,
              borderColor: palette.borderStrong,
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
            minHeight: Math.round(48 * scale),
            fontSize: Math.round(16 * scale),
            color: palette.textPrimary,
            backgroundColor: palette.bgSurface,
            borderColor: palette.borderStrong,
            fontFamily: fontRegular,
          },
          multiline ? { minHeight: Math.round(88 * scale) } : null,
          style,
        ]}
      />
      )}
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
}> = ({ children, style }) => (
  <KeyboardAvoidingView behavior="padding" style={[styles.sheetBackdrop, style]}>
    <A11yForm>{children}</A11yForm>
  </KeyboardAvoidingView>
);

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

const styles = StyleSheet.create({
  buttonBase: {
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fieldWrap: {
    marginBottom: 14,
  },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.65)',
    justifyContent: 'flex-end',
  },
  inputBase: {
    borderWidth: 2,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  card: {
    borderWidth: 1.5,
    borderRadius: 12,
    padding: 14,
    marginBottom: 12,
  },
});
