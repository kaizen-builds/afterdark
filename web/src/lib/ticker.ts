// The moving number and the candles on the screen: Binance's public prices. They are only shown.
// Orders are compared with Chainlink's signed price, never with this one.
import type { Candle } from "./chart.ts";
import type { LiveSym } from "./live.ts";

/** One coin now, and how it moved over the last 24 hours. The website and the app both use this. */
export interface Quote { usd: number; change: number; high: number; low: number }
export type Ticks = Record<LiveSym, Quote>;
const API = "https://data-api.binance.vision/api/v3";
const URL = `${API}/ticker/24hr?type=MINI&symbols=${encodeURIComponent('["BTCUSDT","BNBUSDT","ETHUSDT"]')}`;

export function readTicks(rows: { symbol: string; lastPrice: string; openPrice: string; highPrice: string; lowPrice: string }[]): Ticks {
  const of = (s: LiveSym): Quote => {
    const r = rows.find((x) => x.symbol === `${s}USDT`), [usd, open, high, low] = [r?.lastPrice, r?.openPrice, r?.highPrice, r?.lowPrice].map(Number) as [number, number, number, number];
    if (![usd, open, high, low].every((n) => n > 0)) throw new Error(`No ${s} price`);
    return { usd, change: (usd / open - 1) * 100, high, low };
  };
  return { BTC: of("BTC"), BNB: of("BNB"), ETH: of("ETH") };
}

/** What a trader can look at: how long one candle is, and how many there are. `every` and `length` are for Chainlink's own prices, when Binance does not answer. */
export const SPANS = {
  "1H": { interval: "1m", n: 60, name: "hour", every: 1, length: 3_600 }, "1D": { interval: "30m", n: 48, name: "24 hours", every: 4, length: 86_400 },
  "1W": { interval: "4h", n: 42, name: "week", every: 29, length: 604_800 }, "1M": { interval: "1d", n: 30, name: "month", every: 126, length: 2_592_000 },
} as const;
export type Span = keyof typeof SPANS;
export const readKlines = (rows: unknown[][]): Candle[] =>
  rows.map((r) => ({ at: Number(r[0]) / 1000, open: Number(r[1]), high: Number(r[2]), low: Number(r[3]), close: Number(r[4]) }));
export async function readCandles(sym: LiveSym, span: Span): Promise<Candle[]> {
  const { interval, n } = SPANS[span];
  const r = await fetch(`${API}/klines?symbol=${sym}USDT&interval=${interval}&limit=${n}`, { signal: AbortSignal.timeout(5000) });
  if (!r.ok) throw new Error(`Binance answered ${r.status}`);
  const out = readKlines(await r.json());
  if (out.length < 2) throw new Error("No candles came back");
  return out;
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
