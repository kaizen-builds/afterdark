import assert from "node:assert/strict";
import { test } from "node:test";
import { candles, change, DAY, lastDay, range, signed, ticks } from "../src/lib/chart.ts";

const now = 1_000_000;
test("only the last 24 hours, starting from the price that was in force", () => {
  const day = lastDay([{ at: now - 60, usd: 12 }, { at: now - DAY - 500, usd: 10 }, { at: now - DAY - 9_000, usd: 5 }, { at: now - 3_600, usd: 11 }], now);
  assert.deepEqual(day, [{ at: now - DAY, usd: 10 }, { at: now - 3_600, usd: 11 }, { at: now - 60, usd: 12 }, { at: now, usd: 12 }]);
  assert.deepEqual(lastDay([], now), []);
});
test("near levels fit on the chart, far ones do not squash it", () => {
  const p = [{ at: 1, usd: 100 }, { at: 2, usd: 102 }];
  assert.deepEqual(range(p, [98, 106]), range(p, [99, 104]), "the scale stays put while typing");
  const wide = range(p, [90, 112]);
  assert.ok(wide.lo < 90 && wide.hi > 112);
  assert.deepEqual(range(p, [1, null]), range(p, [null, 900]), "a far level is left out");
});
test("side prices are round and inside the chart", () => {
  assert.deepEqual(ticks(42_500, 51_700), [42_500, 45_000, 47_500, 50_000]);
  for (const [lo, hi] of [[1.1, 1.9], [440, 520], [1_390, 1_660]] as const) {
    const t = ticks(lo, hi);
    assert.ok(t.length >= 2 && t.length <= 5 && t.every((v) => v >= lo && v <= hi), String(t));
  }
});
test("candles open where the last one closed, and stay flat when no price came", () => {
  const day = [{ at: 0, usd: 10 }, { at: 5, usd: 14 }, { at: 8, usd: 9 }, { at: 9, usd: 12 }, { at: 25, usd: 11 }, { at: 40, usd: 11 }];
  assert.deepEqual(candles(day, 4), [
    { at: 0, open: 10, high: 14, low: 9, close: 12 }, { at: 10, open: 12, high: 12, low: 12, close: 12 },
    { at: 20, open: 12, high: 12, low: 11, close: 11 }, { at: 30, open: 11, high: 11, low: 11, close: 11 },
  ]);
  assert.equal(signed(change(day)), "+10.00%");
  assert.equal(signed(-1.234), "-1.23%");
});
