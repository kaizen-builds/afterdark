import assert from "node:assert/strict";
import { test } from "node:test";
import { bare, NO_HIGH, NO_LOW, parsePrice, parseSize, pretty, reached, units } from "../src/lib/amount.ts";
import { forget, keep, kept } from "../src/lib/purse.ts";

test("sizes keep every digit", () => {
  assert.deepEqual(parseSize("0.5"), { ok: true, value: 500_000n });
  assert.deepEqual(parseSize("1,000.000001"), { ok: true, value: 1_000_000_001n });
  assert.deepEqual(parsePrice("48865.15"), { ok: true, value: 4_886_515_000_000n });
  assert.equal(units(1_000_000_001n), "1,000.000001");
  assert.equal(units(500_000n), "0.5");
});
test("a comma for decimals is never read as thousands", () => {
  assert.deepEqual(parseSize("0,5"), parseSize("0.5"));
  assert.deepEqual(parseSize(",5"), parseSize("0.5"));
  assert.deepEqual(parseSize("0,500"), parseSize("0.5"));
  assert.deepEqual(parseSize("12,25"), parseSize("12.25"));
  assert.equal(parseSize("1,500").ok, false, "could mean 1500 or 1.5, so ask");
  assert.deepEqual(parsePrice("1533,5"), parsePrice("1533.5"));
  assert.deepEqual(parsePrice("45,750"), parsePrice("45750"));
  for (const s of ["1.533,5", "45,75,0", "4,5750.1", "0,5,0"]) { assert.equal(parseSize(s).ok, false, s); assert.equal(parsePrice(s).ok, false, s); }
  assert.equal(bare("45,750"), "45750");
  assert.equal(pretty("1533,5"), "1,533.5");
});
test("bad numbers are refused, never rounded", () => {
  for (const s of ["", "0", "abc", "-1", "1e5", "0.0000001", "99999999999999999999", ".", "1.2.3"]) assert.equal(parseSize(s).ok, false, s);
});
test("errors about a price show a price", () => {
  for (const t of ["abc", "4,5750.1"]) {
    const p = parsePrice(t), q = parseSize(t);
    assert.ok(!p.ok && p.error.includes("45700") && !p.error.includes("0.5.") && !q.ok && q.error.includes("0.5"));
  }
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
test("errors come out as one plain sentence", async () => {
  const { explain } = await import("../src/lib/errors.ts");
  assert.equal(explain(new Error("You hold 1 BTC. Lower the size.")), "You hold 1 BTC. Lower the size.");
  const wrapped = new Error("Transaction failed during finalizeUnwrap", { cause: new Error("x", { cause: { code: 4001 } }) });
  assert.equal(explain(wrapped), "You said no in your wallet. Nothing was sent.");
  assert.match(explain(new TypeError("Failed to fetch")), /network did not answer/);
  assert.match(explain(new Error("Transport request timed out")), /look at your orders before you try again/);
});

test("the browser remembers a balance only for the encrypted value it belongs to", () => {
  const me = "0xAbC0000000000000000000000000000000000001";
  keep(me, "BTC", { handle: "0x01", value: 500_000n, exact: false });
  assert.deepEqual(kept(me.toLowerCase(), "BTC", "0x01"), { handle: "0x01", value: 500_000n, exact: false });
  assert.equal(kept(me, "BTC", "0x02"), null);
  assert.equal(kept(me, "ETH", "0x01"), null);
  forget();
  assert.equal(kept(me, "BTC", "0x01"), null);
});
