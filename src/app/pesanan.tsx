import { useMemo, useState } from 'react';
import { useRouter } from 'expo-router';
import { Linking, Modal, Pressable, ScrollView, View } from 'react-native';

import { A11yButton, A11yCard, A11yChoice, A11yField, A11ySheetBackdrop, A11yText, useAccessibleTheme } from '../components/A11yPrimitives';
import { actionProps, ItemAction, OptionsButton, useActionSheet, useDuplicateHidden } from '../components/actions';
import { ProductionSheet } from '../components/ProductionSheet';
import { TabScreen } from '../components/TabScreen';
import { useKmhStore } from '../context/KmhStoreContext';
import { notify } from '../services/a11yFeedback';
import { SaleTransaction } from '../types/models';
import { actorName } from '../utils/defaults';
import { parseDayInput } from '../utils/eventShare';
import { formatAngka, formatRp, normalizeWaPhone, parseDecimalInput } from '../utils/formatters';
import {
  cleanDueTime,
  dayKey,
  describeDueDay,
  describeOrder,
  dueDateFromToday,
  dueWords,
  groupOpenOrders,
  CONFIRM_WITHIN_DAYS,
  needsConfirmation,
  orderGroupLabel,
  orderPlan,
  orderReminderText,
} from '../utils/orders';

type DayChoice = '0' | '1' | '2' | '7';
const DAY_WORDS: Record<DayChoice, string> = { '0': 'hari ini', '1': 'besok', '2': 'lusa', '7': '7 hari ke depan' };

/**
 * Pesanan: daftar barang atau jasa yang diserahkan nanti, dikelompokkan menurut tanggal ambil,
 * ditambah rekap yang perlu dibuat dan bahan yang kurang untuk satu hari.
 */
