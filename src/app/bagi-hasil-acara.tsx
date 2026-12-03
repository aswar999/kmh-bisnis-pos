import { useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, Share, View } from 'react-native';

import { A11yButton, A11yCard, A11yChoice, A11yField, A11yText, useAccessibleTheme } from '../components/A11yPrimitives';
import { TabScreen } from '../components/TabScreen';
import { WasteSheet } from '../components/WasteSheet';
import { useKmhStore } from '../context/KmhStoreContext';
import { confirmAction, notify } from '../services/a11yFeedback';
import {
  dailySales,
  parseDayInput,
  buildEventSummaryText,
  EventDraft,
  listPayouts,
  computeEventProfit,
  DEFAULT_EVENT_SETTINGS,
  EventMember,
  listEvents,
  recommendShares,
  WorkloadMethod,
} from '../utils/eventShare';
import { formatRp, formatRpLisan, formatWaktuSingkat, parseDecimalInput } from '../utils/formatters';
import { actorName, walletIdOfType } from '../utils/defaults';

interface MemberDraft {
  key: string;
  name: string;
  hours: string;
  roleId: string;
  items: string;
}

const formatDay = (key: string) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long' });
};

interface DraftSnapshot {
  eventName: string;
  method: WorkloadMethod;
  kasText: string;
  members: MemberDraft[];
}

/** Menyimpan isian tim yang belum dicatat; dikosongkan bila tim kosong. */
function persistDraft(cur: DraftSnapshot, save: (eventName: string, draft: EventDraft | null) => void) {
  if (!cur.eventName) return;
  save(
    cur.eventName,
    cur.members.length > 0
      ? {
          method: cur.method,
          kasPercent: parseDecimalInput(cur.kasText),
          members: cur.members.map(({ name, hours, roleId, items }) => ({ name, hours, roleId, items })),
        }
      : null
  );
}

let keySeq = 0;
const newKey = () => `m${++keySeq}`;

/**
 * Bagi Hasil Acara: menghitung laba satu acara (bazar, pernikahan) lalu menyarankan bagian
 * tiap anggota tim menurut beban kerja. Saran bisa diubah sebelum dicatat.
 */
