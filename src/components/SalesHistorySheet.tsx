import React, { useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useKmhStore } from '../context/KmhStoreContext';
import {
  A11ySheetBackdrop,
  A11yButton,
  A11yCard,
  A11yField,
  A11yText,
  useAccessibleTheme, A11yGroup } from './A11yPrimitives';
import { SaleTransaction } from '../types/models';
import { formatRp, formatRpLisan, formatWaktuSingkat, labelMetodeBayar } from '../utils/formatters';
import { actionProps, ItemAction, useActionSheet, useDuplicateHidden } from './actions';
import { notify, confirmAction } from '../services/a11yFeedback';
import { printSaleReceiptBluetooth } from '../services/bluetoothPrinter';

type RangeKey = 'hari_ini' | 'semua';

/**
 * Riwayat nota kasir: cetak ulang, dan batalkan nota (salah input / pembeli batal / refund).
 * Nota yang dibatalkan tetap tampil dengan tanda BATAL sebagai jejak audit.
 */
export const SalesHistorySheet: React.FC<{
  visible: boolean;
  onClose: () => void;
  cashierName?: string;
}> = ({ visible, onClose, cashierName }) => {
  const { state, printer, voidSale } = useKmhStore();
  const { palette } = useAccessibleTheme();
  const [range, setRange] = useState<RangeKey>('hari_ini');
  const [voidingId, setVoidingId] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [reasonErr, setReasonErr] = useState('');

  const sales = useMemo(() => {
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    const fromIso = startOfDay.toISOString();
    return state.sales
      .filter((s) => range === 'semua' || s.createdAt >= fromIso)
      .slice(0, 100);
  }, [state.sales, range]);

  const activeTotal = sales
    .filter((s) => !s.voidedAt)
    .reduce((acc, s) => acc + s.totalAmount, 0);

  const describeItems = (sale: SaleTransaction) =>
    sale.lines.map((l) => `${l.quantity} ${l.shortSpokenName || l.name}`).join(', ');

  const handleConfirmVoid = async (sale: SaleTransaction) => {
    if (!reason.trim()) {
      setReasonErr('Isi alasan pembatalan dulu');
      notify('Isi alasan pembatalan dulu', 'error');
      return;
    }
    const ok = await confirmAction(
      `Batalkan Nota ${sale.invoiceNumber}?`,
      `Total ${formatRp(sale.totalAmount)}. Stok dikembalikan dan uang yang sudah diterima dicatat keluar sebagai pengembalian. Nota tetap tersimpan dengan tanda batal.`,
      'Ya, Batalkan Nota'
    );
    if (!ok) return;
    const res = voidSale(sale.id, reason, cashierName);
    notify(res.message, res.ok ? 'success' : 'error');
    setVoidingId(null);
    setReason('');
  };

  const actionSheet = useActionSheet();

  const dupHidden = useDuplicateHidden();
  const saleActions = (sale: SaleTransaction): ItemAction[] => [
    {
      key: 'cetak',
      label: 'Cetak ulang',
      onPress: async () => {
        const res = await printSaleReceiptBluetooth(sale, printer);
        notify(res.message, res.ok ? 'success' : 'error');
      },
    },
    {
      key: 'batal',
      label: 'Batalkan nota',
      destructive: true,
      onPress: () => {
        setVoidingId(sale.id);
        setReason('');
      },
    },
  ];

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <A11ySheetBackdrop style={{ backgroundColor: palette.bgPage, justifyContent: 'flex-start' }}>
        <ScrollView
          accessibilityViewIsModal={true}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ padding: 16, paddingBottom: 48 }}
        >
          <View style={[styles.rowBetween, { marginBottom: 12 }]}>
            <A11yText variant="title" isHeader style={{ flex: 1, marginRight: 8 }}>
              Riwayat Nota
            </A11yText>
            <A11yButton compact variant="outline" label="Tutup" onPress={onClose} />
          </View>

          <View style={styles.wrapRow}>
            {[
              { id: 'hari_ini' as const, label: 'Hari Ini' },
              { id: 'semua' as const, label: 'Semua' },
            ].map((r) => (
              <A11yButton
                key={r.id}
                compact
                variant="secondary"
                role="radio"
                selected={range === r.id}
                label={r.label}
                accessibilityLabel={`Tampilkan nota ${r.label}`}
                onPress={() => setRange(r.id)}
                style={{ marginRight: 8, marginBottom: 8 }}
              />
            ))}
          </View>

          <A11yText variant="body" style={{ marginBottom: 12 }}>
            {sales.length} nota, total penjualan sah {formatRp(activeTotal)}.
          </A11yText>

          {sales.length === 0 ? (
            <A11yText variant="body" color={palette.textSecondary}>
              Belum ada nota pada rentang ini.
            </A11yText>
          ) : null}

          {sales.map((sale) => {
            const isVoid = Boolean(sale.voidedAt);
            const isVoiding = voidingId === sale.id;
            return (
              <A11yCard
                key={sale.id}
                style={isVoid ? { backgroundColor: palette.bgElevated } : undefined}
              >
                <Pressable
                  accessible
                  accessibilityRole={isVoid ? undefined : 'button'}
                  accessibilityLabel={`Nota ${sale.invoiceNumber}${isVoid ? ', dibatalkan' : sale.fulfillment === 'pesanan' ? ', pesanan belum diserahkan' : ''}, ${formatRpLisan(sale.totalAmount)}, ${labelMetodeBayar(sale.paymentMethod)}${sale.remainingDebt > 0 ? `, sisa piutang ${formatRpLisan(sale.remainingDebt)}` : ''}. ${formatWaktuSingkat(sale.createdAt)}. ${describeItems(sale)}`}
                  accessibilityHint={isVoid || isVoiding ? undefined : 'Ketuk dua kali untuk pilihan cetak ulang atau batalkan'}
                  disabled={isVoid || isVoiding}
                  onPress={() => actionSheet.open(`nota ${sale.invoiceNumber}`, saleActions(sale))}
                  {...(isVoid || isVoiding ? {} : actionProps(actionSheet, `nota ${sale.invoiceNumber}`, saleActions(sale)))}
                ><A11yGroup>
                <A11yText variant="subheading">
                  {sale.invoiceNumber} {isVoid ? '(BATAL)' : sale.fulfillment === 'pesanan' ? '(PESANAN, belum diserahkan)' : ''}
                </A11yText>
                <A11yText variant="body">
                  {formatRp(sale.totalAmount)}, {labelMetodeBayar(sale.paymentMethod)}
                  {sale.remainingDebt > 0 ? `, sisa piutang ${formatRp(sale.remainingDebt)}` : ''}
                </A11yText>
                <A11yText variant="caption" color={palette.textSecondary}>
                  {formatWaktuSingkat(sale.createdAt)}. {describeItems(sale)}
                  {sale.customerName ? `. Pelanggan: ${sale.customerName}` : ''}
                </A11yText>
                {isVoid ? (
                  <A11yText variant="caption" color={palette.dangerText} style={{ marginTop: 4 }}>
                    Dibatalkan {formatWaktuSingkat(sale.voidedAt as string)} oleh {sale.voidedBy}. Alasan:{' '}
                    {sale.voidReason}
                  </A11yText>
                ) : null}
                </A11yGroup></Pressable>

                {!isVoid && !isVoiding ? (
                  // Tombol untuk pengguna awas; TalkBack memakai menu Tindakan pada nota
                  <View
                    {...dupHidden}
                    style={[styles.rowBetween, { marginTop: 10 }]}
                  >
                    <A11yButton
                      compact
                      variant="secondary"
                      label="Cetak Ulang"
                      accessibilityLabel={`Cetak ulang nota ${sale.invoiceNumber}`}
                      onPress={() => actionSheet.run(saleActions(sale)[0])}
                      style={{ flex: 1, marginRight: 8 }}
                    />
                    <A11yButton
                      compact
                      variant="danger"
                      label="Batalkan Nota"
                      accessibilityLabel={`Batalkan nota ${sale.invoiceNumber}`}
                      onPress={() => actionSheet.run(saleActions(sale)[1])}
                      style={{ flex: 1 }}
                    />
                  </View>
                ) : null}

                {isVoiding ? (
                  <View style={{ marginTop: 10 }}>
                    <A11yField
                      label="Alasan pembatalan"
                      placeholder="mis. salah input, pembeli batal"
                      value={reason}
                      error={reasonErr}
                      onChangeText={(v) => {
                        setReason(v);
                        setReasonErr('');
                      }}
                      onSubmitEditing={() => handleConfirmVoid(sale)}
                    />
                    <View style={styles.rowBetween}>
                      <A11yButton
                        compact
                        variant="outline"
                        label="Jangan Batalkan"
                        onPress={() => setVoidingId(null)}
                        style={{ flex: 1, marginRight: 8 }}
                      />
                      <A11yButton
                        compact
                        variant="danger"
                        label="Batalkan Nota Ini"
                        onPress={() => handleConfirmVoid(sale)}
                        style={{ flex: 1 }}
                      />
                    </View>
                  </View>
                ) : null}
              </A11yCard>
            );
          })}
        </ScrollView>
      </A11ySheetBackdrop>
    </Modal>
  );
};

const styles = StyleSheet.create({
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  wrapRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginBottom: 4,
  },
});
