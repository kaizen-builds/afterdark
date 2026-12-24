// Numbers as people type them, and as the contracts store them.
export type Check = { ok: true; value: bigint } | { ok: false; error: string };

function parse(text: string, decimals: number, empty: string): Check {
  const s = text.trim().replace(/,/g, "");
  if (s === "") return { ok: false, error: empty };
  if (!/^\d+(\.\d*)?$|^\.\d+$/.test(s)) return { ok: false, error: "Use digits only, like 0.5." };
  const [whole = "0", frac = ""] = s.split(".");
  if (frac.length > decimals) return { ok: false, error: `Use at most ${decimals} digits after the point.` };
  const value = BigInt(whole || "0") * 10n ** BigInt(decimals) + BigInt((frac || "0").padEnd(decimals, "0"));
  if (value === 0n) return { ok: false, error: "Enter a number above 0." };
  if (value >= 2n ** 64n - 1n) return { ok: false, error: "That number is too large." };
  return { ok: true, value };
}
/** Coins, 6 decimals. */
export const parseSize = (t: string) => parse(t, 6, "Enter how much to sell.");
/** Dollars per coin, 8 decimals like the price feed. */
export const parsePrice = (t: string) => parse(t, 8, "Enter a price.");

/** A typed number with commas: "45750" is "45,750". Anything that is not a number is left alone. */
export const pretty = (t: string) => {
  const m = /^(\d+)(\.\d*)?$/.exec(t.trim().replace(/,/g, ""));
  return m ? m[1]!.replace(/\B(?=(\d{3})+$)/g, ",") + (m[2] ?? "") : t;
};

/** 6-decimal units as a short number: 500000 is "0.5". */
export const units = (v: bigint) => {
  const s = (v % 1_000_000n).toString().padStart(6, "0").replace(/0+$/, "");
  return `${(v / 1_000_000n).toLocaleString("en-US")}${s ? `.${s}` : ""}`;
};

/** The two values that never fire. An unused side is sent as one of these, encrypted like any other price. */
export const NO_LOW = 0n, NO_HIGH = 2n ** 64n - 1n;
/** Which side would sell at this price? The same test as the contract. */
export const reached = (low: bigint, high: bigint, price: bigint): "stop" | "profit" | null => (low >= price ? "stop" : high <= price ? "profit" : null);
