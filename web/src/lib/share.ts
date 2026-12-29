// Letting someone else read your orders. Zama keeps the permission on chain, for one whole contract at a time,
// so it always covers every order of that coin.
import { isAddress, type Address } from "viem";
import { SYMBOLS, type Sym } from "./chain.ts";

export interface Shared { owner: Address; coin: Sym }
/** The link a viewer opens: #/shared/0xOwner/BTC. It holds no secret. Without the permission it shows nothing more. */
export const sharedLink = (page: string, s: Shared) => `${page}#/shared/${s.owner}/${s.coin}`;
export function sharedFrom(hash: string): Shared | null {
  const [, owner = "", sym = ""] = /^#\/shared\/([^/]+)\/([^/]+)$/.exec(hash) ?? [];
  const coin = SYMBOLS.find((s) => s === sym.toUpperCase());
  return coin && isAddress(owner, { strict: false }) ? { owner, coin } : null;
}

export type Viewer = { ok: true; address: Address } | { ok: false; error: string };
export function parseViewer(text: string, me: string): Viewer {
  const s = text.replace(/\s+/g, "");
  if (!s) return { ok: false, error: "Enter the viewer's wallet address." };
  // A mistyped address would give a stranger access, so the capital letters are checked when there are any.
  if (!isAddress(s, { strict: /[a-f]/.test(s.slice(2)) && /[A-F]/.test(s.slice(2)) })) return { ok: false, error: "That is not a wallet address. It starts with 0x and has 42 characters." };
  if (s.toLowerCase() === me.toLowerCase()) return { ok: false, error: "That is your own wallet. You can already read your orders." };
  return { ok: true, address: s as Address };
}

/** Who this browser shared with, so they can be stopped later. The chain decides if a permission still counts. */
const name = (me: string, coin: Sym) => `afterdark.viewers.${me.toLowerCase()}.${coin}`;
export function viewers(me: string, coin: Sym): Address[] {
  try { return (JSON.parse(localStorage.getItem(name(me, coin)) ?? "[]") as string[]).filter((a): a is Address => isAddress(a, { strict: false })); } catch { return []; }
}
export function remember(me: string, coin: Sym, viewer: Address) {
  const rest = viewers(me, coin).filter((a) => a.toLowerCase() !== viewer.toLowerCase());
  try { localStorage.setItem(name(me, coin), JSON.stringify([viewer, ...rest].slice(0, 20))); } catch { /* the address can be typed again */ }
}
