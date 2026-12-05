import { useRouter } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, ScrollView, View } from 'react-native';
import { useKmhStore } from '../context/KmhStoreContext';
import { DEMO_GROUPS, DEMO_SCENARIOS, DemoScenario } from '../data/demoScenarios';
import {
  A11yButton,
  A11yCard,
  A11yChoice,
  A11yField,
  A11yForm,
  A11yText,
  useAccessibleTheme,
} from '../components/A11yPrimitives';
import { PEKA_TAGLINE } from '../data/brand';
import { notify } from '../services/a11yFeedback';

/**
 * Layar pertama saat aplikasi baru dipasang: aplikasi dipakai untuk usaha apa pun,
 * jadi pengguna mengisi nama usaha lalu memilih mulai kosong atau mencoba data contoh.
 */
export const BusinessSetupScreen: React.FC = () => {
  const { completeBusinessSetup } = useKmhStore();
  const router = useRouter();
  const [stage, setStage] = useState<'baru' | 'berjalan'>('baru');
  const { palette } = useAccessibleTheme();
  const [businessName, setBusinessName] = useState('');
  const [nameErr, setNameErr] = useState('');

  const start = (mode: 'demo' | 'clean', scenario?: DemoScenario) => {
    if (mode === 'clean' && !businessName.trim()) {
      setNameErr('Isi nama usaha terlebih dahulu');
      notify('Isi nama usaha terlebih dahulu', 'error');
      return;
    }
    // Simulasi memakai nama contohnya sendiri, supaya jelas ini bukan data asli.
    completeBusinessSetup(mode === 'demo' ? '' : businessName, mode, scenario);
    notify(mode === 'demo' ? 'Simulasi dimuat' : 'Usaha siap dipakai', 'success');
    // Sesudah tab utama siap: usaha yang sudah berjalan mengisi saldo awal lengkap,
    // yang baru mulai cukup dua pertanyaan modal awal (boleh dilewati).
    if (mode === 'clean')
      setTimeout(() => router.push(stage === 'berjalan' ? '/saldo-awal' : '/saldo-awal?mode=singkat'), 400);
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
          <A11yText variant="subheading" style={{ marginBottom: 8 }}>
            {PEKA_TAGLINE}
          </A11yText>
          <A11yText variant="body" color={palette.textSecondary} style={{ marginBottom: 20 }}>
            PeKa adalah pembukuan dan kasir khusus usaha, baik usaha produk maupun jasa: catat
            penjualan, stok, modal, dan laba usaha. Uang usaha dicatat terpisah dari uang pribadi.
            Mulai dengan mengisi nama usaha Anda.
          </A11yText>

          <A11yField
            label="Nama usaha"
            placeholder="mis. Kedai Kopi Sejahtera"
            value={businessName}
            error={nameErr}
            onChangeText={(v) => {
              setBusinessName(v);
              setNameErr('');
            }}
            autoCapitalize="words"
            onSubmitEditing={() => start('clean')}
          />

          <A11yChoice<'baru' | 'berjalan'>
            label="Usaha ini..."
            value={stage}
            onChange={setStage}
            options={[
              { value: 'baru', label: 'Baru mulai atau sedang belajar usaha', description: 'Sesudah ini ada dua pertanyaan singkat tentang modal awal. Ada juga Bantu Hitung untuk menghitung harga, gaji, dan bagi hasil.' },
              { value: 'berjalan', label: 'Sudah berjalan sebelum memakai PeKa', description: 'Sesudah ini Anda diajak mengisi saldo awal: uang, stok, alat, piutang, dan utang yang sudah ada.' },
            ]}
          />

          <A11yButton label="Mulai Pembukuan Usaha" onPress={() => start('clean')} />

          <A11yCard style={{ marginTop: 24, backgroundColor: palette.bgElevated }}>
            <A11yText variant="subheading" isHeader style={{ marginBottom: 4 }}>
              Ingin mencoba dulu?
            </A11yText>
            <A11yText variant="caption" color={palette.textSecondary} style={{ marginBottom: 10 }}>
              Pilih simulasi yang paling mirip usaha Anda. Isinya produk, stok, dan transaksi beberapa
              hari terakhir. Bisa dikosongkan kapan saja dari tab Pengaturan.
            </A11yText>
            {DEMO_GROUPS.map((group) => (
              <View key={group} style={{ marginBottom: 6 }}>
                <A11yText variant="subheading" isHeader style={{ marginTop: 8, marginBottom: 6 }}>
                  {group}
                </A11yText>
                {DEMO_SCENARIOS.filter((sc) => sc.group === group).map((sc) => (
                  <View key={sc.id} style={{ marginBottom: 10 }}>
                    <A11yButton
                      variant="outline"
                      label={`Simulasi ${sc.label}`}
                      accessibilityHint={sc.description}
                      onPress={() => start('demo', sc.id)}
                    />
                    <A11yText variant="caption" color={palette.textSecondary} style={{ marginTop: 4 }}>
                      {sc.description}
                    </A11yText>
                  </View>
                ))}
              </View>
            ))}
          </A11yCard>
        </ScrollView>
      </A11yForm>
    </KeyboardAvoidingView>
  );
};
