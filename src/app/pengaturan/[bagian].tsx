import * as Application from 'expo-application';
import { Stack, useLocalSearchParams } from 'expo-router';
import { Image, Linking, ScrollView } from 'react-native';

import { A11yButton, A11yCard, A11yText, useAccessibleTheme } from '../../components/A11yPrimitives';
import { useKmhStore } from '../../context/KmhStoreContext';
import { NotificationSettingsScreen } from '../../components/NotificationSettingsScreen';
import { TabScreen } from '../../components/TabScreen';
import { PEKA_TAGLINE } from '../../data/brand';
import { settingsTitle } from '../../data/settingsSections';
import { PrinterAndCloudScreen, SettingsSection } from '../../screens/PrinterAndCloudScreen';
import { notify } from '../../services/a11yFeedback';

const SECTIONS: SettingsSection[] = ['usaha', 'bantuan', 'tampilan', 'suara', 'struk', 'sinkron', 'pembaruan', 'data'];

const KMH_LOGO_DARK = require('../../../assets/kmh/logo_kmh_black.png');
const KMH_LOGO_LIGHT = require('../../../assets/kmh/logo_kmh_white.png');
const INFIARTT_LOGO = require('../../../assets/infiartt/logo_infiartt.png');

const LINKS = {
  kmhInstagram: 'https://www.instagram.com/komunitasmatahati.official',
  infiarttSitus: 'https://www.infiartt.com',
  infiarttInstagram: 'https://www.instagram.com/infiarttofficial',
};

function openLink(url: string) {
  Linking.openURL(url).catch(() => notify('Tautan tidak bisa dibuka di HP ini.', 'error'));
}

const LinkButton: React.FC<{ label: string; url: string }> = ({ label, url }) => (
  <A11yButton compact variant="outline" label={label} accessibilityHint="Membuka di peramban" onPress={() => openLink(url)} style={{ marginTop: 8 }} />
);

