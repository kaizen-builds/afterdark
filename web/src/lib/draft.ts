// Prices set on the website's chart, carried into the app in this browser tab only.
import type { Sym } from "./chain";

/** What a new order starts with, on the website and in the app. */
export const SIZE: Record<Sym, string> = { BTC: "0.5", BNB: "20", ETH: "4" };
export const START = { low: -3, high: 4 };
const GRID: Record<Sym, number> = { BTC: 10, BNB: 0.5, ETH: 1 };
/** A price rounded to a number people would type. */
export const tidy = (sym: Sym, usd: number) => Math.round(usd / GRID[sym]) * GRID[sym];
export const away = (sym: Sym, now: number, pct: number) => tidy(sym, now * (1 + pct / 100));

const KEY = "afterdark-draft";
export interface Draft { sym: Sym; at: Partial<Record<Sym, { low: string; high: string }>> }
export const saveDraft = (d: Draft) => { try { sessionStorage.setItem(KEY, JSON.stringify(d)); } catch { /* storage is off */ } };
/** Read once, then forget it. */
export function takeDraft(): Draft | null {
  try {
    const d = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as Draft | null;
    sessionStorage.removeItem(KEY);
    const coins = Object.keys(GRID);
    return d && coins.includes(d.sym) && Object.entries(d.at).every(([s, v]) => coins.includes(s) && [v.low, v.high].every((x) => /^\d{1,9}(\.\d{1,8})?$/.test(x))) ? d : null;
  } catch { return null; }
}
