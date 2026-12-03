import React from 'react';
import { TabScreen } from '../../components/TabScreen';
import { LiveKasirScreen } from '../../screens/LiveKasirScreen';

/** Tab Kasir. */
export default function KasirTab() {
  return (
    <TabScreen>
      <LiveKasirScreen />
    </TabScreen>
  );
}
