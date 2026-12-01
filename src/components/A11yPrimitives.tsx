import React from 'react';
import {
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  TextInput,
  TextInputProps,
  TextStyle,
  View,
  ViewStyle,
} from 'react-native';
import { useKmhStore } from '../context/KmhStoreContext';
import { getScaleMultiplier, getThemePalette, ThemePalette } from '../theme/themeTokens';

export function useAccessibleTheme(): {
  palette: ThemePalette;
  scale: number;
  fontRegular?: string;
  fontBold?: string;
} {
  const { a11y } = useKmhStore();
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

interface A11yInputProps extends TextInputProps {
  label: string;
  helperText?: string;
}

export const A11yField: React.FC<A11yInputProps> = ({
  label,
  helperText,
  style,
  ...inputProps
}) => {
  const { palette, scale, fontRegular } = useAccessibleTheme();

  return (
    <View style={styles.fieldWrap}>
      <A11yText variant="body" bold style={{ marginBottom: 6 }}>
        {label}
      </A11yText>
      {helperText ? (
        <A11yText variant="caption" color={palette.textSecondary} style={{ marginBottom: 6 }}>
          {helperText}
        </A11yText>
      ) : null}
      <TextInput
        accessibilityLabel={inputProps.accessibilityLabel || label}
        placeholderTextColor={palette.textMuted}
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
          style,
        ]}
      />
    </View>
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

const styles = StyleSheet.create({
  buttonBase: {
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fieldWrap: {
    marginBottom: 14,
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
