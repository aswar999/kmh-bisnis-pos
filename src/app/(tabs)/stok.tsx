import React from 'react';
import { TabScreen } from '../../components/TabScreen';
import { SupplyChainScreen } from '../../screens/SupplyChainScreen';

/** Tab Stok. */
export default function StokTab() {
  return (
    <TabScreen>
      <SupplyChainScreen />
    </TabScreen>
  );
}
