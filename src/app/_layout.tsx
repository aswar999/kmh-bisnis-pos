import {
  AtkinsonHyperlegibleNext_400Regular,
  AtkinsonHyperlegibleNext_600SemiBold,
  AtkinsonHyperlegibleNext_700Bold,
} from '@expo-google-fonts/atkinson-hyperlegible-next';
import { useFonts } from 'expo-font';
import { Stack, usePathname } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';

import { A11yText, useAccessibleTheme } from '../components/A11yPrimitives';
import { ActionsProvider } from '../components/actions';
import { AppErrorBoundary } from '../components/AppErrorBoundary';
import { NoticeHost } from '../components/NoticeHost';
import { KmhStoreProvider, useKmhStore } from '../context/KmhStoreContext';
import { registerLiveBannerListener } from '../services/a11yFeedback';
import { installGlobalErrorHandler, setCurrentScreen } from '../services/errorLog';
import { FONT, TAB_BAR_HEIGHT } from '../theme/themeTokens';

installGlobalErrorHandler();

function RootStack() {
  const { ready, needsSetup, a11y } = useKmhStore();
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

  if (!ready) {
    return (
      <View style={[styles.center, { backgroundColor: palette.bgPage }]}>
        <ActivityIndicator size="large" color={palette.primary} />
        <A11yText style={{ marginTop: 12 }}>Memuat data usaha...</A11yText>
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
        </Stack.Protected>
      </Stack>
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
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  srOnly: { position: 'absolute', width: 1, height: 1, opacity: 0, overflow: 'hidden' },
});
