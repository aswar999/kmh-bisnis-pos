import React, { useCallback, useState } from 'react';
import { Modal, ScrollView, StyleSheet, View } from 'react-native';
import {
  A11ySheetBackdrop,
  A11yButton,
  A11yCard,
  A11yField,
  A11yText,
  useAccessibleTheme,
} from './A11yPrimitives';
import {
  buildDiagnostics,
  describeDiagnostics,
  LIMITS,
  NewTicketInput,
  SupportApiError,
  TicketDetail,
  TicketDiagnostics,
  TicketOptions,
  TicketSummary,
  validateNewTicket,
} from '../utils/supportTicket';
import {
  collectReportContext,
  createTicket,
  fetchTicket,
  fetchTicketOptions,
  fetchTickets,
  isSupportEnabled,
  rateTicket,
  replyTicket,
} from '../services/supportApi';
import { clearRecentErrors, getRecentErrors } from '../services/errorLog';
import { notify, triggerHaptic } from '../services/a11yFeedback';
import { formatWaktuSingkat } from '../utils/formatters';

type View_ = 'list' | 'new' | 'detail';

const errText = (e: unknown) =>
  e instanceof SupportApiError ? e.message : 'Terjadi kesalahan. Coba lagi sebentar lagi.';

/**
 * Tiket Bantuan (konsep sama dengan infiApp): daftar tiket saya, buat tiket,
 * percakapan dengan tim, balas, dan beri nilai setelah tiket ditutup.
 * Info teknis & catatan error ikut terlampir otomatis setelah diperiksa pengguna.
 */
