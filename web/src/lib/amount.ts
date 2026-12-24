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
  if (value >= 2n ** 64n) return { ok: false, error: "That number is too large." };
  return { ok: true, value };
}
/** Coins, 6 decimals. */
export const parseSize = (t: string) => parse(t, 6, "Enter how much to sell.");
/** Dollars per coin, 8 decimals like the price feed. */
export const parsePrice = (t: string) => parse(t, 8, "Enter a price.");

/** 6-decimal units as a short number: 500000 is "0.5". */
export const units = (v: bigint) => {
  const s = (v % 1_000_000n).toString().padStart(6, "0").replace(/0+$/, "");
  return `${(v / 1_000_000n).toLocaleString("en-US")}${s ? `.${s}` : ""}`;
};

export type Kind = "stop" | "profit";
/** Would this order fire at the price right now? The same test as the contract. */
export const firesAt = (kind: Kind, trigger: bigint, price: bigint) => (kind === "stop" ? trigger >= price : trigger <= price);
