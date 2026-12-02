import React, { useState } from 'react';
import { KeyboardAvoidingView, ScrollView, View } from 'react-native';
import { useKmhStore } from '../context/KmhStoreContext';
import {
  A11yButton,
  A11yCard,
  A11yField,
  A11yForm,
  A11yText,
  useAccessibleTheme,
} from '../components/A11yPrimitives';
import { announceShort } from '../services/a11yFeedback';

/**
 * Layar pertama saat aplikasi baru dipasang: aplikasi dipakai untuk usaha apa pun,
 * jadi pengguna mengisi nama usaha lalu memilih mulai kosong atau mencoba data contoh.
 */
export const BusinessSetupScreen: React.FC = () => {
  const { completeBusinessSetup } = useKmhStore();
  const { palette } = useAccessibleTheme();
  const [businessName, setBusinessName] = useState('');

  const start = (mode: 'demo' | 'clean') => {
    if (mode === 'clean' && !businessName.trim()) {
      announceShort('Isi nama usaha terlebih dahulu');
      return;
    }
    completeBusinessSetup(businessName, mode);
    announceShort(mode === 'demo' ? 'Data contoh dimuat' : 'Usaha siap dipakai');
  };

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: palette.bgPage }}>
      <A11yForm>
        <ScrollView
          contentContainerStyle={{ padding: 20, paddingTop: 32 }}
          keyboardShouldPersistTaps="handled"
        >
          <A11yText variant="title" isHeader style={{ marginBottom: 8 }}>
            Selamat datang di PeKa
          </A11yText>
          <A11yText variant="body" color={palette.textSecondary} style={{ marginBottom: 20 }}>
            PeKa adalah kasir dan pembukuan khusus usaha, baik usaha produk maupun jasa: catat
            penjualan, stok, modal, dan laba usaha. Uang usaha dicatat terpisah dari uang pribadi.
            Mulai dengan mengisi nama usaha Anda.
          </A11yText>

          <A11yField
            label="Nama usaha"
            placeholder="mis. Kedai Kopi Sejahtera"
            value={businessName}
            onChangeText={setBusinessName}
            autoCapitalize="words"
            onSubmitEditing={() => start('clean')}
          />

          <A11yButton label="Mulai Pembukuan Usaha" onPress={() => start('clean')} />

          <A11yCard style={{ marginTop: 24, backgroundColor: palette.bgElevated }}>
            <A11yText variant="subheading" isHeader style={{ marginBottom: 4 }}>
              Ingin mencoba dulu?
            </A11yText>
            <A11yText variant="caption" color={palette.textSecondary} style={{ marginBottom: 10 }}>
              Data contoh berisi kedai kopi, jasa pijat, dan produk titipan beserta transaksinya.
              Bisa dikosongkan kapan saja dari menu Pengaturan.
            </A11yText>
            <View>
              <A11yButton variant="outline" label="Coba dengan Data Contoh" onPress={() => start('demo')} />
            </View>
          </A11yCard>
        </ScrollView>
      </A11yForm>
    </KeyboardAvoidingView>
  );
};
