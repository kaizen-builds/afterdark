import assert from "node:assert/strict";
import { test } from "node:test";
import nodes from "../../contracts/deployments/chainlink-nodes.json" with { type: "json" };
import { readKlines, readTicks } from "../src/lib/ticker.ts";
import { signedAt, type Signed } from "../src/lib/live.ts";
import { candles, change, DAY, edge, follow, lastDay, range, signed, ticks } from "../src/lib/chart.ts";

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
test("the time inside a real signed Chainlink price is read correctly", () => {
  for (const n of Object.values(nodes)) {
    const at = signedAt(n.sample as unknown as Signed);
    assert.ok(at > Date.UTC(2026, 11, 24) / 1000 && at < Date.UTC(2026, 11, 26) / 1000, String(at));
  }
});
test("the market price is taken only when all three coins came back", () => {
  const rows = [{ symbol: "ETHUSDT", price: "1528.30" }, { symbol: "BTCUSDT", price: "47137.57000000" }, { symbol: "BNBUSDT", price: "453.1" }];
  assert.deepEqual(readTicks(rows), { BTC: 47137.57, BNB: 453.1, ETH: 1528.3 });
  assert.throws(() => readTicks(rows.slice(1)));
  assert.throws(() => readTicks([...rows.slice(1), { symbol: "ETHUSDT", price: "0" }]));
});
test("finished candles stay still while the last one moves", () => {
  assert.equal(edge(1_800_001), 1_801_800);
  assert.equal(edge(1_800_900), edge(1_801_700));
});
test("Binance candles are read in the right order, and the last one follows the price", () => {
  const bars = readKlines([[1_800_000_000_000, "10", "14", "9", "12", "5", 1], [1_800_001_800_000, "12", "13", "11", "12.5", "5", 1]]);
  assert.deepEqual(bars[0], { at: 1_800_000_000, open: 10, high: 14, low: 9, close: 12 });
  assert.deepEqual(follow(bars, 15), [bars[0], { at: 1_800_001_800, open: 12, high: 15, low: 11, close: 15 }]);
  assert.deepEqual(follow(bars, undefined), bars);
  const hour = range([{ at: 1, usd: 100 }], [97, 104], 0.004);
  assert.ok(hour.lo > 99 && hour.hi < 101, "an hour is zoomed in, so far lines stay off it");
});
