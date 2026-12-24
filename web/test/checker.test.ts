import assert from "node:assert/strict";
import { test } from "node:test";
import { chunks, needsCheck, widen } from "../scripts/checker-rules.mjs";

test("a price inside the range already checked needs no check, a new high or low does", () => {
  const seen = { lo: 100n, hi: 200n };
  for (const p of [100n, 150n, 200n]) assert.equal(needsCheck(seen, p), false);
  for (const p of [99n, 201n]) assert.equal(needsCheck(seen, p), true);
  assert.equal(needsCheck(undefined, 150n), true, "an order never checked is always due");
});

test("skipping never misses an order: every pair of prices, against a full price path", () => {
  const prices = [5n, 7n, 4n, 6n, 9n, 5n, 3n, 8n, 10n, 2n];
  for (let low = 0n; low <= 11n; low++)
    for (let high = low + 1n; high <= 12n; high++) {
      const hit = (p: bigint) => low >= p || high <= p;
      let seen: { lo: bigint; hi: bigint } | undefined;
      let sold = -1;
      for (const [i, p] of prices.entries()) {
        if (!needsCheck(seen, p)) continue;
        if (hit(p)) { sold = i; break; }
        seen = widen(seen, p);
      }
      assert.equal(sold, prices.findIndex(hit), `${low} ${high}`);
    }
});

test("the range starts empty, and groups keep every order", () => {
  assert.equal(widen(undefined, 0n), undefined);
  assert.deepEqual(widen(undefined, 5n), { lo: 5n, hi: 5n });
  assert.deepEqual(chunks([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
});
