import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useFonts } from 'expo-font';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { KmhStoreProvider, useKmhStore } from './src/context/KmhStoreContext';
import { A11yForm, A11yText, useAccessibleTheme } from './src/components/A11yPrimitives';
import { LiveKasirScreen } from './src/screens/LiveKasirScreen';
import { MenuAndRecipeScreen } from './src/screens/MenuAndRecipeScreen';
import { BusinessSetupScreen } from './src/screens/BusinessSetupScreen';
import { SupplyChainScreen } from './src/screens/SupplyChainScreen';
import { FinanceAndSakScreen } from './src/screens/FinanceAndSakScreen';
import { PrinterAndCloudScreen } from './src/screens/PrinterAndCloudScreen';
import {
  announceShort,
  registerLiveBannerListener,
} from './src/services/a11yFeedback';
import { installGlobalErrorHandler, setCurrentScreen } from './src/services/errorLog';
import { AppErrorBoundary } from './src/components/AppErrorBoundary';
import {
  applyInAppUpdate,
  AppUpdateInfo,
  checkForAppUpdates,
} from './src/services/inAppUpdater';

type MainRoute = 'kasir' | 'menu' | 'supply' | 'keuangan' | 'pengaturan';

const NAV_ITEMS: { id: MainRoute; shortLabel: string; a11yLabel: string }[] = [
  { id: 'kasir', shortLabel: 'Kasir', a11yLabel: 'Tab Kasir Penjualan' },
  { id: 'menu', shortLabel: 'Menu & Resep', a11yLabel: 'Tab Menu dan Resep' },
  { id: 'supply', shortLabel: 'Stok Bahan', a11yLabel: 'Tab Stok Bahan dan Belanja' },
  { id: 'keuangan', shortLabel: 'Keuangan', a11yLabel: 'Tab Buku Kas, Arus Kas, dan Laba Rugi' },
  { id: 'pengaturan', shortLabel: 'Pengaturan', a11yLabel: 'Tab Pengaturan usaha, printer, aksesibilitas, dan Google Sheets' },
];

