// Numbers as people type them, and as the contracts store them.
export type Check = { ok: true; value: bigint } | { ok: false; error: string };

/**
 * Many phone keyboards type a comma for decimals, so "0,5" has to be 0.5 and never 5.
 * Commas count as thousands only in full groups, like 45,750. Anything unclear is refused (null).
 */
function plain(text: string): string | null {
  const s = text.trim();
  if (!s.includes(",")) return s;
  if (/^[1-9]\d{0,2}(,\d{3})+(\.\d*)?$/.test(s)) return s.replace(/,/g, "");
  return /^\d*,\d*$/.test(s) ? s.replace(",", ".") : null;
}

function parse(text: string, decimals: number, empty: string, like: string): Check {
  const s = plain(text);
  if (s === null) return { ok: false, error: `Use a point for decimals, like ${like}.` };
  if (s === "") return { ok: false, error: empty };
  if (!/^\d+(\.\d*)?$|^\.\d+$/.test(s)) return { ok: false, error: `Use digits only, like ${like}.` };
  const [whole = "0", frac = ""] = s.split(".");
  if (frac.length > decimals) return { ok: false, error: `Use at most ${decimals} digits after the point.` };
  const value = BigInt(whole || "0") * 10n ** BigInt(decimals) + BigInt((frac || "0").padEnd(decimals, "0"));
  if (value === 0n) return { ok: false, error: "Enter a number above 0." };
  if (value >= 2n ** 64n - 1n) return { ok: false, error: "That number is too large." };
  return { ok: true, value };
}
/** Coins, 6 decimals. */
export function parseSize(t: string): Check {
  const both = /^\s*([1-9]\d{0,2}),(\d{3})\s*$/.exec(t); // 1,500 is 1500 to some people and 1.5 to others
  if (both) return { ok: false, error: `Is that ${both[1]}${both[2]} or ${both[1]}.${both[2]}? Type it without the comma.` };
  return parse(t, 6, "Enter how much to sell.", "0.5");
}
/** Dollars per coin, 8 decimals like the price feed. */
export const parsePrice = (t: string) => parse(t, 8, "Enter a price.", "45700.50");

/** A typed number with commas: "45750" is "45,750". Anything that is not a number is left alone. */
export const pretty = (t: string) => {
  const m = /^(\d+)(\.\d*)?$/.exec(plain(t) ?? "");
  return m ? m[1]!.replace(/\B(?=(\d{3})+$)/g, ",") + (m[2] ?? "") : t;
};

/** The same number without commas, for the moment someone edits it. */
export const bare = (t: string) => plain(t) ?? t;

/** 6-decimal units as a short number: 500000 is "0.5". */
export const units = (v: bigint) => {
  const s = (v % 1_000_000n).toString().padStart(6, "0").replace(/0+$/, "");
  return `${(v / 1_000_000n).toLocaleString("en-US")}${s ? `.${s}` : ""}`;
};

/** The two values that never fire. An unused side is sent as one of these, encrypted like any other price. */
export const NO_LOW = 0n, NO_HIGH = 2n ** 64n - 1n;
/** Which side would sell at this price? The same test as the contract. */
export const reached = (low: bigint, high: bigint, price: bigint): "stop" | "profit" | null => (low >= price ? "stop" : high <= price ? "profit" : null);