export default function BagiHasilAcaraScreen() {
  const { state, updateEventShareSettings, recordEventPayout, saveEventDraft, cancelEventPayout, addPlannedEvent } = useKmhStore();
  const [newEventName, setNewEventName] = useState('');
  const [newEventStart, setNewEventStart] = useState('');
  const [newEventDays, setNewEventDays] = useState('');
  const [wasteOpen, setWasteOpen] = useState(false);
  const { palette } = useAccessibleTheme();
  const settings = state.eventShareSettings || DEFAULT_EVENT_SETTINGS;
  const events = useMemo(() => listEvents(state), [state]);
  const [eventName, setEventName] = useState(events[0] || '');
  const profit = useMemo(() => (eventName ? computeEventProfit(state, eventName) : null), [state, eventName]);

  const draftOf = (name: string): EventDraft | undefined => (name ? state.eventDrafts?.[name] : undefined);
  const initial = draftOf(events[0] || '');
  const [method, setMethod] = useState<WorkloadMethod>(initial?.method || 'jam');
  const [kasText, setKasText] = useState(String(initial?.kasPercent ?? settings.kasPercent));
  const [members, setMembers] = useState<MemberDraft[]>(() => (initial?.members || []).map((m) => ({ ...m, key: newKey() })));
  const days = useMemo(() => (eventName ? dailySales(state, eventName) : []), [state, eventName]);
  const payouts = useMemo(() => (eventName ? listPayouts(state, eventName) : []), [state, eventName]);

  // Isian tim disimpan saat pindah acara atau meninggalkan layar, supaya tidak hilang sebelum dicatat.
  const latest = useRef<DraftSnapshot>({ eventName, method, kasText, members });
  useEffect(() => {
    latest.current = { eventName, method, kasText, members };
  }, [eventName, method, kasText, members]);
  useEffect(() => () => persistDraft(latest.current, saveEventDraft), [saveEventDraft]);

  const switchEvent = (next: string) => {
    persistDraft({ eventName, method, kasText, members }, saveEventDraft);
    const d = draftOf(next);
    setEventName(next);
    setMethod(d?.method || 'jam');
    setKasText(String(d?.kasPercent ?? settings.kasPercent));
    setMembers((d?.members || []).map((m) => ({ ...m, key: newKey() })));
    setOverrides({});
  };
  const [overrides, setOverrides] = useState<Record<string, string>>({});
  const [walletId, setWalletId] = useState(() => walletIdOfType(state.wallets, 'tunai'));
  const [showRoles, setShowRoles] = useState(false);

  const kasPercent = Math.min(100, Math.max(0, parseDecimalInput(kasText)));
  const effectiveSettings = { ...settings, kasPercent };
  const parsedMembers: EventMember[] = members.map((m) => ({
    name: m.name,
    hours: parseDecimalInput(m.hours),
    roleId: m.roleId,
    itemsMade: parseDecimalInput(m.items),
  }));
  const rec = profit ? recommendShares(profit, parsedMembers, method, effectiveSettings) : null;
  const finalAmount = (i: number) => {
    const o = overrides[members[i]?.key];
    return o !== undefined ? parseDecimalInput(o) : rec?.rows[i]?.amount ?? 0;
  };
  const finalTotal = rec?.rows.reduce((a, _, i) => a + finalAmount(i), 0) ?? 0;

  const addMember = (name = '') => {
    setMembers((prev) => [...prev, { key: newKey(), name, hours: '', roleId: settings.roles[0]?.id || 'jaga', items: '' }]);
  };
  const updateMember = (key: string, patch: Partial<MemberDraft>) => {
    setMembers((prev) => prev.map((m) => (m.key === key ? { ...m, ...patch } : m)));
    setOverrides((o) => {
      const next = { ...o };
      delete next[key];
      return next;
    });
  };

  const saveRoles = (roles: typeof settings.roles) => updateEventShareSettings({ ...effectiveSettings, roles });

  const handlePayout = async () => {
    if (!rec || !profit || rec.rows.length === 0) return;
    if (finalTotal > rec.available) {
      notify(`Total pencairan ${formatRpLisan(finalTotal)} melebihi laba yang tersisa ${formatRpLisan(rec.available)}. Kurangi dulu.`, 'error');
      return;
    }
    const rows = rec.rows.map((r, i) => ({ name: r.name, amount: finalAmount(i) })).filter((r) => r.amount > 0);
    const wallet = state.wallets.find((w) => w.id === walletId)?.name || 'Tunai';
    const ok = await confirmAction(
      'Catat pencairan bagi hasil?',
      `${rows.map((r) => `${r.name} ${formatRp(r.amount)}`).join(', ')}. Total ${formatRp(finalTotal)} keluar dari ${wallet}. Sisa ${formatRp(rec.available - finalTotal)} tetap di kas usaha.`,
      'Catat Pencairan',
      false
    );
    if (!ok) return;
    updateEventShareSettings(effectiveSettings);
    recordEventPayout(eventName, walletId, rows, actorName(state));
    saveEventDraft(eventName, null);
    setMembers([]);
    setOverrides({});
    notify(`Bagi hasil acara ${eventName} dicatat, total ${formatRpLisan(finalTotal)}`, 'success', 'saved');
  };

  const shareSummary = async () => {
    if (!profit || !rec) return;
    const list = rec.rows.map((r, i) => ({ name: r.name, amount: finalAmount(i), reason: r.reason.split(', karena ')[1] ? `Karena ${r.reason.split(', karena ')[1]}` : undefined }));
    try {
      await Share.share({ message: buildEventSummaryText(eventName, profit, rec, kasPercent, list) });
    } catch {
      notify('Gagal membuka menu bagikan', 'error');
    }
  };

  const handleCancelPayout = async (id: string, name: string, amount: number) => {
    const ok = await confirmAction(
      'Batalkan pencairan?',
      `Pencairan untuk ${name} sebesar ${formatRp(amount)} dibatalkan dan uangnya dicatat kembali ke dompet asal. Catatan aslinya tetap tersimpan sebagai jejak.`,
      'Batalkan Pencairan'
    );
    if (!ok) return;
    cancelEventPayout(id, actorName(state));
    notify(`Pencairan untuk ${name} dibatalkan`, 'success');
  };

  const notAdded = state.operators.filter((o) => !members.some((m) => m.name.trim() === o.name));

  return (
    <TabScreen>
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 64 }} keyboardShouldPersistTaps="handled">
        <A11yText variant="section" isHeader style={{ marginBottom: 8 }}>
          Bagi hasil sesudah acara
        </A11yText>
        <A11yText style={{ marginBottom: 12 }}>
          Hitung laba satu acara, sisihkan untuk kas usaha, lalu lihat saran bagian tiap orang menurut beban kerjanya.
          Saran boleh diubah sebelum dicatat.
        </A11yText>

        <A11yCard style={{ backgroundColor: palette.bgElevated }}>
          <A11yText variant="subheading" isHeader style={{ marginBottom: 6 }}>
            Buat acara baru
          </A11yText>
          <A11yText variant="caption" color={palette.textSecondary} style={{ marginBottom: 8 }}>
            Buat sebelum hari H supaya biaya persiapan, misalnya sewa stand, bisa ditandai untuk acara ini di Buku Kas. Saat
            hari H, buka shift Kasir dan pilih nama acara ini.
          </A11yText>
          <A11yField label="Nama acara" placeholder="Misal: Bazar Ramadan 2027" value={newEventName} onChangeText={setNewEventName} />
          <A11yField
            label="Tanggal mulai (boleh kosong)"
            placeholder="Misal: 20-12-2026"
            helperText="Bila diisi, saat buka shift di tanggal acara, nama acara ini langsung disarankan."
            value={newEventStart}
            onChangeText={setNewEventStart}
          />
          <A11yField
            label="Berapa hari acaranya?"
            placeholder="Misal: 7 untuk bazar seminggu"
            keyboardType="number-pad"
            value={newEventDays}
            onChangeText={setNewEventDays}
          />
          <A11yButton
            variant="secondary"
            label="Buat Acara"
            onPress={() => {
              const name = newEventName.trim();
              if (!name) {
                notify('Isi nama acara dulu', 'error');
                return;
              }
              const start = newEventStart.trim() ? parseDayInput(newEventStart) : undefined;
              if (newEventStart.trim() && !start) {
                notify('Tanggal mulai belum sesuai. Tulis seperti 20-12-2026.', 'error');
                return;
              }
              const days = Math.max(1, Math.round(parseDecimalInput(newEventDays) || 1));
              const end = start ? new Date(new Date(start).getTime() + (days - 1) * 86400000).toISOString() : undefined;
              if (!addPlannedEvent(name, { kind: 'acara', date: start, endDate: end })) {
                notify(`Acara ${name} sudah ada. Pilih dari daftar.`, 'warning');
                return;
              }
              setNewEventName('');
              setNewEventStart('');
              setNewEventDays('');
              switchEvent(name);
              notify(`Acara ${name} dibuat`, 'success', 'saved');
            }}
          />
        </A11yCard>

        {events.length === 0 ? (
          <A11yText style={{ marginBottom: 12 }}>
            Belum ada acara. Buat acara di atas, atau buka shift di Kasir dengan nama acara.
          </A11yText>
        ) : (
          <A11yChoice<string>
            label="Pilih acara"
            value={eventName}
            onChange={switchEvent}
            options={events.map((e) => ({ value: e, label: e }))}
          />
        )}

        {profit ? (
          <A11yCard>
            <A11yText variant="subheading" isHeader style={{ marginBottom: 6 }}>
              Hasil acara {eventName}
            </A11yText>
            <A11yText>
              Penjualan bersih dari {profit.salesCount} nota: {formatRp(profit.netRevenue)}
            </A11yText>
            {days.length > 1
              ? days.map((d) => (
                  <A11yText key={d.day} variant="caption" color={palette.textSecondary}>
                    {formatDay(d.day)}: {formatRp(d.total)} dari {d.count} nota
                  </A11yText>
                ))
              : null}
            <A11yText>Modal barang terjual: {formatRp(profit.goodsCost)}</A11yText>
            {profit.operatorShare > 0 ? <A11yText>Bagi hasil per penjualan: {formatRp(profit.operatorShare)}</A11yText> : null}
            {profit.staffAllowance > 0 ? <A11yText>Jatah gratis karyawan: {formatRp(profit.staffAllowance)}</A11yText> : null}
            {profit.costs.map((c) => (
              <A11yText key={c.label}>
                {c.label}: {formatRp(c.amount)}
              </A11yText>
            ))}
            {profit.wasteCost > 0 ? <A11yText>Sisa barang rusak atau dibuang: {formatRp(profit.wasteCost)}</A11yText> : null}
            {profit.costs.length === 0 ? (
              <A11yText variant="caption" color={palette.textSecondary}>
                Belum ada biaya acara. Sewa stand, transport, atau perbaikan alat saat acara dicatat di Buku Kas dengan
                pilihan Untuk acara {eventName}.
              </A11yText>
            ) : null}
            <A11yText bold style={{ marginTop: 6 }}>
              {profit.profit >= 0 ? `Laba acara: ${formatRp(profit.profit)}` : `Rugi acara: ${formatRp(-profit.profit)}`}
            </A11yText>
            {profit.paidOut > 0 ? <A11yText>Sudah dicairkan sebelumnya: {formatRp(profit.paidOut)}</A11yText> : null}
            <A11yButton
              compact
              variant="outline"
              label="Catat Sisa Barang Rusak atau Dibuang"
              onPress={() => setWasteOpen(true)}
              style={{ marginTop: 8 }}
            />
          </A11yCard>
        ) : null}

        {profit && profit.profit > 0 && profit.profit > profit.paidOut ? (
          <>
            <A11yField
              label="Sisihkan untuk kas usaha (persen)"
              helperText="Dipakai untuk modal acara berikutnya dan menutup acara yang sepi. Umumnya 20 sampai 40 persen."
              keyboardType="number-pad"
              value={kasText}
              onChangeText={setKasText}
            />
            <A11yChoice<WorkloadMethod>
              label="Beban kerja diukur dari"
              value={method}
              onChange={setMethod}
              options={[
                { value: 'jam', label: 'Jam kerja dan peran' },
                { value: 'barang', label: 'Jumlah barang yang dibuat' },
                { value: 'gabungan', label: 'Gabungan, separuh dari jam dan peran, separuh dari barang' },
              ]}
            />

            <A11yText variant="subheading" isHeader style={{ marginBottom: 8 }}>
              Tim yang bekerja
            </A11yText>
            {members.map((m, i) => (
              <A11yCard key={m.key}>
                <A11yField label={`Nama anggota ${i + 1}`} value={m.name} onChangeText={(v) => updateMember(m.key, { name: v })} />
                {method !== 'barang' ? (
                  <>
                    <A11yField
                      label={`Jam kerja ${m.name || `anggota ${i + 1}`}`}
                      keyboardType="decimal-pad"
                      value={m.hours}
                      onChangeText={(v) => updateMember(m.key, { hours: v })}
                    />
                    <A11yChoice<string>
                      label={`Peran ${m.name || `anggota ${i + 1}`}`}
                      value={m.roleId}
                      onChange={(v) => updateMember(m.key, { roleId: v })}
                      options={settings.roles.map((r) => ({ value: r.id, label: `${r.label}, bobot ${String(r.weight).replace('.', ',')}` }))}
                    />
                  </>
                ) : null}
                {method !== 'jam' ? (
                  <A11yField
                    label={`Jumlah barang dibuat ${m.name || `anggota ${i + 1}`}`}
                    keyboardType="number-pad"
                    value={m.items}
                    onChangeText={(v) => updateMember(m.key, { items: v })}
                  />
                ) : null}
                <A11yButton
                  compact
                  variant="outline"
                  label={`Hapus ${m.name || `anggota ${i + 1}`} dari Tim`}
                  onPress={() => setMembers((prev) => prev.filter((x) => x.key !== m.key))}
                />
              </A11yCard>
            ))}
            {notAdded.map((o) => (
              <A11yButton
                key={o.id}
                compact
                variant="secondary"
                label={`Tambah ${o.name}`}
                onPress={() => addMember(o.name)}
                style={{ marginBottom: 8 }}
              />
            ))}
            <A11yButton variant="secondary" label="Tambah Anggota Lain" onPress={() => addMember()} style={{ marginBottom: 12 }} />

            <A11yButton
              compact
              variant="outline"
              role="switch"
              selected={showRoles}
              label={showRoles ? 'Sembunyikan Bobot Peran' : 'Atur Bobot Peran'}
              onPress={() => setShowRoles((v) => !v)}
              style={{ marginBottom: 12 }}
            />
            {showRoles ? (
              <A11yCard style={{ backgroundColor: palette.bgElevated }}>
                <A11yText variant="caption" color={palette.textSecondary} style={{ marginBottom: 8 }}>
                  Bobot menunjukkan berat pekerjaan per jam. Bobot 1,5 berarti satu jam pekerjaan ini dihitung satu setengah
                  kali satu jam jaga stand.
                </A11yText>
                {settings.roles.map((r) => (
                  <A11yField
                    key={r.id}
                    label={`Bobot ${r.label}`}
                    keyboardType="decimal-pad"
                    defaultValue={String(r.weight).replace('.', ',')}
                    onEndEditing={(e) => {
                      const w = parseDecimalInput(e.nativeEvent.text);
                      if (w > 0) saveRoles(settings.roles.map((x) => (x.id === r.id ? { ...x, weight: w } : x)));
                    }}
                  />
                ))}
              </A11yCard>
            ) : null}
          </>
        ) : null}

        {rec && (rec.message || rec.rows.length > 0) ? (
          <A11yCard style={{ borderColor: palette.primary, borderWidth: 2 }}>
            <A11yText variant="subheading" isHeader style={{ marginBottom: 6 }}>
              Saran pembagian
            </A11yText>
            {rec.message ? <A11yText>{rec.message}</A11yText> : null}
            {rec.rows.length > 0 ? (
              <>
                <A11yText style={{ marginBottom: 6 }}>
                  Laba yang bisa dibagi {formatRp(rec.available)}. Untuk kas usaha {kasPercent} persen. Bagian tim{' '}
                  {formatRp(rec.pool)}.
                </A11yText>
                {rec.rows.map((r, i) => (
                  <View key={members[i].key} style={{ marginBottom: 8 }}>
                    <A11yText>{r.reason}</A11yText>
                    <A11yField
                      label={`Jumlah dicairkan untuk ${r.name}`}
                      keyboardType="number-pad"
                      value={overrides[members[i].key] ?? String(r.amount)}
                      onChangeText={(v) => setOverrides((o) => ({ ...o, [members[i].key]: v }))}
                    />
                  </View>
                ))}
                <A11yText bold>
                  Total dicairkan {formatRp(finalTotal)}. Tetap di kas usaha {formatRp(Math.max(0, rec.available - finalTotal))}.
                </A11yText>
                <A11yChoice<string>
                  label="Dibayar dari"
                  value={walletId}
                  onChange={setWalletId}
                  horizontal
                  options={state.wallets.map((w) => ({ value: w.id, label: w.name }))}
                />
                <A11yButton label="Catat Pencairan" onPress={handlePayout} style={{ marginBottom: 8 }} />
              </>
            ) : null}
            {profit ? (
              <A11yButton
                variant="outline"
                label="Bagikan Ringkasan ke Tim"
                accessibilityHint="Membuka menu bagikan, misalnya WhatsApp, berisi laba acara dan bagian tiap orang"
                onPress={shareSummary}
              />
            ) : null}
          </A11yCard>
        ) : null}

        {payouts.length > 0 ? (
          <A11yCard>
            <A11yText variant="subheading" isHeader style={{ marginBottom: 6 }}>
              Riwayat pencairan acara {eventName}
            </A11yText>
            {payouts.map((p) =>
              p.cancelled ? (
                <A11yText key={p.id} style={{ marginBottom: 6 }}>
                  {p.name}, {formatRp(p.amount)}, {formatWaktuSingkat(p.createdAt)}, dibatalkan.
                </A11yText>
              ) : (
                <A11yButton
                  key={p.id}
                  compact
                  variant="outline"
                  label={`${p.name}, ${formatRp(p.amount)}, ${formatWaktuSingkat(p.createdAt)}`}
                  accessibilityHint="Ketuk dua kali untuk membatalkan pencairan ini"
                  onPress={() => handleCancelPayout(p.id, p.name, p.amount)}
                  style={{ marginBottom: 6 }}
                />
              )
            )}
          </A11yCard>
        ) : null}
      </ScrollView>
      <WasteSheet visible={wasteOpen} onClose={() => setWasteOpen(false)} eventName={eventName} />
    </TabScreen>
  );
}