export default function PesananScreen() {
  const router = useRouter();
  const { state, markSaleDelivered, settleCustomerReceivable, voidSale, updateOrderSchedule } = useKmhStore();
  const { palette } = useAccessibleTheme();
  const actionSheet = useActionSheet();
  const dupHidden = useDuplicateHidden();
  const groups = useMemo(() => groupOpenOrders(state), [state]);
  const [planDay, setPlanDay] = useState<DayChoice>('1');
  const plan = useMemo(() => {
    // 7 Hari: hari ini sampai 6 hari lagi. Pilihan lain: satu hari saja.
    const range =
      planDay === '7'
        ? { from: dayKey(dueDateFromToday(0)), to: dayKey(dueDateFromToday(6)) }
        : { from: dayKey(dueDateFromToday(Number(planDay))), to: dayKey(dueDateFromToday(Number(planDay))) };
    return orderPlan(state, range);
  }, [state, planDay]);
  const toConfirm = useMemo(() => groups.flatMap((g) => g.orders).filter((s) => needsConfirmation(s)).length, [groups]);
  const [production, setProduction] = useState<{ kind: 'item'; id: string } | null>(null);
  const [paying, setPaying] = useState<SaleTransaction | null>(null);
  /** Pelunasan sekaligus menyerahkan pesanan, dalam satu langkah. */
  const [payAndDeliver, setPayAndDeliver] = useState(false);
  const [scheduling, setScheduling] = useState<SaleTransaction | null>(null);
  const [cancelling, setCancelling] = useState<SaleTransaction | null>(null);
  const by = actorName(state);

  const remind = (sale: SaleTransaction) => {
    const phone = normalizeWaPhone(sale.customerPhone);
    const text = encodeURIComponent(orderReminderText(sale, state.businessName));
    Linking.openURL(`https://wa.me/${phone}?text=${text}`).catch(() => notify('WhatsApp tidak bisa dibuka di HP ini', 'error'));
  };

  const orderActions = (sale: SaleTransaction): ItemAction[] => [
    // Yang paling sering: pelanggan mengambil pesanan sambil melunasi sisanya.
    ...(sale.remainingDebt > 0
      ? [
          {
            key: 'serahkan-lunasi',
            label: 'Serahkan dan terima pelunasan',
            onPress: () => {
              setPayAndDeliver(true);
              setPaying(sale);
            },
          },
        ]
      : []),
    {
      key: 'serahkan',
      label: 'Serahkan pesanan',
      confirm:
        sale.remainingDebt > 0
          ? `Pesanan ${sale.customerName || ''} dicatat sudah diserahkan. Penjualan dihitung dan stok dipotong. Sisa tagihan ${formatRp(sale.remainingDebt)} tetap tercatat sampai dilunasi.`
          : `Pesanan ${sale.customerName || ''} dicatat sudah diserahkan. Penjualan dihitung dan stok dipotong.`,
      onPress: () => {
        markSaleDelivered(sale.id, by);
        notify(`Pesanan ${sale.customerName || sale.invoiceNumber} sudah diserahkan`, 'success', 'paid');
      },
    },
    ...(sale.remainingDebt > 0
      ? [
          {
            key: 'lunasi',
            label: 'Terima pelunasan saja',
            onPress: () => {
              setPayAndDeliver(false);
              setPaying(sale);
            },
          },
        ]
      : []),
    ...(sale.customerPhone ? [{ key: 'ingatkan', label: 'Kirim pengingat lewat WhatsApp', onPress: () => remind(sale) }] : []),
    { key: 'jadwal', label: dueWords(sale.lines).label === 'Jadwal' ? 'Ubah jadwal layanan' : 'Ubah jadwal ambil', onPress: () => setScheduling(sale) },
    { key: 'batal', label: 'Batalkan pesanan', destructive: true, onPress: () => setCancelling(sale) },
  ];

  return (
    <TabScreen>
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 48 }}>
        <A11yText variant="caption" color={palette.textSecondary} style={{ marginBottom: 12 }}>
          Barang atau jasa yang diserahkan nanti. Uang yang sudah masuk dicatat sebagai titipan pelanggan, dan penjualan
          dihitung saat pesanan diserahkan.
        </A11yText>
        <A11yButton
          label="Buat Pesanan"
          accessibilityHint="Membuka Kasir dalam mode pesanan: setiap nota dicatat sebagai pesanan sampai mode ini dimatikan"
          onPress={() => router.push({ pathname: '/', params: { pesanan: String(Date.now()) } })}
          style={{ marginBottom: 12 }}
        />

        <A11yCard>
          <A11yText variant="subheading" isHeader style={{ marginBottom: 8 }}>
            Yang Perlu Disiapkan
          </A11yText>
          <A11yChoice<DayChoice>
            label="Untuk pesanan"
            horizontal
            value={planDay}
            onChange={setPlanDay}
            options={[
              { value: '0', label: 'Hari ini' },
              { value: '1', label: 'Besok' },
              { value: '2', label: 'Lusa' },
              { value: '7', label: '7 hari' },
            ]}
          />
          {plan.orders.length === 0 ? (
            <A11yText>Tidak ada pesanan untuk {DAY_WORDS[planDay]}.</A11yText>
          ) : (
            <>
              <A11yText style={{ marginBottom: 8 }}>
                {plan.orders.length} pesanan untuk {DAY_WORDS[planDay]}
                {planDay === '0' || planDay === '7' ? ', termasuk yang terlambat' : ''}.
              </A11yText>
              {plan.items.map((it) => (
                <View key={it.catalogItemId} style={{ marginBottom: 8 }}>
                  <A11yText bold>
                    {it.name}: dipesan {formatAngka(it.ordered)} {it.unit}
                  </A11yText>
                  {it.toMake !== undefined ? (
                    <A11yText>
                      Stok {formatAngka(it.inStock || 0)}.{' '}
                      {it.toMake > 0 ? `Perlu dibuat ${formatAngka(it.toMake)} ${it.unit}.` : 'Stok cukup.'}
                    </A11yText>
                  ) : null}
                  {it.produced && (it.toMake || 0) > 0 ? (
                    <A11yButton
                      compact
                      variant="secondary"
                      label="Catat Produksi"
                      accessibilityLabel={`Catat produksi ${it.name}`}
                      onPress={() => setProduction({ kind: 'item', id: it.catalogItemId })}
                      style={{ marginTop: 6 }}
                    />
                  ) : null}
                </View>
              ))}
              {plan.materials.length > 0 ? (
                <>
                  <A11yText bold style={{ marginTop: 4, marginBottom: 4 }}>
                    Bahan yang dibutuhkan
                  </A11yText>
                  {plan.materials.map((m) => (
                    <A11yText key={m.id}>
                      {m.name}: butuh {formatAngka(m.need)} {m.unit}, ada {formatAngka(m.have)}.{' '}
                      {m.short > 0 ? `Kurang ${formatAngka(m.short)} ${m.unit}.` : 'Cukup.'}
                    </A11yText>
                  ))}
                </>
              ) : null}
            </>
          )}
        </A11yCard>

        {toConfirm > 0 ? (
          <A11yText bold style={{ marginTop: 8 }}>
            {toConfirm} pesanan perlu dikonfirmasi: tinggal {CONFIRM_WITHIN_DAYS} hari lagi atau kurang dan belum lunas. Kirim pengingat lewat
            Pilihan pada pesanannya.
          </A11yText>
        ) : null}
        {groups.length === 0 ? (
          <A11yText style={{ marginTop: 8 }}>Belum ada pesanan yang menunggu diserahkan.</A11yText>
        ) : null}
        {groups.map((g) => (
          <View key={g.group} style={{ marginTop: 8 }}>
            <A11yText variant="subheading" isHeader style={{ marginBottom: 8 }}>
              {orderGroupLabel(g.group)} ({g.orders.length})
            </A11yText>
            {g.orders.map((sale) => {
              const text = describeOrder(sale);
              return (
                <A11yCard key={sale.id} style={g.group === 'terlambat' ? { borderColor: palette.warnBorder, borderWidth: 2 } : undefined}>
                  <Pressable
                    accessible
                    accessibilityRole="button"
                    accessibilityLabel={`${g.group === 'terlambat' ? 'Terlambat. ' : ''}${text}${sale.deliveryNote ? ` Catatan: ${sale.deliveryNote}.` : ''}`}
                    accessibilityHint="Ketuk dua kali untuk pilihan pesanan"
                    onPress={() => actionSheet.open(sale.customerName || sale.invoiceNumber, orderActions(sale))}
                    {...actionProps(actionSheet, sale.customerName || sale.invoiceNumber, orderActions(sale))}
                  >
                    <A11yText bold a11yHidden>
                      {sale.customerName || 'Pelanggan'} {g.group === 'terlambat' ? '(terlambat)' : needsConfirmation(sale) ? '(perlu dikonfirmasi)' : ''}
                    </A11yText>
                    <A11yText a11yHidden>{text}</A11yText>
                    {sale.deliveryNote ? (
                      <A11yText variant="caption" color={palette.textSecondary} a11yHidden>
                        Catatan: {sale.deliveryNote}
                      </A11yText>
                    ) : null}
                  </Pressable>
                  <View {...dupHidden} style={{ flexDirection: 'row', justifyContent: 'flex-end', marginTop: 8 }}>
                    <OptionsButton title={sale.customerName || sale.invoiceNumber} actions={orderActions(sale)} />
                  </View>
                </A11yCard>
              );
            })}
          </View>
        ))}
      </ScrollView>

      <ProductionSheet visible={Boolean(production)} initial={production} onClose={() => setProduction(null)} />
      {paying ? (
        <PayForm
          sale={paying}
          deliver={payAndDeliver}
          onClose={() => setPaying(null)}
          onPay={(amount, walletId) => {
            if (payAndDeliver) markSaleDelivered(paying.id, by);
            settleCustomerReceivable(paying.id, amount, walletId);
            const rest = paying.remainingDebt - amount;
            notify(
              `${payAndDeliver ? `Pesanan ${paying.customerName || paying.invoiceNumber} diserahkan. ` : ''}Pelunasan ${formatRp(amount)} dicatat${
                rest > 0 ? `. Sisa tagihan ${formatRp(rest)}` : ''
              }`,
              'success',
              'paid'
            );
            setPaying(null);
          }}
        />
      ) : null}
      {scheduling ? (
        <ScheduleForm
          sale={scheduling}
          onClose={() => setScheduling(null)}
          onSave={(p) => {
            updateOrderSchedule(scheduling.id, p);
            notify(`Jadwal pesanan ${scheduling.customerName || ''} diubah ke ${describeDueDay(p.dueAt)}`, 'success');
            setScheduling(null);
          }}
        />
      ) : null}
      {cancelling ? (
        <CancelForm
          sale={cancelling}
          onClose={() => setCancelling(null)}
          onCancel={(reason) => {
            const res = voidSale(cancelling.id, reason, by);
            notify(res.ok ? `Pesanan ${cancelling.customerName || ''} dibatalkan. Uang yang sudah masuk dicatat kembali.` : res.message, res.ok ? 'success' : 'error');
            if (res.ok) setCancelling(null);
          }}
        />
      ) : null}
    </TabScreen>
  );
}

