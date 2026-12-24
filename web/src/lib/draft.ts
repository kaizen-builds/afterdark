// Prices set on the website's chart, carried into the app in this browser tab only.
import type { Sym } from "./chain";
const KEY = "afterdark-draft";
export interface Draft { sym: Sym; low: string; high: string }
export const saveDraft = (d: Draft) => { try { sessionStorage.setItem(KEY, JSON.stringify(d)); } catch { /* storage is off */ } };
/** Read once, then forget it. */
export function takeDraft(): Draft | null {
  try {
    const d = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as Draft | null;
    sessionStorage.removeItem(KEY);
    return d && ["BTC", "BNB", "ETH"].includes(d.sym) && [d.low, d.high].every((v) => /^\d{1,9}(\.\d{1,8})?$/.test(v)) ? d : null;
  } catch { return null; }
}