const MainShell: React.FC = () => {
  const { ready, a11y, sheetsConfig, state, needsSetup } = useKmhStore();
  const { palette, scale, fontBold } = useAccessibleTheme();
  const [activeRoute, setActiveRoute] = useState<MainRoute>('kasir');
  const [livePoliteMessage, setLivePoliteMessage] = useState<string>('');
  const [availableUpdate, setAvailableUpdate] = useState<AppUpdateInfo | null>(null);
  const [updatingPct, setUpdatingPct] = useState<number | null>(null);

  useEffect(() => {
    // Layar yang sedang dibuka ikut tercatat di laporan masalah
    setCurrentScreen(NAV_ITEMS.find((n) => n.id === activeRoute)?.shortLabel || activeRoute);
  }, [activeRoute]);

  useEffect(() => {
    registerLiveBannerListener((msg) => setLivePoliteMessage(msg));
    return () => registerLiveBannerListener(null);
  }, []);

  useEffect(() => {
    if (!ready) return;
    checkForAppUpdates().then((info) => {
      if (info.hasUpdate) {
        setAvailableUpdate(info);
        announceShort(`Pembaruan aplikasi versi ${info.latestVersion} tersedia`);
      }
    });
  }, [ready]);

  if (!ready) {
    return (
      <View style={[styles.loadingWrap, { backgroundColor: palette.bgPage }]}>
        <ActivityIndicator size="large" color={palette.primary} />
        <A11yText style={{ marginTop: 12 }}>Memuat data usaha...</A11yText>
      </View>
    );
  }

  if (needsSetup) {
    return (
      <SafeAreaView
        edges={['top', 'left', 'right', 'bottom']}
        style={[styles.safeRoot, { backgroundColor: palette.bgPage }]}
      >
        <StatusBar style={a11y.theme === 'kmh_light' ? 'dark' : 'light'} />
        <BusinessSetupScreen />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView
      edges={['top', 'left', 'right', 'bottom']}
      style={[styles.safeRoot, { backgroundColor: palette.bgPage }]}
    >
      <StatusBar style={a11y.theme === 'kmh_light' ? 'dark' : 'light'} />

      {/* Region Polite Live tersembunyi untuk pembaca layar Web/NVDA & cadangan Android */}
      <View
        accessible={false}
        accessibilityLiveRegion="polite"
        style={styles.srLiveHidden}
      >
        <Text>{livePoliteMessage}</Text>
      </View>

      {/* HEADER IDENTITAS KOMUNITAS MATA HATI + NAVIGASI TAB UTAMA (>= 48dp) */}
      <View
        style={[
          styles.topHeader,
          {
            backgroundColor: palette.bgSurface,
            borderBottomColor: palette.borderStrong,
          },
        ]}
      >
        <View style={styles.brandRow}>
          <A11yText variant="subheading" isHeader style={{ flex: 1, marginRight: 8 }}>
            {state.businessName}
          </A11yText>
          <A11yText variant="caption" color={palette.textSecondary}>
            {sheetsConfig.spreadsheetId
              ? `Google Sheets Aktif (${sheetsConfig.pendingSyncCount} antre)`
              : 'Mode Offline SQLite'}
          </A11yText>
        </View>

        {availableUpdate ? (
          <Pressable
            accessible={true}
            accessibilityRole="button"
            accessibilityLabel={
              updatingPct !== null
                ? `Mengunduh pembaruan ${updatingPct} persen`
                : `Pembaruan versi ${availableUpdate.latestVersion} tersedia. Ketuk dua kali untuk memperbarui langsung dari dalam aplikasi.`
            }
            disabled={updatingPct !== null}
            onPress={async () => {
              setUpdatingPct(0);
              const res = await applyInAppUpdate(availableUpdate, (pct) =>
                setUpdatingPct(pct)
              );
              setUpdatingPct(null);
              if (res.ok) {
                setAvailableUpdate(null);
              } else {
                announceShort(res.message);
              }
            }}
            style={{
              minHeight: Math.round(48 * scale),
              backgroundColor: palette.successBg,
              borderColor: palette.successBorder,
              borderWidth: 1.5,
              borderRadius: 8,
              paddingHorizontal: 12,
              paddingVertical: 8,
              marginBottom: 8,
              justifyContent: 'center',
            }}
          >
            <A11yText variant="caption" bold color={palette.successText}>
              {updatingPct !== null
                ? `Mengunduh Pembaruan di Dalam Aplikasi: ${updatingPct}%...`
                : `Pembaruan ${availableUpdate.latestVersion} Tersedia — Ketuk untuk Update Langsung`}
            </A11yText>
          </Pressable>
        ) : null}

        <View
          accessibilityRole="tablist"
          accessibilityLabel="Navigasi modul utama"
          style={styles.navBar}
        >
          {NAV_ITEMS.map((nav) => {
            const isSelected = activeRoute === nav.id;
            return (
              <Pressable
                key={nav.id}
                accessible={true}
                accessibilityRole="tab"
                accessibilityLabel={nav.a11yLabel}
                accessibilityState={{ selected: isSelected }}
                onPress={() => {
                  setActiveRoute(nav.id);
                  announceShort(nav.shortLabel);
                }}
                style={[
                  styles.navTabBtn,
                  {
                    minHeight: Math.round(48 * scale),
                    backgroundColor: isSelected ? palette.primary : palette.bgElevated,
                    borderColor: isSelected ? palette.borderStrong : palette.border,
                  },
                ]}
              >
                <Text
                  style={{
                    fontSize: Math.round(12.5 * scale),
                    fontWeight: '700',
                    fontFamily: fontBold,
                    color: isSelected ? palette.onPrimary : palette.textPrimary,
                    textAlign: 'center',
                  }}
                >
                  {nav.shortLabel}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {/* KONTEN MODUL AKTIF */}
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <A11yForm>
        {activeRoute === 'kasir' ? <LiveKasirScreen /> : null}
        {activeRoute === 'menu' ? <MenuAndRecipeScreen /> : null}
        {activeRoute === 'supply' ? <SupplyChainScreen /> : null}
        {activeRoute === 'keuangan' ? <FinanceAndSakScreen /> : null}
        {activeRoute === 'pengaturan' ? <PrinterAndCloudScreen /> : null}
        </A11yForm>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

installGlobalErrorHandler();

export default function App() {
  const [fontsLoaded] = useFonts({
    'OpenDyslexic-Regular': require('./assets/fonts/OpenDyslexic-Regular.otf'),
    'OpenDyslexic-Bold': require('./assets/fonts/OpenDyslexic-Bold.otf'),
  });

  if (!fontsLoaded) {
    return (
      <View style={styles.loadingWrap}>
        <ActivityIndicator size="large" color="#991B1B" />
      </View>
    );
  }

  return (
    <SafeAreaProvider>
      <AppErrorBoundary>
        <KmhStoreProvider>
          <MainShell />
        </KmhStoreProvider>
      </AppErrorBoundary>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  safeRoot: {
    flex: 1,
  },
  loadingWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  srLiveHidden: {
    position: 'absolute',
    width: 1,
    height: 1,
    opacity: 0,
    overflow: 'hidden',
  },
  topHeader: {
    paddingHorizontal: 10,
    paddingTop: 8,
    paddingBottom: 8,
    borderBottomWidth: 2,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
    paddingHorizontal: 4,
  },
  navBar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  navTabBtn: {
    flexGrow: 1,
    paddingHorizontal: 8,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
