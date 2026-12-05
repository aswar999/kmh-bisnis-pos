import { test } from 'node:test';
import assert from 'node:assert/strict';
import { priceCart } from '../src/utils/cartPricing';
import { CartLine, CatalogMenuItem } from '../src/types/models';

const air = { id: 'air', name: 'Air mineral', unitLabel: 'botol', sellingPrice: 4_000, tierPrices: [{ minQty: 10, price: 3_500 }, { minQty: 24, price: 3_000 }] } as CatalogMenuItem;
const line = (q: number, extra: Partial<CartLine> = {}): CartLine => ({
  catalogItemId: 'air', sku: 'A', name: 'Air mineral', shortSpokenName: 'Air', unitId: 'u', kind: 'barang_jadi', unitLabel: 'botol',
  unitPrice: 4_000, effectiveUnitHpp: 2_500, hppKnown: true, quantity: q, operatorSharePercent: 0, ...extra,
});

test('harga grosir mengikuti jumlah di seluruh keranjang', () => {
  assert.equal(priceCart([line(9)], [air]).lines[0].unitPrice, 4_000, 'di bawah batas');
  assert.equal(priceCart([line(10)], [air]).lines[0].unitPrice, 3_500);
  assert.equal(priceCart([line(30)], [air]).lines[0].unitPrice, 3_000, 'tingkat tertinggi yang tercapai');
  // Dua baris (mis. satu dingin): jumlahnya digabung.
  const two = priceCart([line(6, { lineKey: 'a' }), line(5, { lineKey: 'b', options: [{ group: 'P', name: 'dingin', priceDelta: 0 }] })], [air]);
  assert.deepEqual(two.lines.map((l) => l.unitPrice), [3_500, 3_500]);
  assert.match(two.notes[0], /Harga grosir Air mineral: 11 botol/);
});

test('baris per kemasan, harga karyawan, dan jatah gratis tidak diubah', () => {
  const out = priceCart(
    [line(20), line(1, { packName: 'dus', packContains: 24, unitPrice: 85_000 }), line(1, { staffFree: true, unitPrice: 0, listPrice: 4_000 })],
    [air]
  ).lines;
  assert.equal(out[0].unitPrice, 3_500, 'dus tidak ikut dihitung ke jumlah grosir');
  assert.equal(out[1].unitPrice, 85_000);
  assert.equal(out[2].unitPrice, 0);
});

test('perubahan harga pilihan ditambahkan ke harga', () => {
  const kopi = { id: 'kop', name: 'Kopsuren', unitLabel: 'gelas', sellingPrice: 18_000 } as CatalogMenuItem;
  const l = { ...line(1), catalogItemId: 'kop', unitPrice: 18_000, options: [{ group: 'Ukuran', name: 'Besar', priceDelta: 5_000 }] };
  assert.equal(priceCart([l], [kopi]).lines[0].unitPrice, 23_000);
});
