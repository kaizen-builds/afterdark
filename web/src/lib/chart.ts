// The arithmetic behind the price chart. No drawing here, so it can be tested.
export interface Point { at: number; usd: number }
export const DAY = 86_400;

/** Readings from the last 24 hours, oldest first, held flat up to now. */
export function lastDay(points: Point[], now: number): Point[] {
  const all = points.filter((p) => p.at <= now && p.usd > 0).sort((a, b) => a.at - b.at);
  const inside = all.filter((p) => p.at > now - DAY), before = all.filter((p) => p.at <= now - DAY).at(-1);
  const day = before ? [{ at: now - DAY, usd: before.usd }, ...inside] : inside;
  const last = day.at(-1);
  return last && last.at < now ? [...day, { at: now, usd: last.usd }] : day;
}

/**
 * Top and bottom of the chart: at least 10% each way, so the scale stays put and the lines move while
 * someone types. A level more than 20% away is not fitted, or the price would look flat.
 */
export function range(points: Point[], levels: (number | null)[]): { lo: number; hi: number } {
  const usd = points.map((p) => p.usd), now = usd.at(-1) ?? 0;
  const near = levels.filter((l): l is number => l !== null && Math.abs(l / now - 1) <= 0.2);
  const lo = Math.min(...usd, ...near, now * 0.9), hi = Math.max(...usd, ...near, now * 1.1), pad = (hi - lo) * 0.05;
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

export const nearest = (points: Point[], at: number) =>
  points.reduce((best, p, i) => (Math.abs(p.at - at) < Math.abs(points[best]!.at - at) ? i : best), 0);
