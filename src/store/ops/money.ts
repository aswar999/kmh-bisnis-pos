import { CashCategory, CashFlowActivity, CashLedgerEntry, KmhAppState } from '../../types/models';
import { actorName } from '../../utils/defaults';
import { splitByUnit } from '../../utils/ledgerOps';
import { isExpenseCategory } from '../../utils/report';
import { OpCtx } from './types';

export interface ManualCashPayload {
  direction: 'in' | 'out';
  activity: CashFlowActivity;
  category: CashCategory;
  unitId: string;
  walletId: string;
  amount: number;
  description: string;
  recordedBy: string;
  /** Pembelian alat: masa manfaat (bulan). */
  usefulLifeMonths?: number;
  /** Biaya dibayar di muka (mis. sewa setahun): dibebankan rata per bulan. */
  coversMonths?: number;
  /** Biaya sekali bayar: tidak dihitung sebagai biaya bulanan di Hitung Biaya Lain. */
  oneOff?: boolean;
  /** Biaya untuk acara tertentu. */
  eventName?: string;
  /** Foto bukti transaksi. */
  attachments?: string[];
  /** Tanggal kejadian bila dicatat mundur (ISO); kosong = sekarang. */
  occurredAt?: string;
  /** Biaya belum dibayar: dicatat sebagai utang, bukan uang keluar. */
  unpaid?: { creditorName: string };
}

/**
 * Catat uang masuk atau keluar di luar Kasir. Pembelian alat menjadi aset yang disusutkan,
 * biaya yang belum dibayar menjadi utang, dan tanggal mundur menyimpan waktu pencatatan asli.
 */
export function applyManualCashEntry(prev: KmhAppState, params: ManualCashPayload, ctx: OpCtx): KmhAppState {
  const cleanAmount = Math.max(0, Math.round(params.amount || 0));
  if (cleanAmount <= 0) return prev;
  const recordedNow = ctx.nowIso;
  // Tanggal kejadian tidak boleh di masa depan. Bila diisi mundur, waktu pencatatan disimpan juga.
  const backdated = params.occurredAt && params.occurredAt < recordedNow ? params.occurredAt : undefined;
  const nowIso = backdated || recordedNow;
  const { usefulLifeMonths, occurredAt: _occurredAt, unpaid, ...entryParams } = params;
  const isAssetPurchase = params.direction === 'out' && params.category === 'pembelian_alat_aset';
  // Hanya biaya usaha yang bisa dicatat sebagai utang biaya; selain itu tidak ada biaya
  // yang menjadi pasangan utangnya, sehingga neraca tidak seimbang.
  if (unpaid && params.direction === 'out' && params.activity === 'operasi' && !isAssetPurchase && isExpenseCategory(params.category)) {
    return {
      ...prev,
      payables: [
        {
          id: ctx.makeId('pay'),
          createdAt: nowIso,
          creditorName: unpaid.creditorName.trim() || 'Penjual',
          unitId: params.unitId,
          description: params.description,
          totalAmount: cleanAmount,
          paidAmount: 0,
          status: 'belum_lunas',
          expense: {
            activity: params.activity,
            category: params.category,
            eventName: params.eventName,
            oneOff: params.oneOff,
            attachments: params.attachments,
            coversMonths: params.coversMonths,
          },
          recordedBy: params.recordedBy,
          recordedAt: backdated ? recordedNow : undefined,
        },
        ...prev.payables,
      ],
    };
  }
  const ledgerId = ctx.makeId('led');
  return {
    ...prev,
    // Pembelian alat dicatat sebagai aset tetap yang disusutkan, bukan beban sekaligus.
    fixedAssets: isAssetPurchase
      ? [
          ...(prev.fixedAssets || []),
          {
            id: ctx.makeId('ast'),
            name: params.description,
            unitId: params.unitId,
            purchasedAt: nowIso,
            cost: cleanAmount,
            usefulLifeMonths: Math.max(0, Math.round(usefulLifeMonths ?? 48)),
            ledgerEntryId: ledgerId,
          },
        ]
      : prev.fixedAssets,
    cashLedger: [
      {
        id: ledgerId,
        createdAt: nowIso,
        ...entryParams,
        amount: cleanAmount,
        recordedAt: backdated ? recordedNow : undefined,
        syncedToSheets: false,
      },
      ...prev.cashLedger,
    ],
  };
}

/** Menambah atau mengganti foto bukti pada catatan uang yang sudah ada. */
export function applyEntryAttachments(prev: KmhAppState, entryId: string, attachments: string[]): KmhAppState {
  return {
    ...prev,
    cashLedger: prev.cashLedger.map((c) => (c.id === entryId ? { ...c, attachments: attachments.length ? attachments : undefined } : c)),
  };
}

