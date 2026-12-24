import assert from "node:assert/strict";
import { test } from "node:test";
import { DAY, lastDay, nearest, range, ticks } from "../src/lib/chart.ts";

const now = 1_000_000;
test("only the last 24 hours, starting from the price that was in force", () => {
  const day = lastDay([{ at: now - 60, usd: 12 }, { at: now - DAY - 500, usd: 10 }, { at: now - DAY - 9_000, usd: 5 }, { at: now - 3_600, usd: 11 }], now);
  assert.deepEqual(day, [{ at: now - DAY, usd: 10 }, { at: now - 3_600, usd: 11 }, { at: now - 60, usd: 12 }, { at: now, usd: 12 }]);
  assert.deepEqual(lastDay([], now), []);
});
test("near levels fit on the chart, far ones do not squash it", () => {
  const p = [{ at: 1, usd: 100 }, { at: 2, usd: 102 }];
  assert.deepEqual(range(p, [94, 110]), range(p, [97, 105]), "the scale stays put while typing");
  const wide = range(p, [84, 120]);
  assert.ok(wide.lo < 84 && wide.hi > 120);
  assert.deepEqual(range(p, [1, null]), range(p, [null, 900]), "a far level is left out");
});
test("side prices are round and inside the chart; the pointer finds the closest reading", () => {
  assert.deepEqual(ticks(42_500, 51_700), [42_500, 45_000, 47_500, 50_000]);
  for (const [lo, hi] of [[1.1, 1.9], [440, 520], [1_390, 1_660]] as const) {
    const t = ticks(lo, hi);
    assert.ok(t.length >= 2 && t.length <= 5 && t.every((v) => v >= lo && v <= hi), String(t));
  }
  assert.equal(nearest([{ at: 10, usd: 1 }, { at: 20, usd: 1 }, { at: 40, usd: 1 }], 28), 1);
});