function Tentang() {
  const { palette } = useAccessibleTheme();
  const { a11y } = useKmhStore();
  const kmhLogo = a11y.theme === 'kmh_light' ? KMH_LOGO_DARK : KMH_LOGO_LIGHT;
  return (
    <ScrollView contentContainerStyle={{ padding: 16 }}>
      <A11yCard>
        <A11yText variant="section" isHeader>
          PeKa
        </A11yText>
        <A11yText style={{ marginBottom: 8 }}>Pembukuan dan Kasir Usaha</A11yText>
        <A11yText bold style={{ marginBottom: 8 }}>
          {PEKA_TAGLINE}
        </A11yText>
        <A11yText color={palette.textSecondary}>
          Versi {Application.nativeApplicationVersion ?? '-'} beta (build {Application.nativeBuildVersion ?? '-'})
        </A11yText>
        <A11yText color={palette.textSecondary} style={{ marginTop: 8 }}>
          PeKa masih dalam masa beta. Tampilan dan cara pakainya masih bisa berubah. Saran dan keluhan bisa dikirim lewat
          Pengaturan, Tiket Bantuan.
        </A11yText>
      </A11yCard>
      <A11yCard>
        <A11yText style={{ marginBottom: 8 }}>
          PeKa mencatat penjualan, stok, modal, dan laba khusus untuk usaha, baik usaha produk maupun jasa. Uang usaha
          dicatat terpisah dari uang pribadi.
        </A11yText>
        <A11yText>
          Dirancang supaya bisa dipakai semua orang, dari yang baru mulai berjualan sampai yang sudah lama berusaha,
          dengan atau tanpa alat bantu.
        </A11yText>
      </A11yCard>
      <A11yCard>
        <A11yText variant="subheading" isHeader style={{ marginBottom: 8 }}>
          Lahir dari Kebutuhan Teman-Teman KMH
        </A11yText>
        <Image
          source={kmhLogo}
          accessibilityElementsHidden
          importantForAccessibility="no"
          resizeMode="contain"
          style={{ width: 160, height: 100, marginBottom: 8 }}
        />
        <A11yText style={{ marginBottom: 8 }}>
          Komunitas Mata Hati (KMH) adalah komunitas inklusif di Surabaya sejak tahun 2000. Teman-teman disabilitas dan
          nondisabilitas berproses bersama lewat seni, kreasi, dan kepedulian.
        </A11yText>
        <A11yText style={{ marginBottom: 8 }}>
          Lewat program PelUK (Pelatihan UMKM), KMH merumuskan usaha bersama komunitasnya. Dari sana lahir KoPiCek (Kopi
          gawenane wong picek, kopi racikan barista tunanetra), layanan Terapi Pijat (TePi), dan merchandise KMH.
          Kebutuhan PeKa diambil dari usaha-usaha nyata ini. Catatannya perlu rapi dan bisa dipakai semua anggota, dengan
          atau tanpa alat bantu.
        </A11yText>
        <A11yText color={palette.textSecondary}>
          Sebuah tempat warga dunia berproses kepekaan kepedulian terhadap sesamanya melalui seni dan kreasi.
        </A11yText>
        <LinkButton label="Instagram KMH" url={LINKS.kmhInstagram} />
      </A11yCard>
      <A11yCard>
        <A11yText variant="subheading" isHeader style={{ marginBottom: 8 }}>
          Bersama InfiArtt
        </A11yText>
        <Image
          source={INFIARTT_LOGO}
          accessibilityElementsHidden
          importantForAccessibility="no"
          resizeMode="contain"
          style={{ width: 96, height: 96, marginBottom: 8 }}
        />
        <A11yText style={{ marginBottom: 8 }}>
          InfiArtt (Infinity Art and Technology) adalah komunitas nasional teman-teman disabilitas netra yang berdiri pada
          20 April 2020 di Bandung. Kegiatannya berjalan daring dan diikuti anggota dari seluruh Indonesia.
        </A11yText>
        <A11yText style={{ marginBottom: 8 }}>
          InfiArtt bergerak di bidang seni, teknologi, dan edukasi, misalnya pelatihan dan pengembangan add-on untuk pembaca
          layar NVDA. Tampilan PeKa mengikuti infiApp, aplikasi buatan InfiArtt, supaya terasa akrab bagi anggota komunitas.
        </A11yText>
        <A11yText style={{ marginBottom: 8 }}>
          Untuk PeKa, InfiArtt membantu membuat aplikasinya dan nantinya menjadi tempat server untuk layanan daring PeKa.
        </A11yText>
        <A11yText color={palette.textSecondary}>Lepaskan batas, munculkan kreativitas!</A11yText>
        <LinkButton label="Situs InfiArtt" url={LINKS.infiarttSitus} />
        <LinkButton label="Instagram InfiArtt" url={LINKS.infiarttInstagram} />
      </A11yCard>
      <A11yCard>
        {/* Tulisan bergaya KePeKaAn (memuat nama PeKa); pembaca layar membacanya sebagai kata biasa
            supaya tidak dieja huruf demi huruf. */}
        <A11yText bold accessibilityLabel="Dibuat dengan kepekaan hati oleh Aswar" style={{ marginBottom: 8 }}>
          Dibuat dengan KePeKaAn Hati oleh Aswar
        </A11yText>
        <A11yText color={palette.textSecondary}>
          Koordinator Divisi Website Komunitas Mata Hati dan salah satu pendiri InfiArtt.
        </A11yText>
      </A11yCard>
      <A11yCard>
        <A11yText variant="subheading" isHeader style={{ marginBottom: 8 }}>
          Data Anda
        </A11yText>
        <A11yText>
          Data usaha tersimpan di HP ini. Data usaha hanya keluar dari HP bila Anda sendiri yang mengirimnya, misalnya
          sinkron ke Google Sheets atau berbagi struk. Tiket Bantuan tidak memuat data usaha.
        </A11yText>
      </A11yCard>
      <A11yCard>
        <A11yText variant="subheading" isHeader style={{ marginBottom: 8 }}>
          Terima Kasih
        </A11yText>
        <A11yText style={{ marginBottom: 4 }}>Huruf Atkinson Hyperlegible Next dari Braille Institute, lisensi SIL Open Font.</A11yText>
        <A11yText style={{ marginBottom: 4 }}>Huruf OpenDyslexic, lisensi SIL Open Font.</A11yText>
        <A11yText style={{ marginBottom: 4 }}>Suara antarmuka dari Freesound, lisensi CC0.</A11yText>
        <A11yText>Expo, React Native, dan pustaka sumber terbuka lainnya.</A11yText>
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
      ) : bagian === 'notifikasi' ? (
        <TabScreen>
          <NotificationSettingsScreen />
        </TabScreen>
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
