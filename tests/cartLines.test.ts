import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addOneToCart, keyOf, mergeTwin, removeOneFromCart, splitOneFromCart } from '../src/utils/cartLines';
import { applyStaffPricing } from '../src/utils/staffPricing';
import { CartLine, CatalogMenuItem } from '../src/types/models';

const base: CartLine = {
  lineKey: 'k1', catalogItemId: 'kop', sku: 'K', name: 'Kopsuren', shortSpokenName: 'Kopsuren', unitId: 'u', kind: 'racikan_resep',
  unitLabel: 'gelas', unitPrice: 18_000, effectiveUnitHpp: 6_000, hppKnown: true, quantity: 1, operatorSharePercent: 0,
};
const kurangGula = [{ group: 'Permintaan', name: 'Kurang gula', priceDelta: 0 }];

test('ketukan tambah masuk ke baris biasa, baris berpermintaan tidak tersentuh', () => {
  let cart = addOneToCart([], base);
  cart = addOneToCart(cart, { ...base, lineKey: 'k2' });
  assert.equal(cart.length, 1);
  assert.equal(cart[0].quantity, 2);
  // Pisahkan 1 lalu beri permintaan: dua baris, total tetap 2.
  const { cart: split, piece } = splitOneFromCart(cart, cart[0], 'k3');
  const withReq = split.map((l) => (keyOf(l) === keyOf(piece) ? { ...l, options: kurangGula } : l));
  assert.deepEqual(withReq.map((l) => [l.quantity, l.options?.[0]?.name || '']), [[1, ''], [1, 'Kurang gula']]);
  // Tambah lagi masuk ke baris biasa.
  const more = addOneToCart(withReq, { ...base, lineKey: 'k4' });
  assert.deepEqual(more.map((l) => l.quantity), [2, 1]);
  // Kurangi dari baris biasa dulu.
  const less = removeOneFromCart(removeOneFromCart(more, 'kop'), 'kop');
  assert.deepEqual(less.map((l) => [l.quantity, l.options?.length || 0]), [[1, 1]]);
});

test('baris yang diubah menjadi sama persis digabung lagi', () => {
  const cart: CartLine[] = [
    { ...base, lineKey: 'a', quantity: 2, options: kurangGula },
    { ...base, lineKey: 'b', quantity: 1 },
  ];
  const edited = cart.map((l) => (l.lineKey === 'b' ? { ...l, options: kurangGula } : l));
  const merged = mergeTwin(edited, 'b');
  assert.equal(merged.length, 1);
  assert.equal(merged[0].quantity, 3);
  // Beda catatan: tidak digabung.
  const differ = cart.map((l) => (l.lineKey === 'b' ? { ...l, options: kurangGula, note: 'panas' } : l));
  assert.equal(mergeTwin(differ, 'b').length, 2);
});

test('jatah gratis karyawan tidak terpakai dua kali bila produk ada di dua baris', () => {
  const item = { id: 'kop', staffFreePerShift: 1, staffPrice: 10_000 } as unknown as CatalogMenuItem;
  const r = applyStaffPricing(
    [
      { ...base, lineKey: 'a', quantity: 1 },
      { ...base, lineKey: 'b', quantity: 1, options: kurangGula },
    ],
    [item],
    new Map()
  );
  assert.equal(r.lines.filter((l) => l.staffFree).reduce((a, l) => a + l.quantity, 0), 1, 'hanya 1 gratis');
});

import { applyLineEdit } from '../src/utils/cartLines';

test('permintaan untuk sebagian: 6 dari 10 kurang gula, sisanya tetap biasa', () => {
  const cart: CartLine[] = [{ ...base, lineKey: 'a', quantity: 10 }];
  const out = applyLineEdit(cart, 'a', { ...cart[0], options: kurangGula }, 6, 'p');
  assert.deepEqual(out.map((l) => [l.quantity, l.options?.[0]?.name || 'biasa']), [[4, 'biasa'], [6, 'Kurang gula']]);
  // Sisa 4 kemudian juga diberi kurang gula: kembali satu baris berisi 10.
  const rest = out.find((l) => !l.options)!;
  const all = applyLineEdit(out, keyOf(rest), { ...rest, options: kurangGula }, 4, 'q');
  assert.deepEqual(all.map((l) => [l.quantity, l.options?.[0]?.name]), [[10, 'Kurang gula']]);
  // Untuk semua (angka sama dengan isi baris): tidak dipisah.
  const whole = applyLineEdit(cart, 'a', { ...cart[0], options: kurangGula }, 10, 'r');
  assert.equal(whole.length, 1);
  // Jumlah total juga diubah: 12 gelas, 6 kurang gula, 6 biasa.
  const grown = applyLineEdit(cart, 'a', { ...cart[0], quantity: 12, options: kurangGula }, 6, 's');
  assert.deepEqual(grown.map((l) => l.quantity), [6, 6]);
});
