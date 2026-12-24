// What a wallet holds of each coin, as far as this browser already knows, so the next order need not ask Zama again.
// It stays on this device and is forgotten at Disconnect. A changed balance has a new handle, and then this no longer counts.
export interface Kept { handle: string; value: bigint; exact: boolean }
const PRE = "afterdark.purse.", memory = new Map<string, string>();
const box = () => { try { return globalThis.localStorage ?? null; } catch { return null; } };
const name = (me: string, sym: string) => `${PRE}${me.toLowerCase()}.${sym}`;

export function keep(me: string, sym: string, k: Kept) {
  const text = JSON.stringify({ ...k, value: String(k.value) });
  memory.set(name(me, sym), text);
  try { box()?.setItem(name(me, sym), text); } catch { /* storage is full or off: this page still knows */ }
}
export function kept(me: string, sym: string, handle: string): Kept | null {
  try {
    const k = JSON.parse(box()?.getItem(name(me, sym)) ?? memory.get(name(me, sym)) ?? "null") as { handle: string; value: string; exact: boolean } | null;
    return k?.handle === handle && /^\d+$/.test(k.value) ? { handle, value: BigInt(k.value), exact: k.exact === true } : null;
  } catch { return null; }
}
export function forget() {
  memory.clear();
  try { const b = box(); if (b) for (const k of Object.keys(b)) if (k.startsWith(PRE)) b.removeItem(k); } catch { /* nothing to forget */ }
}