/** Pindah uang antardompet: dua catatan internal yang tidak dihitung sebagai pendapatan atau biaya. */
export function applyWalletTransfer(prev: KmhAppState, fromWalletId: string, toWalletId: string, amount: number, note: string, ctx: OpCtx): KmhAppState {
  const cleanAmount = Math.max(0, Math.round(amount || 0));
  if (!fromWalletId || !toWalletId || fromWalletId === toWalletId || cleanAmount <= 0) return prev;
  const fromName = prev.wallets.find((w) => w.id === fromWalletId)?.name || fromWalletId;
  const toName = prev.wallets.find((w) => w.id === toWalletId)?.name || toWalletId;
  const desc = note.trim() || `Mutasi dompet ${fromName} ke ${toName}`;
  return {
    ...prev,
    cashLedger: [
      {
        id: ctx.makeId('led-in'),
        createdAt: ctx.nowIso,
        direction: 'in',
        activity: 'operasi',
        category: 'transfer_antar_dompet',
        unitId: 'all',
        walletId: toWalletId,
        amount: cleanAmount,
        description: desc,
        recordedBy: actorName(prev),
        isInternalTransfer: true,
      },
      {
        id: ctx.makeId('led-out'),
        createdAt: ctx.nowIso,
        direction: 'out',
        activity: 'operasi',
        category: 'transfer_antar_dompet',
        unitId: 'all',
        walletId: fromWalletId,
        amount: cleanAmount,
        description: desc,
        recordedBy: actorName(prev),
        isInternalTransfer: true,
      },
      ...prev.cashLedger,
    ],
  };
}

/** Pelunasan atau cicilan piutang pelanggan dari satu nota. */
export function applySettleReceivable(prev: KmhAppState, saleId: string, amount: number, walletId: string, ctx: OpCtx): KmhAppState {
  const target = prev.sales.find((s) => s.id === saleId);
  if (!target || target.remainingDebt <= 0) return prev;
  const pay = Math.min(target.remainingDebt, Math.max(0, Math.round(amount || 0)));
  if (pay <= 0) return prev;
  const nextRemaining = target.remainingDebt - pay;

  return {
    ...prev,
    sales: prev.sales.map((s) =>
      s.id !== saleId
        ? s
        : {
            ...s,
            amountPaid: s.amountPaid + pay,
            remainingDebt: nextRemaining,
            paymentStatus: nextRemaining === 0 ? 'lunas' : 'belum_lunas',
            installments: [
              ...s.installments,
              {
                id: ctx.makeId('inst'),
                paidAt: ctx.nowIso,
                amount: pay,
                walletId,
                note: nextRemaining === 0 ? 'Pelunasan PO / Piutang' : 'Cicilan Piutang',
              },
            ],
          }
    ),
    // Dipecah per unit seperti penjualannya, supaya arus kas per unit ikut benar.
    cashLedger: [
      ...splitByUnit(target.lines, pay).map(([unitId, share]) => ({
        id: ctx.makeId('led'),
        createdAt: ctx.nowIso,
        direction: 'in' as const,
        activity: 'operasi' as const,
        category: 'pelunasan_piutang' as const,
        unitId,
        walletId,
        amount: share,
        description: `Pelunasan Piutang Nota ${target.invoiceNumber} (${target.customerName || 'Pelanggan'})`,
        referenceId: target.id,
        recordedBy: actorName(prev),
      })),
      ...prev.cashLedger,
    ],
  };
}

/** Bayar utang ke pemasok, penitip, atau penjual (termasuk biaya yang belum dibayar). */
export function applySettlePayable(prev: KmhAppState, payableId: string, amount: number, walletId: string, ctx: OpCtx): KmhAppState {
  const target = prev.payables.find((p) => p.id === payableId);
  if (!target) return prev;
  const rem = Math.max(0, target.totalAmount - target.paidAmount);
  const pay = Math.min(rem, Math.max(0, Math.round(amount || 0)));
  if (pay <= 0) return prev;
  const nextPaid = target.paidAmount + pay;

  return {
    ...prev,
    payables: prev.payables.map((p) =>
      p.id !== payableId ? p : { ...p, paidAmount: nextPaid, status: nextPaid >= p.totalAmount ? 'lunas' : 'belum_lunas' }
    ),
    cashLedger: [
      {
        id: ctx.makeId('led'),
        createdAt: ctx.nowIso,
        direction: 'out',
        activity: 'operasi',
        category: 'pembayaran_utang_supplier',
        unitId: target.unitId,
        walletId,
        amount: pay,
        description: `Pembayaran utang/konsinyasi: ${target.creditorName}`,
        referenceId: target.id,
        recordedBy: actorName(prev),
      },
      ...prev.cashLedger,
    ],
  };
}

