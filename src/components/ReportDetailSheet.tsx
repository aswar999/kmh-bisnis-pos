import { useMemo } from 'react';
import { Modal, ScrollView, View } from 'react-native';

import { A11yButton, A11ySheetBackdrop, A11yText, useAccessibleTheme } from './A11yPrimitives';
import { useKmhStore } from '../context/KmhStoreContext';
import { formatRp, formatRpLisan, formatWaktuSingkat } from '../utils/formatters';
import { ReportLineKey, reportLineDetails, ReportPeriod } from '../utils/report';

const MAX_ROWS = 300;

/**
 * Rincian satu angka di laporan: daftar catatan yang membentuknya, dengan jumlah yang sama
 * persis seperti di laporan. Supaya setiap angka bisa ditelusuri sampai catatan asalnya.
 */
export const ReportDetailSheet: React.FC<{
  detail: { key: ReportLineKey; title: string } | null;
  unitFilter: string;
  period?: ReportPeriod;
  periodLabel: string;
  onClose: () => void;
}> = ({ detail, unitFilter, period, periodLabel, onClose }) => {
  const { state } = useKmhStore();
  const { palette } = useAccessibleTheme();
  const rows = useMemo(() => (detail ? reportLineDetails(state, detail.key, unitFilter, period) : []), [state, detail, unitFilter, period]);
  const total = rows.reduce((a, r) => a + r.amount, 0);

  return (
    <Modal visible={Boolean(detail)} animationType="slide" onRequestClose={onClose}>
      <A11ySheetBackdrop style={{ backgroundColor: palette.bgPage, justifyContent: 'flex-start' }}>
        <ScrollView accessibilityViewIsModal contentContainerStyle={{ padding: 16, paddingBottom: 48 }}>
          <A11yText variant="title" isHeader style={{ marginBottom: 4 }}>
            {detail?.title || ''}
          </A11yText>
          <A11yText style={{ marginBottom: 12 }}>
            Periode {periodLabel}. {rows.length} catatan, jumlah {formatRp(total)}.
          </A11yText>
          {rows.length === 0 ? <A11yText>Tidak ada catatan pada periode {periodLabel}.</A11yText> : null}
          {rows.slice(0, MAX_ROWS).map((r) => (
            <View
              key={`${r.id}-${r.date}`}
              accessible
              accessibilityLabel={`${r.label}, ${formatRpLisan(r.amount)}, ${formatWaktuSingkat(r.date)}`}
              style={{ paddingVertical: 8, borderBottomWidth: 1, borderColor: palette.border }}
            >
              <A11yText a11yHidden>{r.label}</A11yText>
              <A11yText bold a11yHidden>
                {formatRp(r.amount)}
              </A11yText>
              <A11yText variant="caption" color={palette.textSecondary} a11yHidden>
                {formatWaktuSingkat(r.date)}
              </A11yText>
            </View>
          ))}
          {rows.length > MAX_ROWS ? (
            <A11yText variant="caption" color={palette.textSecondary} style={{ marginTop: 8 }}>
              Menampilkan {MAX_ROWS} catatan terbaru dari {rows.length}. Pilih periode yang lebih pendek untuk melihat semuanya.
            </A11yText>
          ) : null}
          <A11yButton variant="outline" label="Tutup" onPress={onClose} style={{ marginTop: 16 }} />
        </ScrollView>
      </A11ySheetBackdrop>
    </Modal>
  );
};
