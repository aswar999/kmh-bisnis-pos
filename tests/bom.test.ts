import { test } from 'node:test';
import assert from 'node:assert/strict';
import { explodeMaterialUsage, unitCostOfMaterial } from '../src/utils/bom';
import { computeRecipeHpp } from '../src/utils/formatters';
import { RawMaterial, RecipeSop } from '../src/types/models';

function mat(id: string, unit: string, costPerUnit: number, extra: Partial<RawMaterial> = {}): RawMaterial {
  return {
    id,
    code: id,
    name: id,
    unitId: 'unit-utama',
    category: 'bahan_utama',
    purchaseUnit: unit,
    recipeUnit: unit,
    conversionFactor: 1,
    lastPurchasePackPrice: 0,
    costPerRecipeUnit: costPerUnit,
    stockBasecamp: 0,
    stockBooth: 0,
    minStockAlert: 0,
    ...extra,
  };
}

// Kasus Kopsuren: espresso dari biji kopi, susu creamer dari UHT + creamer
const materials: RawMaterial[] = [
  mat('kopi', 'gram', 200),
  mat('uht', 'ml', 18),
  mat('creamer', 'gram', 60),
  mat('es', 'gram', 1),
  mat('aren', 'ml', 40),
  mat('espresso', 'ml', 0, { madeFrom: [{ rawMaterialId: 'kopi', amount: 13 }], batchYield: 40 }),
  mat('susu-creamer', 'ml', 0, {
    madeFrom: [
      { rawMaterialId: 'uht', amount: 1000 },
      { rawMaterialId: 'creamer', amount: 100 },
    ],
    batchYield: 1050,
  }),
];

const kopsuren: RecipeSop = {
  id: 'r1',
  unitId: 'unit-utama',
  title: 'Kopsuren',
  category: 'umum',
  yieldPortions: 1,
  prepMinutes: 0,
  equipment: [],
  ingredients: [
    { rawMaterialId: 'espresso', rawMaterialName: 'Espresso', amount: 40, recipeUnit: 'ml' },
    { rawMaterialId: 'susu-creamer', rawMaterialName: 'Susu Creamer', amount: 120, recipeUnit: 'ml' },
    { rawMaterialId: 'es', rawMaterialName: 'Es', amount: 100, recipeUnit: 'gram' },
    { rawMaterialId: 'aren', rawMaterialName: 'Aren', amount: 20, recipeUnit: 'ml' },
  ],
  overheadPerPortion: 0,
  steps: [],
  inclusiveTips: '',
  updatedAt: '',
};

const close = (actual: number | undefined, expected: number) =>
  assert.ok(Math.abs((actual ?? NaN) - expected) < 0.01, `${actual} bukan ${expected}`);

test('satu Kopsuren memotong bahan dasar, bukan bahan olahan', () => {
  const out = new Map<string, number>();
  kopsuren.ingredients.forEach((ing) => explodeMaterialUsage(ing.rawMaterialId, ing.amount, materials, out));
  close(out.get('kopi'), 13);
  close(out.get('uht'), 114.2857);
  close(out.get('creamer'), 11.4286);
  close(out.get('es'), 100);
  close(out.get('aren'), 20);
  assert.equal(out.has('espresso'), false);
  assert.equal(out.has('susu-creamer'), false);
});

test('modal bahan olahan dihitung dari bahan dasarnya', () => {
  close(unitCostOfMaterial('espresso', materials), (13 * 200) / 40);
  close(unitCostOfMaterial('susu-creamer', materials), (1000 * 18 + 100 * 60) / 1050);
});

test('HPP Kopsuren sama dengan jumlah modal bahan dasar yang terpotong', () => {
  const expected = 13 * 200 + (120 / 1050) * (1000 * 18 + 100 * 60) + 100 * 1 + 20 * 40;
  assert.equal(computeRecipeHpp(kopsuren, materials).hppPerPortion, Math.round(expected));
});

test('bahan yang saling merujuk tidak membuat putaran tak berujung', () => {
  const loop: RawMaterial[] = [
    mat('a', 'ml', 5, { madeFrom: [{ rawMaterialId: 'b', amount: 1 }], batchYield: 1 }),
    mat('b', 'ml', 7, { madeFrom: [{ rawMaterialId: 'a', amount: 1 }], batchYield: 1 }),
  ];
  const out = new Map<string, number>();
  explodeMaterialUsage('a', 1, loop, out);
  assert.ok(out.size > 0);
});

import { isLowStock } from '../src/utils/bom';

test('bahan tanpa batas aman tidak langsung ditandai menipis, kecuali stok minus', () => {
  assert.equal(isLowStock({ stockBasecamp: 0, stockBooth: 0, minStockAlert: 0 }), false, 'bahan baru');
  assert.equal(isLowStock({ stockBasecamp: 300, stockBooth: 0, minStockAlert: 500 }), true);
  assert.equal(isLowStock({ stockBasecamp: 800, stockBooth: 0, minStockAlert: 500 }), false);
  assert.equal(isLowStock({ stockBasecamp: -50, stockBooth: 0, minStockAlert: 0 }), true, 'stok minus');
});