/** Pelunasan piutang dari saldo awal. */
export function applySettleOpeningReceivable(prev: KmhAppState, id: string, amount: number, walletId: string, ctx: OpCtx): KmhAppState {
  const target = (prev.openingReceivables || []).find((r) => r.id === id);
  if (!target) return prev;
  const pay = Math.min(Math.max(0, target.totalAmount - target.paidAmount), Math.max(0, Math.round(amount || 0)));
  if (pay <= 0) return prev;
  const paid = target.paidAmount + pay;
  return {
    ...prev,
    openingReceivables: (prev.openingReceivables || []).map((r) =>
      r.id !== id ? r : { ...r, paidAmount: paid, status: paid >= r.totalAmount ? 'lunas' : 'belum_lunas' }
    ),
    cashLedger: [
      {
        id: ctx.makeId('led'),
        createdAt: ctx.nowIso,
        direction: 'in',
        activity: 'operasi',
        category: 'pelunasan_piutang',
        unitId: 'all',
        walletId,
        amount: pay,
        description: `Pelunasan piutang lama ${target.customerName}`,
        referenceId: target.id,
        recordedBy: actorName(prev),
        syncedToSheets: false,
      },
      ...prev.cashLedger,
    ],
  };
}

/**
 * Pakai uang muka pelanggan dari saldo awal untuk memotong sisa tagihan satu nota. Uangnya sudah
 * masuk sebelum memakai PeKa, jadi tidak ada uang masuk baru: utang ke pelanggan berkurang dan
 * sisa tagihan nota berkurang sebesar yang sama.
 */
export function applyUseOpeningDeposit(prev: KmhAppState, depositId: string, saleId: string, ctx: OpCtx): KmhAppState {
  const dep = (prev.openingDeposits || []).find((d) => d.id === depositId);
  const sale = prev.sales.find((s) => s.id === saleId);
  if (!dep || !sale || sale.voidedAt || sale.remainingDebt <= 0) return prev;
  const use = Math.min(sale.remainingDebt, Math.max(0, dep.totalAmount - dep.usedAmount));
  if (use <= 0) return prev;
  const nextRemaining = sale.remainingDebt - use;
  return {
    ...prev,
    openingDeposits: (prev.openingDeposits || []).map((d) => (d.id !== depositId ? d : { ...d, usedAmount: d.usedAmount + use })),
    sales: prev.sales.map((s) =>
      s.id !== saleId
        ? s
        : {
            ...s,
            amountPaid: s.amountPaid + use,
            remainingDebt: nextRemaining,
            paymentStatus: nextRemaining === 0 ? 'lunas' : 'belum_lunas',
            installments: [
              ...s.installments,
              { id: ctx.makeId('inst'), paidAt: ctx.nowIso, amount: use, walletId: '', note: `Dari uang muka ${dep.customerName} sebelum memakai PeKa` },
            ],
          }
    ),
  };
}

/** Pencairan bagi hasil acara: satu uang keluar per orang. */
export function applyEventPayout(
  prev: KmhAppState,
  eventName: string,
  walletId: string,
  rows: { name: string; amount: number }[],
  recordedBy: string,
  ctx: OpCtx
): KmhAppState {
  const entries: CashLedgerEntry[] = rows
    .filter((r) => r.amount > 0)
    .map((r) => ({
      id: ctx.makeId('led'),
      createdAt: ctx.nowIso,
      direction: 'out',
      activity: 'operasi',
      category: 'bagi_hasil_acara',
      unitId: 'all',
      walletId,
      amount: Math.round(r.amount),
      description: `Bagi hasil acara ${eventName} untuk ${r.name}`,
      recordedBy,
      eventName,
      syncedToSheets: false,
    }));
  if (entries.length === 0) return prev;
  return { ...prev, cashLedger: [...entries, ...prev.cashLedger] };
}

/** Membatalkan pencairan bagi hasil acara: uangnya dicatat kembali ke dompet asal. */
export function applyCancelEventPayout(prev: KmhAppState, ledgerId: string, recordedBy: string, ctx: OpCtx): KmhAppState {
  const orig = prev.cashLedger.find((c) => c.id === ledgerId);
  if (!orig || orig.category !== 'bagi_hasil_acara' || orig.direction !== 'out') return prev;
  if (prev.cashLedger.some((c) => c.referenceId === ledgerId && c.direction === 'in')) return prev;
  const refund: CashLedgerEntry = {
    id: ctx.makeId('led'),
    createdAt: ctx.nowIso,
    direction: 'in',
    activity: 'operasi',
    category: 'bagi_hasil_acara',
    unitId: orig.unitId,
    walletId: orig.walletId,
    amount: orig.amount,
    description: `Batal: ${orig.description}`,
    referenceId: orig.id,
    recordedBy,
    eventName: orig.eventName,
    syncedToSheets: false,
  };
  return { ...prev, cashLedger: [refund, ...prev.cashLedger] };
}