const Sheet: React.FC<{ title: string; onClose: () => void; children: React.ReactNode }> = ({ title, onClose, children }) => {
  const { palette } = useAccessibleTheme();
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <A11ySheetBackdrop>
        <View style={{ backgroundColor: palette.bgSurface, maxHeight: '92%', borderTopLeftRadius: 8, borderTopRightRadius: 8 }}>
          <ScrollView contentContainerStyle={{ padding: 16 }} keyboardShouldPersistTaps="handled">
            <A11yText variant="section" isHeader style={{ marginBottom: 8 }}>
              {title}
            </A11yText>
            {children}
          </ScrollView>
        </View>
      </A11ySheetBackdrop>
    </Modal>
  );
};

const PayForm: React.FC<{ sale: SaleTransaction; deliver?: boolean; onClose: () => void; onPay: (amount: number, walletId: string) => void }> = ({
  sale,
  deliver,
  onClose,
  onPay,
}) => {
  const { state } = useKmhStore();
  // Diisi sisa tagihan yang tercatat, bukan angka contoh.
  const [amount, setAmount] = useState(String(sale.remainingDebt));
  const [walletId, setWalletId] = useState(state.wallets[0]?.id || '');
  const [err, setErr] = useState('');
  return (
    <Sheet title={`${deliver ? 'Serahkan dan Lunasi' : 'Terima Pelunasan'}: ${sale.customerName || sale.invoiceNumber}`} onClose={onClose}>
      <A11yText style={{ marginBottom: 8 }}>
        Sisa tagihan {formatRp(sale.remainingDebt)}.{deliver ? ' Pesanan sekaligus dicatat sudah diserahkan: penjualan dihitung dan stok dipotong.' : ''}
      </A11yText>
      <A11yField label="Jumlah diterima (Rp)" keyboardType="number-pad" value={amount} error={err} onChangeText={(v) => { setAmount(v); setErr(''); }} />
      <A11yChoice<string> label="Masuk ke" horizontal value={walletId} onChange={setWalletId} options={state.wallets.map((w) => ({ value: w.id, label: w.name }))} />
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
        <A11yButton variant="outline" label="Batal" onPress={onClose} style={{ flex: 1 }} />
        <A11yButton
          label={deliver ? 'Serahkan dan Simpan' : 'Simpan Pelunasan'}
          onPress={() => {
            const n = Math.min(sale.remainingDebt, Math.round(parseDecimalInput(amount)));
            if (n <= 0) {
              setErr('Isi jumlah yang diterima');
              notify('Isi jumlah yang diterima', 'error');
              return;
            }
            onPay(n, walletId);
          }}
          style={{ flex: 1 }}
        />
      </View>
    </Sheet>
  );
};

