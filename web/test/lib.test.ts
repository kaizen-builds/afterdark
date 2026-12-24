import assert from "node:assert/strict";
import { test } from "node:test";
import { firesAt, parsePrice, parseSize, units } from "../src/lib/amount.ts";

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
test("a stop fires at or under its price, a take-profit at or over it", () => {
  assert.equal(firesAt("stop", 100n, 101n), false);
  assert.equal(firesAt("stop", 100n, 100n), true);
  assert.equal(firesAt("stop", 100n, 99n), true);
  assert.equal(firesAt("profit", 100n, 99n), false);
  assert.equal(firesAt("profit", 100n, 100n), true);
  assert.equal(firesAt("profit", 100n, 101n), true);
});
