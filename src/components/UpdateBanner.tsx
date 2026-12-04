import React, { useEffect, useState } from 'react';
import { Pressable } from 'react-native';
import { A11yText, useAccessibleTheme, A11yGroup } from './A11yPrimitives';
import { notify } from '../services/a11yFeedback';
import { applyInAppUpdate, AppUpdateInfo, checkForAppUpdates } from '../services/inAppUpdater';

/** Kotak "Pembaruan tersedia" di atas layar tab. Memeriksa sekali saat aplikasi dibuka. */
export const UpdateBanner: React.FC = () => {
  const { palette, scale } = useAccessibleTheme();
  const [available, setAvailable] = useState<AppUpdateInfo | null>(null);
  const [pct, setPct] = useState<number | null>(null);

  useEffect(() => {
    checkForAppUpdates().then((info) => {
      if (info.hasUpdate) {
        setAvailable(info);
        notify(`Pembaruan aplikasi versi ${info.latestVersion} tersedia`, 'info', 'notify');
      }
    });
  }, []);

  if (!available) return null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={
        pct !== null
          ? `Mengunduh pembaruan ${pct} persen`
          : `Pembaruan versi ${available.latestVersion} tersedia. Ketuk dua kali untuk memperbarui.`
      }
      disabled={pct !== null}
      onPress={async () => {
        setPct(0);
        const res = await applyInAppUpdate(available, (p) => setPct(p));
        setPct(null);
        if (res.ok) setAvailable(null);
        else notify(res.message, 'error');
      }}
      style={{
        minHeight: Math.round(52 * scale),
        backgroundColor: palette.successBg,
        borderColor: palette.successBorder,
        borderWidth: 2,
        borderRadius: 4,
        paddingHorizontal: 12,
        paddingVertical: 8,
        marginHorizontal: 12,
        marginTop: 8,
        justifyContent: 'center',
      }}
    ><A11yGroup>
      <A11yText variant="caption" bold color={palette.successText}>
        {pct !== null ? `Mengunduh pembaruan: ${pct} persen` : `Pembaruan ${available.latestVersion} tersedia. Ketuk untuk memperbarui.`}
      </A11yText>
    </A11yGroup></Pressable>
  );
};
