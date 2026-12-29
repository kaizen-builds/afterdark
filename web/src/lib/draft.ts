// The order being written, kept in this browser tab only: from the website's chart into the app, and over a reload.
import type { Sym } from "./chain";

/** What a new order starts with, on the website and in the app. */
export const SIZE: Record<Sym, string> = { BTC: "0.5", BNB: "20", ETH: "4" };
/**
 * The most one order may sell, in 6-decimal units. The contract refuses a sale under 97% of the market price,
 * and our test pools are small: about 24 BTC, 2,200 BNB and 670 ETH. A bigger sale would move the price too far.
 */
export const MOST: Record<Sym, bigint> = { BTC: 600_000n, BNB: 50_000_000n, ETH: 15_000_000n };
export const START = { low: -3, high: 4 };
const GRID: Record<Sym, number> = { BTC: 10, BNB: 0.5, ETH: 1 };
/** A price rounded to a number people would type. */
export const tidy = (sym: Sym, usd: number) => Math.round(usd / GRID[sym]) * GRID[sym];
export const away = (sym: Sym, now: number, pct: number) => tidy(sym, now * (1 + pct / 100));

const KEY = "afterdark-draft";
/** By: the preset that set the price, so it follows the market instead of an old number. */
export interface Written { size?: string; low?: string; high?: string; lowBy?: number | undefined; highBy?: number | undefined }
/** `span` is the time range on the chart. */
export interface Draft { sym: Sym; at: Partial<Record<Sym, Written>>; span?: string }
export const saveDraft = (d: Draft) => { try { sessionStorage.setItem(KEY, JSON.stringify(d)); } catch { /* storage is off */ } };
export function readDraft(): Draft | null {
  try {
    const d = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as Draft | null;
    const coins = Object.keys(GRID);
    const text = (x: unknown) => x === undefined || (typeof x === "string" && x.length <= 24 && /^[\d.,]*$/.test(x)), by = (x: unknown) => x === undefined || typeof x === "number";
    return d && coins.includes(d.sym) && Object.entries(d.at).every(([s, v]) => coins.includes(s) && text(v.size) && text(v.low) && text(v.high) && by(v.lowBy) && by(v.highBy)) ? d : null;
  } catch { return null; }
}
