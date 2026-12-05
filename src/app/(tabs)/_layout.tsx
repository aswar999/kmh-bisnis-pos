import { Tabs } from 'expo-router';
import { ClipboardList, Package, Settings, ShoppingCart, Wallet, type LucideIcon } from 'lucide-react-native';
import { Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { A11yText, useAccessibleTheme } from '../../components/A11yPrimitives';
import { UpdateBanner } from '../../components/UpdateBanner';
import { useKmhStore } from '../../context/KmhStoreContext';
import { TAB_BAR_HEIGHT } from '../../theme/themeTokens';

const TABS: { name: string; title: string; Icon: LucideIcon }[] = [
  { name: 'index', title: 'Kasir', Icon: ShoppingCart },
  { name: 'menu', title: 'Produk', Icon: ClipboardList },
  { name: 'stok', title: 'Stok', Icon: Package },
  { name: 'keuangan', title: 'Keuangan', Icon: Wallet },
  { name: 'pengaturan', title: 'Pengaturan', Icon: Settings },
];

/** Kepala layar tab: nama usaha kecil, judul layar sebagai heading, lalu kabar pembaruan. */
function TabHeader({ title }: { title: string }) {
  const { state } = useKmhStore();
  const { palette } = useAccessibleTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ backgroundColor: palette.bgSurface, borderBottomWidth: 1, borderColor: palette.border, paddingTop: insets.top }}>
      <View style={{ paddingHorizontal: 16, paddingTop: 8, paddingBottom: 10 }}>
        <A11yText variant="caption" color={palette.textSecondary}>
          {state.businessName}
        </A11yText>
        <A11yText variant="title" isHeader>
          {title}
        </A11yText>
      </View>
      <UpdateBanner />
    </View>
  );
}

export default function TabsLayout() {
  const { palette, scale, fontSemibold } = useAccessibleTheme();
  const insets = useSafeAreaInsets();
  // Tidak lebih kecil dari 15, juga saat mengecil supaya muat.
  const labelSize = Math.round(15 * Math.min(scale, 1.15));
  return (
    <Tabs
      screenOptions={{
        header: ({ options }) => <TabHeader title={String(options.title ?? '')} />,
        tabBarStyle: {
          backgroundColor: palette.bgSurface,
          borderTopColor: palette.borderStrong,
          borderTopWidth: 1,
          height: TAB_BAR_HEIGHT + insets.bottom,
          paddingBottom: insets.bottom + 6,
          paddingTop: 6,
        },
        // Saat keyboard muncul, bilah tab disembunyikan supaya tidak ikut naik dan menutupi kolom yang sedang diisi
        tabBarHideOnKeyboard: true,
        tabBarActiveTintColor: palette.primary,
        tabBarInactiveTintColor: palette.textSecondary,
        tabBarActiveBackgroundColor: palette.bgAccentSoft,
        tabBarLabelStyle: { fontFamily: fontSemibold, fontSize: labelSize },
        // Tanpa jarak samping supaya label terpanjang (Pengaturan) muat di HP sempit
        tabBarItemStyle: { paddingHorizontal: 0 },
        sceneStyle: { backgroundColor: palette.bgPage },
      }}
    >
      {TABS.map(({ name, title, Icon }, i) => (
        <Tabs.Screen
          key={name}
          name={name}
          options={{
            title,
            // Di HP sempit label terpanjang mengecil sedikit, tidak terpotong
            tabBarLabel: ({ color }) => (
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={15 / labelSize}
                style={{ color, fontFamily: fontSemibold, fontSize: labelSize }}
              >
                {title}
              </Text>
            ),
            // TalkBack: "Kasir, 1 dari 5, tab, terpilih"
            tabBarAccessibilityLabel: `${title}, ${i + 1} dari ${TABS.length}`,
            tabBarIcon: ({ color }) => <Icon size={24} color={color} strokeWidth={2} />,
          }}
        />
      ))}
    </Tabs>
  );
}