export const SupportTicketsSheet: React.FC<{
  visible: boolean;
  onClose: () => void;
  /** Langsung ke form tiket baru, mis. dari layar error */
  startNew?: boolean;
  initialCategory?: string;
}> = ({ visible, onClose, startNew, initialCategory }) => {
  const { palette } = useAccessibleTheme();
  const enabled = isSupportEnabled();

  const [view, setView] = useState<View_>('list');
  const [items, setItems] = useState<TicketSummary[] | null>(null);
  const [incident, setIncident] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState(false);

  // Form tiket baru
  const [opts, setOpts] = useState<TicketOptions | null>(null);
  const [category, setCategory] = useState('');
  const [itemId, setItemId] = useState<number | null>(null);
  const [priority, setPriority] = useState('medium');
  const [title, setTitle] = useState('');
  const [fieldErr, setFieldErr] = useState<Record<string, string | undefined>>({});
  const [description, setDescription] = useState('');
  const [contact, setContact] = useState('');
  const [oath, setOath] = useState(false);
  const [errorCount, setErrorCount] = useState(0);
  const [includeErrors, setIncludeErrors] = useState(true);
  const [review, setReview] = useState<{ input: NewTicketInput; diag: TicketDiagnostics } | null>(null);

  // Detail tiket
  const [ticket, setTicket] = useState<TicketDetail | null>(null);
  const [reply, setReply] = useState('');
  const [rating, setRating] = useState(5);
  const [feedback, setFeedback] = useState('');

  const loadList = useCallback(async () => {
    setError('');
    try {
      const d = await fetchTickets();
      setItems(d.items);
      setIncident(d.incident);
    } catch (e) {
      setError(errText(e));
    }
  }, []);

  const openNew = useCallback(
    async (cat?: string) => {
      setView('new');
      setError('');
      setInfo('');
      setReview(null);
      setCategory(cat || '');
      setItemId(null);
      setPriority(cat === 'aplikasi_macet' ? 'high' : 'medium');
      setOath(false);
      getRecentErrors().then((l) => setErrorCount(l.length));
      try {
        const o = await fetchTicketOptions();
        setOpts(o);
        setIncident(o.incident);
      } catch (e) {
        setError(errText(e));
      }
    },
    []
  );

  const openDetail = useCallback(async (id: number) => {
    setView('detail');
    setTicket(null);
    setError('');
    setInfo('');
    setReply('');
    try {
      const t = await fetchTicket(id);
      setTicket(t);
      if (t.rating) setRating(t.rating);
      setFeedback(t.rating_feedback || '');
    } catch (e) {
      setError(errText(e));
    }
  }, []);

  // Siapkan isi setiap kali lembar dibuka
  const [openedFor, setOpenedFor] = useState(false);
  if (visible !== openedFor) {
    setOpenedFor(visible);
    if (visible) {
      setError('');
      setInfo('');
      setItems(null);
      if (enabled) {
        if (startNew) void openNew(initialCategory);
        else {
          setView('list');
          void loadList();
        }
      }
    }
  }

  const backToList = () => {
    setView('list');
    setInfo('');
    void loadList();
  };

  const prepareReview = async () => {
    const cat = opts?.categories.find((c) => c.value === category);
    const it = cat?.items.find((x) => x.id === itemId);
    const input: NewTicketInput = {
      title: title.trim(),
      category,
      item_id: it?.id,
      item_name: it?.name,
      priority,
      description: description.trim(),
      oath,
      contact: contact.trim().slice(0, LIMITS.contact) || undefined,
    };
    const invalid = validateNewTicket(input);
    if (invalid) {
      setError(invalid.message);
      setFieldErr({ [invalid.field]: invalid.message });
      notify(invalid.message, 'error');
      return;
    }
    const [context, errors] = await Promise.all([collectReportContext(), getRecentErrors()]);
    const diag = buildDiagnostics(context, errors, includeErrors);
    setError('');
    setReview({ input: { ...input, diagnostics: diag }, diag });
    setFieldErr({});
    notify('Periksa isi tiket, lalu tekan Kirim Tiket', 'info');
  };

  const submit = async () => {
    if (!review) return;
    setBusy(true);
    setError('');
    try {
      const r = await createTicket(review.input);
      if (review.diag.errors.length > 0) await clearRecentErrors();
      triggerHaptic('success', true);
      notify(r.message, 'success', 'sent');
      setTitle('');
      setDescription('');
      setContact('');
      setReview(null);
      await openDetail(r.id);
      setInfo(r.message);
    } catch (e) {
      setError(errText(e));
      notify(errText(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  const post = async (fn: () => Promise<{ message: string }>, after: () => void) => {
    if (!ticket) return;
    setBusy(true);
    setError('');
    setInfo('');
    try {
      const r = await fn();
      notify(r.message, 'success', 'sent');
      after();
      const fresh = await fetchTicket(ticket.id);
      setTicket(fresh);
      setInfo(r.message);
    } catch (e) {
      setError(errText(e));
      notify(errText(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  const heading =
    view === 'new' ? 'Buat Tiket Baru' : view === 'detail' && ticket ? `Tiket #${ticket.id}` : 'Tiket Bantuan';

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={view === 'list' ? onClose : backToList}>
      <A11ySheetBackdrop style={{ backgroundColor: palette.bgPage, justifyContent: 'flex-start' }}>
        <ScrollView
          accessibilityViewIsModal={true}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ padding: 16, paddingBottom: 48 }}
        >
          <View style={[styles.rowBetween, { marginBottom: 12 }]}>
            <A11yText variant="title" isHeader style={{ flex: 1, marginRight: 8 }}>
              {heading}
            </A11yText>
            {view !== 'list' && enabled ? (
              <A11yButton compact variant="outline" label="Kembali" onPress={backToList} style={{ marginRight: 8 }} />
            ) : null}
            <A11yButton compact variant="outline" label="Tutup" onPress={onClose} />
          </View>

          {!enabled ? (
            <A11yCard style={{ backgroundColor: palette.bgElevated }}>
              <A11yText variant="body">
                Layanan bantuan belum diaktifkan oleh pengurus aplikasi. Untuk sementara, sampaikan
                masalahnya langsung ke pengurus.
              </A11yText>
            </A11yCard>
          ) : null}

          {info ? (
            <A11yCard style={{ backgroundColor: palette.successBg, borderColor: palette.successBorder }}>
              <A11yText variant="body" color={palette.successText}>
                {info}
              </A11yText>
            </A11yCard>
          ) : null}
          {error ? (
            <A11yCard style={{ backgroundColor: palette.dangerBg, borderColor: palette.dangerBorder }}>
              <A11yText variant="body" color={palette.dangerText}>
                {error}
              </A11yText>
            </A11yCard>
          ) : null}

          {/* ========== DAFTAR TIKET ========== */}
          {enabled && view === 'list' ? (
            <>
              <A11yText variant="body" color={palette.textSecondary} style={{ marginBottom: 10 }}>
                Laporkan masalah atau minta bantuan. Balasan tim muncul di sini.
              </A11yText>
              {incident ? (
                <A11yCard style={{ backgroundColor: palette.bgElevated }}>
                  <A11yText variant="body">
                    Sedang ada gangguan besar dan tim sedang menanganinya, jadi tiket baru ditutup
                    sementara.
                  </A11yText>
                </A11yCard>
              ) : (
                <A11yButton label="Buat Tiket Baru" onPress={() => openNew()} style={{ marginBottom: 12 }} />
              )}
              {items === null && !error ? (
                <A11yText variant="body" color={palette.textSecondary}>
                  Memuat tiket...
                </A11yText>
              ) : null}
              {items?.length === 0 ? (
                <A11yText variant="body" color={palette.textSecondary}>
                  Anda belum punya tiket.
                </A11yText>
              ) : null}
              {items?.map((tk) => (
                <A11yButton
                  key={tk.id}
                  variant="outline"
                  label={`#${tk.id} ${tk.title}`}
                  accessibilityLabel={[
                    `Tiket ${tk.id}, ${tk.title}`,
                    tk.has_new_reply ? 'ada balasan baru' : '',
                    tk.status_label,
                    tk.category_label,
                    tk.priority_label,
                    formatWaktuSingkat(tk.updated_at || tk.created_at || ''),
                  ]
                    .filter(Boolean)
                    .join(', ')}
                  onPress={() => openDetail(tk.id)}
                  style={{ marginBottom: 8 }}
                />
              ))}
            </>
          ) : null}

          {/* ========== TIKET BARU ========== */}
          {enabled && view === 'new' && !review ? (
            opts === null && !error ? (
              <A11yText variant="body" color={palette.textSecondary}>
                Memuat pilihan...
              </A11yText>
            ) : opts && opts.incident ? (
              <A11yText variant="body">
                Sedang ada gangguan besar dan tim sedang menanganinya, jadi tiket baru ditutup sementara.
              </A11yText>
            ) : opts ? (
              <>
                <A11yText variant="body" bold style={{ marginBottom: 6 }}>
                  Kategori
                </A11yText>
                <View style={styles.wrapRow}>
                  {opts.categories.map((c) => (
                    <A11yButton
                      key={c.value}
                      compact
                      variant="secondary"
                      role="radio"
                      selected={category === c.value}
                      label={c.label}
                      onPress={() => {
                        setCategory(c.value);
                        setItemId(null);
                      }}
                      style={{ marginRight: 8, marginBottom: 8 }}
                    />
                  ))}
                </View>

                {(opts.categories.find((c) => c.value === category)?.items.length || 0) > 0 ? (
                  <>
                    <A11yText variant="body" bold style={{ marginBottom: 6 }}>
                      Bagian yang bermasalah
                    </A11yText>
                    <View style={styles.wrapRow}>
                      {opts.categories
                        .find((c) => c.value === category)
                        ?.items.map((it) => (
                          <A11yButton
                            key={it.id}
                            compact
                            variant="outline"
                            role="radio"
                            selected={itemId === it.id}
                            label={it.name}
                            onPress={() => setItemId(it.id)}
                            style={{ marginRight: 8, marginBottom: 8 }}
                          />
                        ))}
                    </View>
                  </>
                ) : null}

                <A11yText variant="body" bold style={{ marginBottom: 6 }}>
                  Prioritas
                </A11yText>
                <View style={styles.wrapRow}>
                  {opts.priorities.map((p) => (
                    <A11yButton
                      key={p.value}
                      compact
                      variant="outline"
                      role="radio"
                      selected={priority === p.value}
                      label={p.label}
                      accessibilityLabel={`Prioritas ${p.label}`}
                      onPress={() => setPriority(p.value)}
                      style={{ marginRight: 8, marginBottom: 8 }}
                    />
                  ))}
                </View>

                <A11yField
                  label="Judul"
                  placeholder="mis. Aplikasi tertutup saat bayar"
                  value={title}
                  error={fieldErr.title}
                  onChangeText={setTitle}
                  maxLength={LIMITS.title}
                />
                <A11yField
                  label="Penjelasan"
                  helperText="Ceritakan apa yang terjadi dan langkah sebelum masalah muncul. Paling sedikit 10 karakter."
                  multiline
                  value={description}
                  error={fieldErr.description}
                  onChangeText={setDescription}
                  maxLength={LIMITS.description}
                />
                <A11yField
                  label="Kontak yang bisa dihubungi (tidak wajib)"
                  placeholder="nomor WhatsApp atau email"
                  value={contact}
                  onChangeText={setContact}
                  maxLength={LIMITS.contact}
                />

                {errorCount > 0 ? (
                  <View style={styles.wrapRow}>
                    <A11yButton
                      compact
                      variant="outline"
                      role="switch"
                      selected={includeErrors}
                      accessibilityLabel={`Lampirkan ${errorCount} catatan error`}
                      label={`Lampirkan ${errorCount} catatan error: ${includeErrors ? 'ya' : 'tidak'}`}
                      onPress={() => setIncludeErrors((v) => !v)}
                    />
                  </View>
                ) : null}

                <A11yText variant="body" bold style={{ marginBottom: 6 }}>
                  Pernyataan
                </A11yText>
                <A11yButton
                  variant="outline"
                  role="checkbox"
                  selected={oath}
                  accessibilityLabel={opts.oath}
                  label={`${oath ? 'Dicentang' : 'Belum dicentang'}: ${opts.oath}`}
                  onPress={() => setOath((v) => !v)}
                  style={{ marginBottom: 12 }}
                />

                <A11yButton label="Lanjut, Periksa Isi Tiket" onPress={prepareReview} />
              </>
            ) : null
          ) : null}

          {/* ========== PERIKSA SEBELUM KIRIM ========== */}
          {enabled && view === 'new' && review ? (
            <>
              <A11yCard>
                <A11yText variant="subheading" isHeader style={{ marginBottom: 6 }}>
                  {review.input.title}
                </A11yText>
                <A11yText variant="body" style={{ marginBottom: 8 }}>
                  {review.input.description}
                </A11yText>
                <A11yText variant="body" bold style={{ marginBottom: 4 }}>
                  Info teknis yang ikut terkirim
                </A11yText>
                <A11yText variant="caption">{describeDiagnostics(review.diag)}</A11yText>
              </A11yCard>
              <A11yText variant="caption" color={palette.textSecondary} style={{ marginBottom: 12 }}>
                Data usaha seperti penjualan, pelanggan, dan saldo tidak ikut terkirim.
              </A11yText>
              <View style={styles.rowBetween}>
                <A11yButton
                  variant="outline"
                  label="Ubah Lagi"
                  onPress={() => setReview(null)}
                  style={{ flex: 1, marginRight: 8 }}
                />
                <A11yButton
                  label={busy ? 'Mengirim...' : 'Kirim Tiket'}
                  disabled={busy}
                  onPress={submit}
                  style={{ flex: 1 }}
                />
              </View>
            </>
          ) : null}

          {/* ========== DETAIL & PERCAKAPAN ========== */}
          {enabled && view === 'detail' ? (
            !ticket ? (
              !error ? (
                <A11yText variant="body" color={palette.textSecondary}>
                  Memuat tiket...
                </A11yText>
              ) : null
            ) : (
              <>
                <A11yText variant="section" isHeader style={{ marginBottom: 4 }}>
                  {ticket.title}
                </A11yText>
                <A11yText variant="caption" color={palette.textSecondary} style={{ marginBottom: 8 }}>
                  {[
                    ticket.status_label,
                    ticket.category_label,
                    ticket.item_name,
                    ticket.priority_label,
                    formatWaktuSingkat(ticket.created_at || ''),
                  ]
                    .filter(Boolean)
                    .join(', ')}
                </A11yText>
                {ticket.description.split(/\n{2,}/).map((p, i) => (
                  <A11yText key={i} variant="body" style={{ marginBottom: 6 }}>
                    {p.trim()}
                  </A11yText>
                ))}

                <A11yText variant="section" isHeader style={{ marginTop: 12, marginBottom: 8 }}>
                  Percakapan ({ticket.replies.length})
                </A11yText>
                {ticket.replies.length === 0 ? (
                  <A11yText variant="body" color={palette.textSecondary} style={{ marginBottom: 8 }}>
                    Belum ada balasan. Tim akan membalas secepatnya.
                  </A11yText>
                ) : null}
                {ticket.replies.map((r) => {
                  const who = r.is_staff ? `Tim (${r.author})` : 'Anda';
                  return (
                    <A11yCard
                      key={r.id}
                      style={{ borderLeftWidth: 4, borderLeftColor: r.is_staff ? palette.primary : palette.border }}
                    >
                      <A11yText
                        variant="body"
                        bold
                        accessibilityLabel={`${who}, ${formatWaktuSingkat(r.created_at || '')}. ${r.message}`}
                      >
                        {who}
                      </A11yText>
                      <A11yText variant="caption" color={palette.textSecondary}>
                        {formatWaktuSingkat(r.created_at || '')}
                      </A11yText>
                      <A11yText variant="body">{r.message}</A11yText>
                    </A11yCard>
                  );
                })}

                {ticket.can_reply ? (
                  <>
                    <A11yField
                      label="Tulis balasan"
                      multiline
                      value={reply}
                      onChangeText={setReply}
                      maxLength={LIMITS.reply}
                    />
                    <A11yButton
                      label={busy ? 'Mengirim...' : 'Kirim Balasan'}
                      disabled={busy || !reply.trim()}
                      onPress={() => post(() => replyTicket(ticket.id, reply.trim()), () => setReply(''))}
                    />
                  </>
                ) : (
                  <A11yText variant="body" color={palette.textSecondary} style={{ marginBottom: 8 }}>
                    Tiket ini sudah ditutup. Buat tiket baru bila masalahnya muncul lagi.
                  </A11yText>
                )}

                {ticket.can_rate ? (
                  <>
                    <A11yText variant="section" isHeader style={{ marginTop: 12, marginBottom: 6 }}>
                      Nilai Bantuan Kami
                    </A11yText>
                    {ticket.rating ? (
                      <A11yText variant="body" style={{ marginBottom: 6 }}>
                        Nilai Anda: {ticket.rating} dari 5. Anda bisa mengubahnya.
                      </A11yText>
                    ) : null}
                    <View style={styles.wrapRow}>
                      {[1, 2, 3, 4, 5].map((n) => (
                        <A11yButton
                          key={n}
                          compact
                          variant="outline"
                          role="radio"
                          selected={rating === n}
                          label={String(n)}
                          accessibilityLabel={`Nilai ${n} dari 5`}
                          onPress={() => setRating(n)}
                          style={{ marginRight: 8, marginBottom: 8 }}
                        />
                      ))}
                    </View>
                    <A11yText variant="caption" color={palette.textSecondary} style={{ marginBottom: 8 }}>
                      1 sangat buruk, 5 sangat baik.
                    </A11yText>
                    <A11yField
                      label="Masukan (tidak wajib)"
                      multiline
                      value={feedback}
                      onChangeText={setFeedback}
                      maxLength={LIMITS.feedback}
                    />
                    <A11yButton
                      variant="secondary"
                      label="Kirim Penilaian"
                      disabled={busy}
                      onPress={() => post(() => rateTicket(ticket.id, rating, feedback.trim()), () => {})}
                    />
                  </>
                ) : null}
              </>
            )
          ) : null}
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
    marginBottom: 8,
  },
});
