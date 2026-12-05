import { CartLine } from '../types/models';

/**
 * Baris keranjang. Satu produk boleh punya beberapa baris, mis. 1 Kopsuren kurang gula dan 1 biasa.
 * Fungsi murni di sini dipakai Kasir dan diuji terpisah.
 */

let lineSeq = 0;
export const newLineKey = (itemId: string) => `${itemId}#${Date.now().toString(36)}${++lineSeq}`;
export const keyOf = (l: CartLine) => l.lineKey || l.catalogItemId;

/** Baris biasa: tanpa permintaan dan tanpa kemasan. Ketukan tambah masuk ke baris ini. */
export const isPlainLine = (l: CartLine) => !(l.options && l.options.length) && !l.packName;

const optionsKey = (l: CartLine) => (l.options || []).map((o) => `${o.group}:${o.name}`).sort().join('|');

/** Dua baris dengan pengaturan sama persis. Jatah gratis karyawan tidak pernah digabung. */
export const sameSetup = (a: CartLine, b: CartLine) =>
  a.catalogItemId === b.catalogItemId &&
  optionsKey(a) === optionsKey(b) &&
  (a.packName || '') === (b.packName || '') &&
  (a.note || '') === (b.note || '') &&
  (a.operatorId || '') === (b.operatorId || '') &&
  JSON.stringify(a.itemDiscount || null) === JSON.stringify(b.itemDiscount || null) &&
  !a.staffFree &&
  !b.staffFree;

/** Tambah 1 ke baris biasa terakhir produk ini, atau buat baris baru. */
export function addOneToCart(cart: CartLine[], fresh: CartLine): CartLine[] {
  const existing = [...cart].reverse().find((p) => p.catalogItemId === fresh.catalogItemId && isPlainLine(p));
  if (existing) return cart.map((p) => (keyOf(p) === keyOf(existing) ? { ...p, quantity: p.quantity + 1 } : p));
  return [...cart, fresh];
}

/** Kurangi 1: baris biasa terakhir, atau bila tidak ada, baris terakhir produk ini. */
export function removeOneFromCart(cart: CartLine[], itemId: string): CartLine[] {
  const lines = cart.filter((p) => p.catalogItemId === itemId);
  if (!lines.length) return cart;
  const target = [...lines].reverse().find(isPlainLine) || lines[lines.length - 1];
  return cart.flatMap((p) => (keyOf(p) !== keyOf(target) ? [p] : p.quantity - 1 <= 0 ? [] : [{ ...p, quantity: p.quantity - 1 }]));
}

/** Pisahkan 1 dari baris menjadi baris sendiri, tepat sesudahnya. */
export function splitOneFromCart(cart: CartLine[], line: CartLine, newKey: string): { cart: CartLine[]; piece: CartLine } {
  const piece: CartLine = { ...line, lineKey: newKey, quantity: 1 };
  if (line.quantity <= 1) return { cart, piece: line };
  return { cart: cart.flatMap((p) => (keyOf(p) !== keyOf(line) ? [p] : [{ ...p, quantity: p.quantity - 1 }, piece])), piece };
}

/** Sesudah baris diubah: bila sama persis dengan baris lain, keduanya digabung. */
export function mergeTwin(cart: CartLine[], editedKey: string): CartLine[] {
  const edited = cart.find((l) => keyOf(l) === editedKey);
  const twin = edited && cart.find((l) => keyOf(l) !== editedKey && sameSetup(l, edited));
  if (!edited || !twin) return cart;
  return cart
    .filter((l) => keyOf(l) !== editedKey)
    .map((l) => (keyOf(l) === keyOf(twin) ? { ...l, quantity: Math.round((l.quantity + edited.quantity) * 100) / 100 } : l));
}

/**
 * Simpan perubahan satu baris. Bila perubahan hanya untuk sebagian (mis. kurang gula untuk 6 dari
 * 10 gelas), sisanya tetap memakai pengaturan lama sebagai baris sendiri. Baris kembar digabung.
 */
export function applyLineEdit(cart: CartLine[], key: string, edited: CartLine, applyQty: number, partKey: string): CartLine[] {
  const old = cart.find((l) => keyOf(l) === key);
  if (!old) return cart;
  const total = edited.quantity;
  const n = Math.min(total, Math.max(0, applyQty));
  if (n <= 0 || n >= total) {
    return mergeTwin(
      cart.map((l) => (keyOf(l) === key ? { ...edited, lineKey: key } : l)),
      key
    );
  }
  const rest: CartLine = { ...old, lineKey: key, quantity: Math.round((total - n) * 100) / 100 };
  const part: CartLine = { ...edited, lineKey: partKey, quantity: n };
  const split = cart.flatMap((l) => (keyOf(l) === key ? [rest, part] : [l]));
  return mergeTwin(mergeTwin(split, partKey), key);
}
