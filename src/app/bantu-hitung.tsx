import { useRouter, type Href } from 'expo-router';
import { Calculator, HandCoins, Tags, Users, type LucideIcon } from 'lucide-react-native';
import React from 'react';
import { ScrollView } from 'react-native';

import { A11yListRow, A11yText, useAccessibleTheme } from '../components/A11yPrimitives';

const TOOLS: { href: Href; title: string; description: string; Icon: LucideIcon }[] = [
  {
    href: '/hitung-harga',
    title: 'Hitung Harga Jual',
    description: 'Untuk yang baru mulai: dari belanja bahan sampai harga jual, satu pertanyaan per langkah',
    Icon: Tags,
  },
  {
    href: '/hitung-gaji',
    title: 'Hitung Gaji Karyawan',
    description: 'Batas bawah gaji menurut angka BPS provinsi dan tiga cara membayar yang sanggup ditanggung usaha',
    Icon: Users,
  },
  {
    href: '/bagi-hasil-acara',
    title: 'Bagi Hasil Acara',
    description: 'Laba satu bazar atau acara, porsi kas usaha, dan saran bagian tiap orang menurut beban kerja',
    Icon: HandCoins,
  },
  {
    href: '/biaya-lain',
    title: 'Biaya Lain dan Modal Penuh',
    description: 'Sewa, listrik, dan gaji dibagi ke tiap menu, ditambah titik impas usaha',
    Icon: Calculator,
  },
];

/** Bantu Hitung: kumpulan alat hitung untuk yang belum paham pembukuan. */
export default function BantuHitungScreen() {
  const router = useRouter();
  const { palette, scale } = useAccessibleTheme();
  return (
    <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 64 }}>
      <A11yText variant="section" isHeader style={{ marginBottom: 8 }}>
        Alat bantu hitung usaha
      </A11yText>
      <A11yText style={{ marginBottom: 12 }}>
        Setiap alat bertanya dengan bahasa sehari-hari dan memberi saran beserta alasannya. Keputusan tetap di tangan
        Anda.
      </A11yText>
      {TOOLS.map(({ href, title, description, Icon }) => (
        <A11yListRow
          key={title}
          title={title}
          description={description}
          icon={<Icon size={Math.round(26 * scale)} color={palette.primary} strokeWidth={2} />}
          onPress={() => router.push(href)}
        />
      ))}
    </ScrollView>
  );
}