const ScheduleForm: React.FC<{ sale: SaleTransaction; onClose: () => void; onSave: (p: { dueAt: string; dueTime?: string; deliveryNote?: string }) => void }> = ({
  sale,
  onClose,
  onSave,
}) => {
  const [choice, setChoice] = useState<'0' | '1' | '2' | 'lain'>('lain');
  const [dateText, setDateText] = useState(() => {
    if (!sale.dueAt) return '';
    const d = new Date(sale.dueAt);
    return `${String(d.getDate()).padStart(2, '0')}-${String(d.getMonth() + 1).padStart(2, '0')}-${d.getFullYear()}`;
  });
  const [timeText, setTimeText] = useState(sale.dueTime || '');
  const [note, setNote] = useState(sale.deliveryNote || '');
  return (
    <Sheet title={`Ubah Jadwal: ${sale.customerName || sale.invoiceNumber}`} onClose={onClose}>
      <A11yChoice<'0' | '1' | '2' | 'lain'>
        label="Diambil atau dikirim"
        horizontal
        value={choice}
        onChange={setChoice}
        options={[
          { value: '0', label: 'Hari ini' },
          { value: '1', label: 'Besok' },
          { value: '2', label: 'Lusa' },
          { value: 'lain', label: 'Tanggal lain' },
        ]}
      />
      {choice === 'lain' ? <A11yField label="Tanggal ambil atau kirim" placeholder="Misal: 06-12-2026" value={dateText} onChangeText={setDateText} /> : null}
      <A11yField label="Jam (boleh kosong)" placeholder="Misal: 14.00" keyboardType="numbers-and-punctuation" value={timeText} onChangeText={setTimeText} />
      <A11yField label="Alamat kirim atau catatan (boleh kosong)" value={note} onChangeText={setNote} />
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
        <A11yButton variant="outline" label="Batal" onPress={onClose} style={{ flex: 1 }} />
        <A11yButton
          label="Simpan Jadwal"
          onPress={() => {
            const dueAt = choice === 'lain' ? parseDayInput(dateText) : dueDateFromToday(Number(choice));
            if (!dueAt) {
              notify('Tanggal belum sesuai. Tulis seperti 06-12-2026.', 'error');
              return;
            }
            if (timeText.trim() && !cleanDueTime(timeText)) {
              notify('Jam belum sesuai. Tulis seperti 14.00.', 'error');
              return;
            }
            onSave({ dueAt, dueTime: cleanDueTime(timeText) || undefined, deliveryNote: note });
          }}
          style={{ flex: 1 }}
        />
      </View>
    </Sheet>
  );
};

