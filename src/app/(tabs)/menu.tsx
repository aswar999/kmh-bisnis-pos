import React from 'react';
import { TabScreen } from '../../components/TabScreen';
import { MenuAndRecipeScreen } from '../../screens/MenuAndRecipeScreen';

/** Tab Menu. */
export default function MenuTab() {
  return (
    <TabScreen>
      <MenuAndRecipeScreen />
    </TabScreen>
  );
}
