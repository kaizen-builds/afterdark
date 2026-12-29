// The arithmetic behind the price chart. No drawing here, so it can be tested.
export interface Point { at: number; usd: number }
export const DAY = 86_400;
/** The chart ends at the next half hour, so finished candles stay still while the last one moves. */
export const edge = (now = Date.now() / 1000) => Math.ceil(now / 1800) * 1800;

/** Readings from the last 24 hours, or another length, oldest first, held flat up to now. */
export function lastDay(points: Point[], now: number, length = DAY): Point[] {
  const all = points.filter((p) => p.at <= now && p.usd > 0).sort((a, b) => a.at - b.at);
  const inside = all.filter((p) => p.at > now - length), before = all.filter((p) => p.at <= now - length).at(-1);
  const day = before ? [{ at: now - length, usd: before.usd }, ...inside] : inside;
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
 * Top and bottom of the chart: at least `least` each way. A level up to `reach` away is always fitted, so
 * its line sits at its real price. An hour moves far less than a day, so there both are smaller.
 */
export function range(points: Point[], levels: (number | null)[], least = 0.05, reach = 3): { lo: number; hi: number } {
  const usd = points.map((p) => p.usd), now = usd.at(-1) ?? 0;
  const near = levels.filter((l): l is number => l !== null && Math.abs(l / now - 1) <= reach);
  const lo = Math.min(...usd, ...near, now * (1 - least)), hi = Math.max(...usd, ...near, now * (1 + least)), pad = (hi - lo) * 0.05;
  return { lo: Math.max(0, lo - pad), hi: hi + pad };
}

/** A few round prices for the side of the chart. */
export function ticks(lo: number, hi: number): number[] {
  const raw = (hi - lo) / 4, mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw)!;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) out.push(Number(v.toPrecision(12)));
  return out;
}

/** Moves labels apart until each has `gap` to the next, as close as possible to where they belong. */
export function spread(at: number[], gap: number, min: number, max: number): number[] {
  const order = at.map((_, i) => i).sort((a, b) => at[a]! - at[b]! || a - b);
  const groups: { sum: number; n: number }[] = [];
  order.forEach((i, k) => {
    groups.push({ sum: at[i]! - k * gap, n: 1 });
    for (let g = groups.length - 1; g > 0 && groups[g]!.sum / groups[g]!.n < groups[g - 1]!.sum / groups[g - 1]!.n; g--) {
      const last = groups.pop()!;
      groups[g - 1]!.sum += last.sum; groups[g - 1]!.n += last.n;
    }
  });
  const flat = groups.flatMap((g) => Array<number>(g.n).fill(g.sum / g.n)), out: number[] = [];
  order.forEach((i, k) => { out[i] = Math.max(min, Math.min(max - (at.length - 1) * gap, flat[k]!)) + k * gap; });
  return out;
}

/** The last candle follows the price as it moves. */
export function follow(bars: Candle[], now: number | undefined): Candle[] {
  const last = bars.at(-1);
  if (!last || !now) return bars;
  return [...bars.slice(0, -1), { ...last, close: now, high: Math.max(last.high, now), low: Math.min(last.low, now) }];
}

/** The 24 hour numbers worked out from candles, for when Binance's own do not come. */
export const quote = (day: Candle[]) => {
  const usd = day.at(-1)!.close;
  return { usd, change: (usd / day[0]!.open - 1) * 100, high: Math.max(...day.map((b) => b.high)), low: Math.min(...day.map((b) => b.low)) };
};
export const signed = (n: number, digits = 2) => `${n > 0 ? "+" : ""}${n.toFixed(digits)}%`;
