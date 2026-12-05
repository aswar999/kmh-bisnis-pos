// Tugas latar harus terdaftar di tingkat modul, sebelum komponen apa pun.
import '../services/backgroundTask';
import {
  AtkinsonHyperlegibleNext_400Regular,
  AtkinsonHyperlegibleNext_600SemiBold,
  AtkinsonHyperlegibleNext_700Bold,
} from '@expo-google-fonts/atkinson-hyperlegible-next';
import { useFonts } from 'expo-font';
import { router, Stack, usePathname } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { ArrowLeft } from 'lucide-react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';

import { A11yText, useAccessibleTheme } from '../components/A11yPrimitives';
import { AppErrorBoundary } from '../components/AppErrorBoundary';
import { NoticeHost } from '../components/NoticeHost';
import { KmhStoreProvider, useKmhStore } from '../context/KmhStoreContext';
import { announceShort, registerLiveBannerListener } from '../services/a11yFeedback';
import { installGlobalErrorHandler, setCurrentScreen } from '../services/errorLog';
import { FONT, TAB_BAR_HEIGHT } from '../theme/themeTokens';
import { ActionsProvider } from '../components/actions';
import { ReminderSync } from '../components/ReminderSync';

installGlobalErrorHandler();

const PREPARING_TEXT =
  'Menyiapkan data usaha untuk versi baru. Ini hanya sekali dan bisa memakan beberapa detik. Mohon tunggu.';

function RootStack() {
  const { ready, preparingData, needsSetup, a11y } = useKmhStore();
  const { palette } = useAccessibleTheme();
  const insets = useSafeAreaInsets();
  const pathname = usePathname();
  const [webLive, setWebLive] = useState('');

  // Layar yang sedang dibuka ikut tercatat di laporan masalah
  useEffect(() => setCurrentScreen(pathname), [pathname]);
  useEffect(() => {
    registerLiveBannerListener(setWebLive);
    return () => registerLiveBannerListener(null);
  }, []);
  // Pemindahan data sekali jalan bisa beberapa detik: beri tahu supaya tidak dikira macet
  useEffect(() => {
    if (preparingData) announceShort(PREPARING_TEXT);
  }, [preparingData]);

  if (!ready) {
    return (
      <View style={[styles.center, { backgroundColor: palette.bgPage }]}>
        <ActivityIndicator size="large" color={palette.primary} />
        <View accessibilityLiveRegion="polite" style={{ marginTop: 12, paddingHorizontal: 24 }}>
          <A11yText style={{ textAlign: 'center' }}>{preparingData ? PREPARING_TEXT : 'Memuat data usaha...'}</A11yText>
        </View>
      </View>
    );
  }

  const onTabs = !needsSetup && ['/', '/menu', '/stok', '/keuangan', '/pengaturan'].includes(pathname);
  return (
    <View style={{ flex: 1, backgroundColor: palette.bgPage }}>
      <StatusBar style={a11y.theme === 'kmh_light' ? 'dark' : 'light'} />
      {/* Region aria-live tersembunyi untuk pembaca layar di web */}
      <View accessibilityLiveRegion="polite" style={styles.srOnly}>
        <Text>{webLive}</Text>
      </View>
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: palette.bgSurface },
          headerTintColor: palette.textPrimary,
          headerTitleStyle: { fontFamily: FONT.bold, fontSize: 22 },
          contentStyle: { backgroundColor: palette.bgPage },
          // Tombol kembali bawaan Android dibacakan "Navigate up" dalam bahasa Inggris dan labelnya
          // tidak bisa diganti, jadi dipakai tombol sendiri berlabel "Kembali".
          headerLeft: ({ canGoBack, tintColor }) =>
            canGoBack ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Kembali"
                onPress={() => router.back()}
                hitSlop={4}
                style={styles.backButton}
              >
                <ArrowLeft size={24} color={tintColor ?? palette.textPrimary} strokeWidth={2} />
              </Pressable>
            ) : null,
        }}
      >
        <Stack.Protected guard={needsSetup}>
          <Stack.Screen name="mulai" options={{ headerShown: false }} />
        </Stack.Protected>
        <Stack.Protected guard={!needsSetup}>
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="pengaturan/[bagian]" options={{ title: 'Pengaturan' }} />
          <Stack.Screen name="glosarium" options={{ title: 'Glosarium' }} />
          <Stack.Screen name="biaya-lain" options={{ title: 'Hitung Biaya Lain' }} />
          <Stack.Screen name="bantu-hitung" options={{ title: 'Bantu Hitung' }} />
          <Stack.Screen name="hitung-harga" options={{ title: 'Hitung Harga Jual' }} />
          <Stack.Screen name="hitung-gaji" options={{ title: 'Hitung Gaji Karyawan' }} />
          <Stack.Screen name="bagi-hasil-acara" options={{ title: 'Bagi Hasil Acara' }} />
          <Stack.Screen name="saldo-awal" options={{ title: 'Saldo Awal' }} />
          <Stack.Screen name="pesanan" options={{ title: 'Pesanan' }} />
          <Stack.Screen name="promo" options={{ title: 'Diskon dan Promo' }} />
        </Stack.Protected>
      </Stack>
      <ReminderSync />
      <NoticeHost bottomOffset={(onTabs ? TAB_BAR_HEIGHT : 0) + insets.bottom} />
    </View>
  );
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    AtkinsonHyperlegibleNext_400Regular,
    AtkinsonHyperlegibleNext_600SemiBold,
    AtkinsonHyperlegibleNext_700Bold,
    'OpenDyslexic-Regular': require('../../assets/fonts/OpenDyslexic-Regular.otf'),
    'OpenDyslexic-Bold': require('../../assets/fonts/OpenDyslexic-Bold.otf'),
  });

  if (!fontsLoaded && !fontError) {
    return null;
  }
  return (
    <SafeAreaProvider>
      <AppErrorBoundary>
        <KmhStoreProvider>
          <ActionsProvider>
            <RootStack />
          </ActionsProvider>
        </KmhStoreProvider>
      </AppErrorBoundary>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  backButton: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', marginLeft: -8, marginRight: 8 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  srOnly: { position: 'absolute', width: 1, height: 1, opacity: 0, overflow: 'hidden' },
});
