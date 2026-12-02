import React, { forwardRef, useImperativeHandle, useRef, useState } from 'react';
import { Platform, StyleProp, StyleSheet, TextStyle, View, ViewStyle } from 'react-native';
import { requireNativeView, requireOptionalNativeModule } from 'expo';

/**
 * Modul native hanya ada di APK/development build Android. Di Expo Go, web, dan iOS
 * kolom isian kembali ke TextInput React Native biasa.
 */
export const isNativeTextFieldAvailable: boolean =
  Platform.OS === 'android' && requireOptionalNativeModule('NativeTextField') != null;

type NativeEvent<T> = { nativeEvent: T };

interface NativeViewProps {
  value?: string;
  mostRecentEventCount?: number;
  hint?: string;
  inputKind?: 'text' | 'number' | 'decimal' | 'phone' | 'email';
  autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters';
  multiline?: boolean;
  imeAction?: 'next' | 'done' | 'search' | 'go' | 'send';
  editable?: boolean;
  fontSize?: number;
  textColor?: string;
  hintColor?: string;
  fontFamily?: string;
  style?: StyleProp<ViewStyle>;
  onChangeText?: (e: NativeEvent<{ text: string; eventCount: number }>) => void;
  onSubmit?: (e: NativeEvent<{ text: string }>) => void;
  onFocusChange?: (e: NativeEvent<{ focused: boolean; text: string }>) => void;
}

interface NativeViewInstance {
  focus: () => Promise<void>;
  blur: () => Promise<void>;
  getNativeRef: () => {
    measureInWindow: (cb: (x: number, y: number, w: number, h: number) => void) => void;
  } | null;
}

const NativeTextFieldView: React.ComponentType<
  NativeViewProps & React.RefAttributes<NativeViewInstance>
> | null = isNativeTextFieldAvailable ? requireNativeView('NativeTextField') : null;

export interface NativeTextFieldHandle {
  focus: () => void;
  blur: () => void;
  measureInWindow: (cb: (x: number, y: number, w: number, h: number) => void) => void;
}

export interface NativeTextFieldProps {
  value?: string;
  defaultValue?: string;
  placeholder?: string;
  keyboardType?: string;
  returnKeyType?: string;
  autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters';
  multiline?: boolean;
  editable?: boolean;
  placeholderTextColor?: string;
  style?: StyleProp<TextStyle>;
  onChangeText?: (text: string) => void;
  onSubmitEditing?: (e: { nativeEvent: { text: string } }) => void;
  onEndEditing?: (e: { nativeEvent: { text: string } }) => void;
  onFocus?: () => void;
  onBlur?: () => void;
}

function toInputKind(keyboardType?: string): NativeViewProps['inputKind'] {
  switch (keyboardType) {
    case 'numeric':
    case 'number-pad':
      return 'number';
    case 'decimal-pad':
      return 'decimal';
    case 'phone-pad':
      return 'phone';
    case 'email-address':
      return 'email';
    default:
      return 'text';
  }
}

function toImeAction(returnKeyType?: string): NativeViewProps['imeAction'] {
  switch (returnKeyType) {
    case 'next':
    case 'search':
    case 'go':
    case 'send':
      return returnKeyType;
    default:
      return 'done';
  }
}

/** Gaya teks dari style RN diteruskan ke EditText; sisanya (bingkai, ukuran) ke pembungkus. */
const TEXT_ONLY_KEYS = [
  'color',
  'fontSize',
  'fontFamily',
  'fontWeight',
  'lineHeight',
  'textAlign',
  'textAlignVertical',
  // Padding diatur di sisi Kotlin agar sama dengan EditText native.
  'padding',
  'paddingHorizontal',
  'paddingVertical',
  'paddingTop',
  'paddingBottom',
  'paddingLeft',
  'paddingRight',
] as const;

function splitStyle(style: StyleProp<TextStyle>) {
  const flat: TextStyle = StyleSheet.flatten(style) || {};
  const outer: Record<string, unknown> = { ...flat };
  TEXT_ONLY_KEYS.forEach((k) => delete outer[k]);
  return {
    outer: outer as ViewStyle,
    color: typeof flat.color === 'string' ? flat.color : undefined,
    fontSize: flat.fontSize,
    fontFamily: flat.fontFamily,
  };
}

/**
 * Kolom isian dengan EditText Kotlin asli. API-nya meniru sebagian TextInput agar
 * bisa dipakai bergantian dengan TextInput di A11yField.
 */
export const NativeTextField = forwardRef<NativeTextFieldHandle, NativeTextFieldProps>(
  function NativeTextField(props, ref) {
    const {
      value,
      defaultValue,
      placeholder,
      keyboardType,
      returnKeyType,
      autoCapitalize,
      multiline,
      editable,
      placeholderTextColor,
      style,
      onChangeText,
      onSubmitEditing,
      onEndEditing,
      onFocus,
      onBlur,
    } = props;

    const nativeRef = useRef<NativeViewInstance>(null);
    const lastEventCount = useRef(0);
    const isControlled = value !== undefined;
    const [uncontrolledText, setUncontrolledText] = useState(defaultValue ?? '');
    const currentText = isControlled ? value : uncontrolledText;

    useImperativeHandle(ref, () => ({
      focus: () => {
        nativeRef.current?.focus();
      },
      blur: () => {
        nativeRef.current?.blur();
      },
      measureInWindow: (cb) => {
        const host = nativeRef.current?.getNativeRef();
        if (host) host.measureInWindow(cb);
        else cb(0, 0, 0, 0);
      },
    }));

    if (!NativeTextFieldView) return <View />;

    const { outer, color, fontSize, fontFamily } = splitStyle(style);

    return (
      <NativeTextFieldView
        ref={nativeRef}
        style={outer}
        value={currentText}
        mostRecentEventCount={lastEventCount.current}
        hint={placeholder}
        inputKind={toInputKind(keyboardType)}
        autoCapitalize={autoCapitalize}
        multiline={multiline}
        imeAction={multiline ? 'done' : toImeAction(returnKeyType)}
        editable={editable}
        fontSize={fontSize}
        textColor={color}
        hintColor={placeholderTextColor}
        fontFamily={fontFamily}
        onChangeText={(e) => {
          lastEventCount.current = e.nativeEvent.eventCount;
          if (!isControlled) setUncontrolledText(e.nativeEvent.text);
          onChangeText?.(e.nativeEvent.text);
        }}
        onSubmit={(e) => onSubmitEditing?.({ nativeEvent: { text: e.nativeEvent.text } })}
        onFocusChange={(e) => {
          if (e.nativeEvent.focused) {
            onFocus?.();
          } else {
            onBlur?.();
            onEndEditing?.({ nativeEvent: { text: e.nativeEvent.text } });
          }
        }}
      />
    );
  }
);
