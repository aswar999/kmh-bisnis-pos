import { BusinessUnitType, DiscountShareBasis, KmhAppState, OverheadSettings, Promo } from '../../types/models';
import type { EventDraft, EventShareSettings } from '../../utils/eventShare';
import { OpCtx } from './types';

export function applyBusinessName(prev: KmhAppState, name: string): KmhAppState {
  return { ...prev, businessName: name };
}

export function applyEventShareSettings(prev: KmhAppState, next: EventShareSettings): KmhAppState {
  return { ...prev, eventShareSettings: next };
}

export function applyBusinessLocation(prev: KmhAppState, loc: { provinceId: string; area: 'kota' | 'desa' }): KmhAppState {
  return { ...prev, businessLocation: loc };
}

/** Jawaban halaman Hitung Biaya Lain, digabung dengan jawaban sebelumnya. */
export function applyOverheadSettings(prev: KmhAppState, patch: OverheadSettings): KmhAppState {
  const cur = prev.overheadSettings || {};
  return {
    ...prev,
    overheadSettings: { ...cur, ...patch, extraMonthly: { ...(cur.extraMonthly || {}), ...(patch.extraMonthly || {}) } },
  };
}

export interface PlannedEventPayload {
  name: string;
  kind?: 'acara' | 'lokasi';
  date?: string;
  endDate?: string;
}

/** Nama acara atau tempat sudah dipakai (di daftar acara atau di shift lama). */
export function placeNameTaken(state: KmhAppState, name: string): boolean {
  const clean = name.trim().toLowerCase();
  return (
    (state.events || []).some((e) => e.name.trim().toLowerCase() === clean) ||
    state.shifts.some((sh) => sh.eventName?.trim().toLowerCase() === clean)
  );
}

/** Buat acara atau tempat sebelum hari H. Nama kosong atau sudah dipakai tidak mengubah apa pun. */
export function applyPlannedEvent(prev: KmhAppState, p: PlannedEventPayload, ctx: OpCtx): KmhAppState {
  const clean = p.name.trim();
  if (!clean || placeNameTaken(prev, clean)) return prev;
  return {
    ...prev,
    events: [
      { id: ctx.makeId('evt'), name: clean, kind: p.kind || 'acara', date: p.date, endDate: p.endDate, createdAt: ctx.nowIso },
      ...(prev.events || []),
    ],
  };
}

export type PromoDraft = Omit<Promo, 'id' | 'createdAt'> & { id?: string };

/** Simpan promo baru (tanpa id) atau ubah promo yang ada. */
export function applySavePromo(prev: KmhAppState, p: PromoDraft, ctx: OpCtx): KmhAppState {
  const clean: Omit<Promo, 'id' | 'createdAt'> = {
    name: p.name.trim(),
    kind: p.kind,
    value: Math.max(0, p.value),
    itemIds: p.itemIds && p.itemIds.length ? p.itemIds : undefined,
    maxDiscount: p.kind === 'persen' && p.maxDiscount && p.maxDiscount > 0 ? Math.round(p.maxDiscount) : undefined,
    active: p.active,
  };
  const list = prev.promos || [];
  const promos = p.id
    ? list.map((x) => (x.id === p.id ? { ...x, ...clean } : x))
    : [...list, { ...clean, id: ctx.makeId('promo'), createdAt: ctx.nowIso }];
  return { ...prev, promos };
}

/** Hapus promo. Nota lama tetap menyimpan nama promonya. */
export function applyDeletePromo(prev: KmhAppState, id: string): KmhAppState {
  return { ...prev, promos: (prev.promos || []).filter((x) => x.id !== id) };
}

export function applyDiscountShareBasis(prev: KmhAppState, basis: DiscountShareBasis): KmhAppState {
  return { ...prev, discountShareBasis: basis };
}

/** Isian tim Bagi Hasil Acara yang belum dicatat. draft null = hapus. */
export function applyEventDraft(prev: KmhAppState, eventName: string, draft: EventDraft | null): KmhAppState {
  const next = { ...(prev.eventDrafts || {}) };
  if (draft) next[eventName] = draft;
  else delete next[eventName];
  return { ...prev, eventDrafts: next };
}

/** Tambah unit usaha dengan id yang sudah dibuat. */
export function applyAddBusinessUnit(prev: KmhAppState, name: string, type: BusinessUnitType, id: string): KmhAppState {
  const clean = name.trim() || 'Unit Baru';
  return {
    ...prev,
    units: [...prev.units, { id, code: clean.toUpperCase().slice(0, 12), name: clean, type, description: '', defaultSharePercent: 0 }],
  };
}

export function applyRenameBusinessUnit(prev: KmhAppState, unitId: string, name: string): KmhAppState {
  const clean = name.trim();
  if (!clean) return prev;
  return { ...prev, units: prev.units.map((u) => (u.id === unitId ? { ...u, name: clean, code: clean.toUpperCase().slice(0, 12) } : u)) };
}
