// The arithmetic behind the price chart. No drawing here, so it can be tested.
export interface Point { at: number; usd: number }
export const DAY = 86_400;
/** The chart ends at the next half hour, so finished candles stay still while the last one moves. */
export const edge = (now = Date.now() / 1000) => Math.ceil(now / 1800) * 1800;

/** Readings from the last 24 hours, oldest first, held flat up to now. */
export function lastDay(points: Point[], now: number): Point[] {
  const all = points.filter((p) => p.at <= now && p.usd > 0).sort((a, b) => a.at - b.at);
  const inside = all.filter((p) => p.at > now - DAY), before = all.filter((p) => p.at <= now - DAY).at(-1);
  const day = before ? [{ at: now - DAY, usd: before.usd }, ...inside] : inside;
  const last = day.at(-1);
  return last && last.at < now ? [...day, { at: now, usd: last.usd }] : day;
}

export interface Candle { at: number; open: number; high: number; low: number; close: number }
/** The day cut into equal candles. A candle with no new reading stays flat at the last price. */
export function candles(day: Point[], n: number): Candle[] {
  const t0 = day[0]!.at, step = (day.at(-1)!.at - t0) / n;
  let i = 0, close = day[0]!.usd;
  return Array.from({ length: n }, (_, k) => {
    const open = close, end = k === n - 1 ? Infinity : t0 + step * (k + 1);
    let high = open, low = open;
    for (; i < day.length && day[i]!.at < end; i++) { close = day[i]!.usd; high = Math.max(high, close); low = Math.min(low, close); }
    return { at: t0 + step * k, open, high, low, close };
  });
}

/**
 * Top and bottom of the chart: at least 5% each way, so the scale stays put and the lines move while
 * someone types. A level more than 15% away is not fitted, or the price would look flat. An hour
 * moves far less than a day, so there `least` is smaller.
 */
export function range(points: Point[], levels: (number | null)[], least = 0.05): { lo: number; hi: number } {
  const usd = points.map((p) => p.usd), now = usd.at(-1) ?? 0;
  const near = levels.filter((l): l is number => l !== null && Math.abs(l / now - 1) <= least * 3);
  const lo = Math.min(...usd, ...near, now * (1 - least)), hi = Math.max(...usd, ...near, now * (1 + least)), pad = (hi - lo) * 0.05;
  return { lo: lo - pad, hi: hi + pad };
}

/** A few round prices for the side of the chart. */
export function ticks(lo: number, hi: number): number[] {
  const raw = (hi - lo) / 4, mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw)!;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) out.push(Number(v.toPrecision(12)));
  return out;
}

/** The last candle follows the price as it moves. */
export function follow(bars: Candle[], now: number | undefined): Candle[] {
  const last = bars.at(-1);
  if (!last || !now) return bars;
  return [...bars.slice(0, -1), { ...last, close: now, high: Math.max(last.high, now), low: Math.min(last.low, now) }];
}

/** How far the price moved over the day, in percent. */
export const change = (day: Point[]) => (day.length > 1 ? (day.at(-1)!.usd / day[0]!.usd - 1) * 100 : 0);
export const signed = (n: number, digits = 2) => `${n > 0 ? "+" : ""}${n.toFixed(digits)}%`;
