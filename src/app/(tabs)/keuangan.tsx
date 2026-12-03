import React from 'react';
import { TabScreen } from '../../components/TabScreen';
import { FinanceAndSakScreen } from '../../screens/FinanceAndSakScreen';

/** Tab Keuangan. */
export default function KeuanganTab() {
  return (
    <TabScreen>
      <FinanceAndSakScreen />
    </TabScreen>
  );
}