const CancelForm: React.FC<{ sale: SaleTransaction; onClose: () => void; onCancel: (reason: string) => void }> = ({ sale, onClose, onCancel }) => {
  const [reason, setReason] = useState('');
  const [err, setErr] = useState('');
  return (
    <Sheet title={`Batalkan Pesanan: ${sale.customerName || sale.invoiceNumber}`} onClose={onClose}>
      <A11yText style={{ marginBottom: 8 }}>
        Pesanan tetap tersimpan dengan tanda batal. {sale.amountPaid > 0 ? `Uang ${formatRp(sale.amountPaid)} yang sudah masuk dicatat dikembalikan dari dompet yang sama.` : ''}
      </A11yText>
      <A11yField label="Alasan pembatalan" value={reason} error={err} onChangeText={(v) => { setReason(v); setErr(''); }} />
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
        <A11yButton variant="outline" label="Tidak Jadi" onPress={onClose} style={{ flex: 1 }} />
        <A11yButton
          variant="danger"
          label="Batalkan Pesanan"
          onPress={() => {
            if (!reason.trim()) {
              setErr('Isi alasan pembatalan');
              notify('Isi alasan pembatalan', 'error');
              return;
            }
            onCancel(reason);
          }}
          style={{ flex: 1 }}
        />
      </View>
    </Sheet>
  );
};
