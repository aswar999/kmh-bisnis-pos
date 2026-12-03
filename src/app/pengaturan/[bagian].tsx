import * as Application from 'expo-application';
import { Stack, useLocalSearchParams } from 'expo-router';
import { ScrollView } from 'react-native';

import { A11yCard, A11yText, useAccessibleTheme } from '../../components/A11yPrimitives';
import { TabScreen } from '../../components/TabScreen';
import { settingsTitle } from '../../data/settingsSections';
import { PrinterAndCloudScreen, SettingsSection } from '../../screens/PrinterAndCloudScreen';

const SECTIONS: SettingsSection[] = ['usaha', 'bantuan', 'tampilan', 'suara', 'struk', 'sinkron', 'pembaruan', 'data'];

function Tentang() {
  const { palette } = useAccessibleTheme();
  return (
    <ScrollView contentContainerStyle={{ padding: 16 }}>
      <A11yCard>
        <A11yText variant="section" isHeader>
          PeKa
        </A11yText>
        <A11yText style={{ marginBottom: 8 }}>Kasir dan Pembukuan Usaha</A11yText>
        <A11yText color={palette.textSecondary}>
          Versi {Application.nativeApplicationVersion ?? '-'} (build {Application.nativeBuildVersion ?? '-'})
        </A11yText>
      </A11yCard>
      <A11yCard>
        <A11yText style={{ marginBottom: 8 }}>
          PeKa mencatat penjualan, stok, modal, dan laba khusus untuk usaha, baik usaha produk maupun jasa. Uang usaha
          dicatat terpisah dari uang pribadi.
        </A11yText>
        <A11yText>Dirancang supaya bisa dipakai semua orang, termasuk pengguna pembaca layar.</A11yText>
      </A11yCard>
      <A11yCard>
        {/* Tulisan bergaya KePeKaAn (memuat nama PeKa); pembaca layar membacanya sebagai kata biasa
            supaya tidak dieja huruf demi huruf. */}
        <A11yText bold accessibilityLabel="Dibuat dengan kepekaan hati oleh Aswar">
          Dibuat dengan KePeKaAn Hati oleh Aswar
        </A11yText>
      </A11yCard>
    </ScrollView>
  );
}

/** Halaman satu kelompok Pengaturan, dibuka dari daftar di tab Pengaturan. */
export default function PengaturanBagian() {
  const { bagian } = useLocalSearchParams<{ bagian: string }>();
  const title = settingsTitle(bagian);
  return (
    <>
      <Stack.Screen options={{ title }} />
      {bagian === 'tentang' ? (
        <Tentang />
      ) : SECTIONS.includes(bagian as SettingsSection) ? (
        <TabScreen>
          <PrinterAndCloudScreen section={bagian as SettingsSection} />
        </TabScreen>
      ) : (
        <A11yText style={{ padding: 16 }}>Halaman tidak ditemukan.</A11yText>
      )}
    </>
  );
}
