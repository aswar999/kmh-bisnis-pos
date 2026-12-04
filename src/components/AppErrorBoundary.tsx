import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { recordError } from '../services/errorLog';
import { SupportTicketsSheet } from './SupportTicketsSheet';
import { FONT, getThemePalette } from '../theme/themeTokens';

/** Tema terang bawaan, tanpa membaca pengaturan dari store yang mungkin sedang error. */
const P = getThemePalette('kmh_light');

interface State {
  hasError: boolean;
  message: string;
  reportOpen: boolean;
}

/**
 * Bila sebuah layar error saat ditampilkan, aplikasi tidak tertutup:
 * error dicatat, lalu pengguna bisa mencoba lagi atau langsung melaporkannya.
 * Sengaja tidak memakai tema dari KmhStore karena store-nya bisa jadi sumber error.
 */
export class AppErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false, message: '', reportOpen: false };

  static getDerivedStateFromError(error: unknown): Partial<State> {
    return { hasError: true, message: error instanceof Error ? error.message : String(error) };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo): void {
    const err = error instanceof Error ? error : new Error(String(error));
    if (info.componentStack) err.stack = `${err.stack || ''}\nKomponen:${info.componentStack}`.slice(0, 4000);
    void recordError(err, true);
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <View style={styles.root}>
        <ScrollView contentContainerStyle={{ padding: 20, paddingTop: 48 }}>
          <Text accessibilityRole="header" style={styles.title}>
            Maaf, aplikasi mengalami masalah
          </Text>
          <Text style={styles.body}>
            Data usaha Anda tetap aman tersimpan di HP. Coba buka lagi, atau kirim laporan supaya
            masalahnya bisa diperbaiki.
          </Text>
          <Pressable
            accessibilityRole="button"
            style={[styles.button, styles.primary]}
            onPress={() => this.setState({ reportOpen: true })}
          >
            <Text style={styles.primaryText}>Laporkan Masalah</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            style={styles.button}
            onPress={() => this.setState({ hasError: false, message: '' })}
          >
            <Text style={styles.buttonText}>Coba Lagi</Text>
          </Pressable>
        </ScrollView>
        <SupportTicketsSheet
          startNew
          visible={this.state.reportOpen}
          initialCategory="aplikasi_macet"
          onClose={() => this.setState({ reportOpen: false })}
        />
      </View>
    );
  }
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: P.bgPage },
  title: { fontSize: 26, fontFamily: FONT.bold, color: P.textPrimary, marginBottom: 12 },
  body: { fontSize: 19, fontFamily: FONT.regular, color: P.textPrimary, marginBottom: 24, lineHeight: 28 },
  button: {
    minHeight: 52,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: P.primary,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 12,
    paddingHorizontal: 16,
  },
  primary: { backgroundColor: P.primary },
  primaryText: { color: P.onPrimary, fontSize: 19, fontFamily: FONT.bold },
  buttonText: { color: P.primary, fontSize: 19, fontFamily: FONT.bold },
});
