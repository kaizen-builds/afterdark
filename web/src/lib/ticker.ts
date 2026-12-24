// The moving number on the screen: Binance's public price, once a second. It is only shown.
// Orders are compared with Chainlink's signed price, never with this one.
import type { LiveSym } from "./live.ts";

export type Ticks = Record<LiveSym, number>;
const URL = `https://data-api.binance.vision/api/v3/ticker/price?symbols=${encodeURIComponent('["BTCUSDT","BNBUSDT","ETHUSDT"]')}`;

export function readTicks(rows: { symbol: string; price: string }[]): Ticks {
  const of = (s: LiveSym) => {
    const n = Number(rows.find((r) => r.symbol === `${s}USDT`)?.price);
    if (!(n > 0)) throw new Error(`No ${s} price`);
    return n;
  };
  return { BTC: of("BTC"), BNB: of("BNB"), ETH: of("ETH") };
}

/** Calls back about once a second. Null means it stopped answering, so show Chainlink's price instead. */
export function watchTicks(on: (t: Ticks | null) => void): () => void {
  let stopped = false, misses = 0, timer: ReturnType<typeof setTimeout>;
  async function turn() {
    const from = Date.now();
    if (!document.hidden) {
      try {
        const r = await fetch(URL, { signal: AbortSignal.timeout(4000) });
        if (!r.ok) throw new Error(String(r.status));
        const t = readTicks(await r.json());
        misses = 0;
        if (!stopped) on(t);
      } catch {
        if (++misses === 3 && !stopped) on(null);
      }
    }
    const wait = misses ? Math.min(60_000, 1000 * 2 ** misses) : 1000; // back off when told to
    if (!stopped) timer = setTimeout(turn, Math.max(100, from + wait - Date.now()));
  }
  void turn();
  return () => { stopped = true; clearTimeout(timer); };
}
