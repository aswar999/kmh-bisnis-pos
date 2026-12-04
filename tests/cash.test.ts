import { test } from 'node:test';
import assert from 'node:assert/strict';
import { suggestCashAmounts } from '../src/utils/cash';

test('saran nominal memakai pecahan yang ada', () => {
  assert.deepEqual(suggestCashAmounts(37_000), [40_000, 50_000, 100_000]);
  assert.deepEqual(suggestCashAmounts(3_500), [5_000, 10_000, 20_000, 50_000]);
  assert.deepEqual(suggestCashAmounts(12_000), [15_000, 20_000, 50_000, 100_000]);
  assert.deepEqual(suggestCashAmounts(100_000), [200_000]);
  assert.deepEqual(suggestCashAmounts(0), []);
});

test('tidak ada saran di bawah atau sama dengan total', () => {
  for (const t of [1, 999, 25_000, 99_500, 137_250, 480_000]) {
    const s = suggestCashAmounts(t);
    assert.ok(s.length > 0);
    assert.ok(s.every((v) => v > t && v % 5_000 === 0), `${t}: ${s}`);
  }
});
