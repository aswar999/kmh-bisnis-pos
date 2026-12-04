import { useRouter } from 'expo-router';
import { Bell, BadgePercent, BookOpen, Calculator, Lightbulb, Landmark, Database, Info, LifeBuoy, Palette, Printer, RefreshCw, Store, CloudUpload, Volume2, type LucideIcon } from 'lucide-react-native';
import React, { useState } from 'react';
import { ScrollView } from 'react-native';

import { A11yListRow, A11yText, useAccessibleTheme } from '../../components/A11yPrimitives';
import { SupportTicketsSheet } from '../../components/SupportTicketsSheet';
import { SETTINGS_GROUPS } from '../../data/settingsSections';

const ICONS: Record<string, LucideIcon> = {
  usaha: Store,
  struk: Printer,
  tampilan: Palette,
  suara: Volume2,
  sinkron: CloudUpload,
  pembaruan: RefreshCw,
  data: Database,
  bantuan: LifeBuoy,
  glosarium: BookOpen,
  'biaya-lain': Calculator,
  'bantu-hitung': Lightbulb,
  'saldo-awal': Landmark,
  notifikasi: Bell,
  promo: BadgePercent,
  tentang: Info,
};

/** Daftar kelompok Pengaturan. Tiap baris membuka halamannya sendiri. */
export default function PengaturanTab() {
  const router = useRouter();
  const { palette, scale } = useAccessibleTheme();
  const [ticketsOpen, setTicketsOpen] = useState(false);

  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 16, paddingBottom: 96 }}>
      {SETTINGS_GROUPS.map((g) => (
        <React.Fragment key={g.heading}>
          <A11yText variant="section" isHeader style={{ marginTop: 12, marginBottom: 4 }}>
            {g.heading}
          </A11yText>
          {g.items.map((item) => {
            const Icon = ICONS[item.id];
            return (
              <A11yListRow
                key={item.id}
                title={item.title}
                description={item.description}
                icon={Icon ? <Icon size={Math.round(26 * scale)} color={palette.primary} strokeWidth={2} /> : null}
                onPress={() =>
                  item.id === 'bantuan'
                    ? setTicketsOpen(true)
                    : item.id === 'glosarium'
                    ? router.push('/glosarium')
                    : item.id === 'biaya-lain'
                    ? router.push('/biaya-lain')
                    : item.id === 'bantu-hitung'
                    ? router.push('/bantu-hitung')
                    : item.id === 'promo'
                    ? router.push('/promo')
                    : item.id === 'saldo-awal'
                    ? router.push('/saldo-awal')
                    : router.push({ pathname: '/pengaturan/[bagian]', params: { bagian: item.id } })
                }
              />
            );
          })}
        </React.Fragment>
      ))}
      <SupportTicketsSheet visible={ticketsOpen} onClose={() => setTicketsOpen(false)} />
    </ScrollView>
  );
}
