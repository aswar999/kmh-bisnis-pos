import React from 'react';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAccessibleTheme } from '../components/A11yPrimitives';
import { BusinessSetupScreen } from '../screens/BusinessSetupScreen';

/** Layar pertama kali: isi nama usaha atau pilih simulasi. */
export default function MulaiRoute() {
  const { palette } = useAccessibleTheme();
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: palette.bgPage }}>
      <BusinessSetupScreen />
    </SafeAreaView>
  );
}
