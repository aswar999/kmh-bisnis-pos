import React, { forwardRef } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { lineOptionsText, PrinterSettings, SaleTransaction } from '../types/models';
import { dueWords } from '../utils/orders';
import { formatAngka, formatRp, formatWaktuSingkat, labelMetodeBayar } from '../utils/formatters';
import { showWorker, staffLineTag } from '../utils/escpos';
import { discountRowLabel } from '../utils/promo';

interface Props {
  sale: SaleTransaction;
  printer: PrinterSettings;
}

/**
 * Struk bergaya kertas kasir untuk dijadikan gambar (WhatsApp). Diletakkan di luar layar
 * dan disembunyikan dari pembaca layar, karena isinya juga dikirim sebagai teks.
 */
export type ReceiptSnapshotHandle = React.ComponentRef<typeof View>;

export const ReceiptSnapshot = forwardRef<ReceiptSnapshotHandle, Props>(({ sale, printer }, ref) => {
  const Row = ({ left, right, bold }: { left: string; right: string; bold?: boolean }) => (
    <View style={styles.row}>
      <Text style={[styles.text, bold && styles.bold, { flex: 1 }]}>{left}</Text>
      <Text style={[styles.text, bold && styles.bold]}>{right}</Text>
    </View>
  );

  return (
    <View
      ref={ref}
      collapsable={false}
      accessible={false}
      importantForAccessibility="no-hide-descendants" aria-hidden
      accessibilityElementsHidden
      style={styles.paper}
    >
      {printer.logoBase64 ? (
        <Image
          source={{ uri: `data:image/png;base64,${printer.logoBase64}` }}
          style={styles.logo}
          resizeMode="contain"
        />
      ) : null}
      <Text style={[styles.title]}>{printer.shopHeaderName || 'Nota Penjualan'}</Text>
      {printer.shopSubtitle ? <Text style={styles.center}>{printer.shopSubtitle}</Text> : null}
      {printer.shopPhone ? <Text style={styles.center}>WhatsApp: {printer.shopPhone}</Text> : null}

      <View style={styles.rule} />
      <Row left="Nota" right={sale.invoiceNumber} />
      <Row left="Waktu" right={formatWaktuSingkat(sale.createdAt)} />
      <Row left="Kasir" right={sale.cashierName} />
      {sale.customerName ? <Row left="Pelanggan" right={sale.customerName} /> : null}
      {sale.fulfillment === 'pesanan' && sale.dueAt ? (
        <Row left={dueWords(sale.lines).label} right={`${new Date(sale.dueAt).toLocaleDateString('id-ID')}${sale.dueTime ? ` ${sale.dueTime}` : ''}`} />
      ) : null}
      {sale.staffName ? <Row left="Karyawan" right={sale.staffName} /> : null}
      <View style={styles.rule} />

      {sale.lines.map((l, i) => (
        <View key={`${l.catalogItemId}-${i}`} style={{ marginBottom: 6 }}>
          <Text style={[styles.text, styles.bold]}>{l.name}</Text>
          <Row left={`${formatAngka(l.quantity)} ${l.unitLabel} x ${formatRp(l.unitPrice)}`} right={formatRp(l.subtotal)} />
          {staffLineTag(l) ? <Text style={styles.small}>{staffLineTag(l)}</Text> : null}
          {showWorker(l) ? <Text style={styles.small}>Dikerjakan oleh {l.operatorName}</Text> : null}
          {lineOptionsText(l) ? <Text style={styles.small}>{lineOptionsText(l)}</Text> : null}
          {l.note ? <Text style={styles.small}>Catatan: {l.note}</Text> : null}
        </View>
      ))}

      <View style={styles.rule} />
      {sale.discountAmount > 0 ? (
        <>
          <Row left="Subtotal" right={formatRp(sale.subtotal)} />
          <Row left={discountRowLabel(sale.discountLabel)} right={`- ${formatRp(sale.discountAmount)}`} />
        </>
      ) : null}
      <Row left="TOTAL" right={formatRp(sale.totalAmount)} bold />
      <Row left={`Dibayar (${labelMetodeBayar(sale.paymentMethod)})`} right={formatRp(sale.amountPaid)} />
      {sale.paymentStatus === 'lunas' ? (
        <Row left="Kembalian" right={formatRp(sale.changeAmount)} />
      ) : (
        <Row left="Sisa belum dibayar" right={formatRp(sale.remainingDebt)} bold />
      )}
      {printer.footerMessage ? (
        <>
          <View style={styles.rule} />
          <Text style={styles.center}>{printer.footerMessage}</Text>
        </>
      ) : null}
    </View>
  );
});
ReceiptSnapshot.displayName = 'ReceiptSnapshot';

const styles = StyleSheet.create({
  paper: {
    width: 360,
    backgroundColor: '#ffffff',
    paddingHorizontal: 20,
    paddingVertical: 22,
  },
  logo: { width: 140, height: 90, alignSelf: 'center', marginBottom: 8 },
  title: { fontSize: 19, fontWeight: '700', color: '#000', textAlign: 'center' },
  center: { fontSize: 14, color: '#222', textAlign: 'center', marginTop: 2 },
  rule: { borderTopWidth: 1, borderStyle: 'dashed', borderColor: '#777', marginVertical: 10 },
  row: { flexDirection: 'row', alignItems: 'flex-start', marginVertical: 1 },
  text: { fontSize: 14, color: '#000' },
  bold: { fontWeight: '700' },
  small: { fontSize: 12, color: '#444' },
});
