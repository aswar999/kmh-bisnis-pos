import React, { useEffect, useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, View } from 'react-native';
import { A11yButton, A11yGroup, A11ySheetBackdrop, A11yText, useAccessibleTheme } from './A11yPrimitives';
import { notify } from '../services/a11yFeedback';
import { applyInAppUpdate, AppUpdateInfo, checkForAppUpdates } from '../services/inAppUpdater';
import { parseWhatsNew } from '../utils/releaseNotes';

/**
 * Kotak "Pembaruan tersedia" di atas layar tab. Memeriksa sekali saat aplikasi dibuka.
 * Mengetuknya membuka "Apa yang Baru", lalu pengguna memilih memperbarui sekarang atau nanti.
 */
export const UpdateBanner: React.FC = () => {
  const { palette, scale } = useAccessibleTheme();
  const [available, setAvailable] = useState<AppUpdateInfo | null>(null);
  const [pct, setPct] = useState<number | null>(null);
  const [showNotes, setShowNotes] = useState(false);
  const sections = useMemo(() => parseWhatsNew(available?.releaseNotes), [available]);

  useEffect(() => {
    checkForAppUpdates().then((info) => {
      if (info.hasUpdate) {
        setAvailable(info);
        // Tetap tampil sampai ditutup, supaya tidak terlewat.
        notify(`PeKa versi ${info.latestVersion} tersedia. Ketuk kotak Pembaruan di atas untuk melihat apa yang baru.`, 'info', 'notify', {
          sticky: true,
        });
      }
    });
  }, []);

  if (!available) return null;

  const update = async () => {
    setShowNotes(false);
    setPct(0);
    const res = await applyInAppUpdate(available, (p) => setPct(p));
    setPct(null);
    if (res.ok) setAvailable(null);
    else notify(res.message, 'error');
  };

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={
          pct !== null
            ? `Mengunduh pembaruan ${pct} persen`
            : `Pembaruan versi ${available.latestVersion} tersedia. Ketuk dua kali untuk melihat apa yang baru.`
        }
        disabled={pct !== null}
        onPress={() => setShowNotes(true)}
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
      >
        <A11yGroup>
          <A11yText variant="caption" bold color={palette.successText}>
            {pct !== null
              ? `Mengunduh pembaruan: ${pct} persen`
              : `Pembaruan ${available.latestVersion} tersedia. Ketuk untuk melihat apa yang baru.`}
          </A11yText>
        </A11yGroup>
      </Pressable>

      <Modal visible={showNotes} transparent animationType="slide" onRequestClose={() => setShowNotes(false)}>
        <A11ySheetBackdrop>
          <View style={{ backgroundColor: palette.bgSurface, maxHeight: '92%', borderTopLeftRadius: 8, borderTopRightRadius: 8 }}>
            <ScrollView contentContainerStyle={{ padding: 16 }}>
              <A11yText variant="section" isHeader style={{ marginBottom: 8 }}>
                Apa yang Baru di Versi {available.latestVersion}
              </A11yText>
              {sections.length === 0 ? (
                <A11yText style={{ marginBottom: 8 }}>Catatan untuk versi ini belum tersedia.</A11yText>
              ) : (
                sections.map((sec, i) => (
                  <View key={i} style={{ marginBottom: 12 }}>
                    {sec.heading ? (
                      <A11yText variant="subheading" isHeader style={{ marginBottom: 4 }}>
                        {sec.heading}
                      </A11yText>
                    ) : null}
                    {sec.items.map((it, j) => (
                      <A11yText key={j} style={{ marginBottom: 4 }}>
                        {it}
                      </A11yText>
                    ))}
                  </View>
                ))
              )}
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
                <A11yButton variant="outline" label="Nanti" onPress={() => setShowNotes(false)} style={{ flex: 1 }} />
                <A11yButton label="Perbarui Sekarang" onPress={update} style={{ flex: 1 }} />
              </View>
            </ScrollView>
          </View>
        </A11ySheetBackdrop>
      </Modal>
    </>
  );
};
