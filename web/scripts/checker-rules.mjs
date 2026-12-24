// When does an order need a check? Kept apart from the network code so it can be tested.

/**
 * An order still waiting was not reached at any price it was checked at. Its
 * stop-loss is under all of them and its take-profit is over all of them, so a
 * price inside that range cannot reach it either. Only a new high or a new low can.
 * @param {{ lo: bigint, hi: bigint } | undefined} seen range of prices already checked
 * @param {bigint} price
 */
export const needsCheck = (seen, price) => !seen || price < seen.lo || price > seen.hi;

/**
 * Add the price of the order's last finished check to its range. 0 means never checked.
 * @param {{ lo: bigint, hi: bigint } | undefined} seen
 * @param {bigint} price
 */
export function widen(seen, price) {
  if (price === 0n) return seen;
  if (!seen) return { lo: price, hi: price };
  return { lo: price < seen.lo ? price : seen.lo, hi: price > seen.hi ? price : seen.hi };
}

/**
 * @template T
 * @param {T[]} list
 * @param {number} n
 * @returns {T[][]}
 */
export const chunks = (list, n) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));
