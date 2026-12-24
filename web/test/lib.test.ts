import assert from "node:assert/strict";
import { test } from "node:test";
import { NO_HIGH, NO_LOW, parsePrice, parseSize, pretty, reached, units } from "../src/lib/amount.ts";

test("sizes keep every digit", () => {
  assert.deepEqual(parseSize("0.5"), { ok: true, value: 500_000n });
  assert.deepEqual(parseSize("1,000.000001"), { ok: true, value: 1_000_000_001n });
  assert.deepEqual(parsePrice("48865.15"), { ok: true, value: 4_886_515_000_000n });
  assert.equal(units(1_000_000_001n), "1,000.000001");
  assert.equal(units(500_000n), "0.5");
});
test("bad numbers are refused, never rounded", () => {
  for (const s of ["", "0", "abc", "-1", "1e5", "0.0000001", "99999999999999999999", ".", "1.2.3"]) assert.equal(parseSize(s).ok, false, s);
});
test("sells at or under the stop-loss, at or over the take-profit, and nowhere between", () => {
  assert.equal(reached(100n, 200n, 150n), null);
  assert.equal(reached(100n, 200n, 100n), "stop");
  assert.equal(reached(100n, 200n, 99n), "stop");
  assert.equal(reached(100n, 200n, 200n), "profit");
  assert.equal(reached(100n, 200n, 201n), "profit");
});
test("an unused side never sells, and nobody can type its value", () => {
  assert.equal(reached(NO_LOW, 200n, 1n), null);
  assert.equal(reached(100n, NO_HIGH, NO_HIGH - 1n), null);
  assert.equal(parsePrice("184467440737.09551615").ok, false);
});
test("commas are added for reading and never change the number", () => {
  for (const [t, want] of [["45750", "45,750"], ["1533.5", "1,533.5"], ["999", "999"], ["1234567.891", "1,234,567.891"], ["45,750", "45,750"], ["0.5", "0.5"], ["", ""], ["abc", "abc"]] as const) {
    assert.equal(pretty(t), want);
    assert.deepEqual(parsePrice(pretty(t)), parsePrice(t));
  }
});
