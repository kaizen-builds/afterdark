// What every screen shares: prices, the wallet, private reading, one action at a time.
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useZamaSDK } from "@zama-fhe/react-sdk";
import { useConnect, useConnection, useSwitchChain, useWriteContract } from "wagmi";
import { injected } from "wagmi/connectors/injected";
import type { Address, Hex } from "viem";
import { ago, CHAIN, client, COINS, CUSD, EXPLORER, readCount, readHistory, readOrder, readPrice, APP_ABI, SYMBOLS, usd, type Coin, type Order, type Price, type Sym } from "../lib/chain";
import { candles, edge, lastDay } from "../lib/chart";
import { readCandles, watchTicks, type Span, type Ticks } from "../lib/ticker";
import { explain } from "../lib/errors";

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** The public RPC is several nodes and some lag a block or two. */
export async function retry<T>(fn: () => Promise<T>, tries = 6, ms = 1200): Promise<T> {
  for (let t = 1; ; t++) try { return await fn(); } catch (e) { if (t >= tries) throw e; await sleep(ms); }
}

export function usePrices() {
  return useQuery({
    queryKey: ["prices"], refetchInterval: 5_000,
    queryFn: async () => Object.fromEntries(await Promise.all(SYMBOLS.map(async (s) => [s, await readPrice(COINS[s])]))) as Record<Sym, Price>,
  }).data;
}

/** The market price, once a second. Null until it answers, and again if it stops. */
export function useTicks() {
  const [t, set] = useState<Ticks | null>(null);
  useEffect(() => watchTicks(set), []);
  return t;
}

/** Candles from Binance. If it does not answer, the day can still be drawn from Chainlink's readings. */
export const useCandles = (sym: Sym, span: Span) =>
  useQuery({
    queryKey: ["candles", sym, span], staleTime: 20_000, refetchInterval: span === "1H" ? 20_000 : 60_000,
    queryFn: () => readCandles(sym, span).catch(async (e) => {
      if (span !== "1D") throw e;
      return candles(lastDay(await readHistory(COINS[sym]), edge()), 48);
    }),
  });

export function useMe() {
  const { address, chainId, isConnected } = useConnection();
  return { me: address, connected: isConnected, wrong: isConnected && chainId !== CHAIN.id };
}

/** Write, wait for the receipt, and fail loudly if it reverted. */
export function useSend() {
  const { writeContractAsync } = useWriteContract();
  return useCallback(async (call: { address: Address; abi: readonly unknown[]; functionName: string; args: readonly unknown[] }) => {
    const hash = await writeContractAsync({ ...call, chainId: CHAIN.id } as Parameters<typeof writeContractAsync>[0]);
    const r = await client.waitForTransactionReceipt({ hash, timeout: 120_000 });
    if (r.status !== "success") throw new Error("The transaction failed on chain. Nothing was changed.");
    return r;
  }, [writeContractAsync]);
}

const READABLE: Address[] = [...SYMBOLS.flatMap((s) => [COINS[s].afterdark, COINS[s].shielded]), CUSD];
/** Decrypt values this wallet may read. One free signature covers every screen. */
export function useRead() {
  const sdk = useZamaSDK();
  return useCallback(async (items: { handle: Hex; at: Address }[]) => {
    const real = items.filter((i) => BigInt(i.handle) !== 0n);
    if (real.length) await sdk.permits.grantPermit(READABLE);
    const out = real.length
      ? await retry(() => sdk.decryption.decryptValues(real.map((i) => ({ encryptedValue: i.handle, contractAddress: i.at }))), 5, 2000)
      : {};
    return items.map((i) => (BigInt(i.handle) === 0n ? 0n : (out as Record<Hex, bigint | boolean>)[i.handle]!));
  }, [sdk]);
}

export function useMyOrders(me: Address | undefined) {
  return useQuery({
    queryKey: ["mine", me], enabled: !!me, refetchInterval: 10_000,
    queryFn: async () => (await Promise.all(SYMBOLS.map(async (s) => {
      const ids = await client.readContract({ address: COINS[s].afterdark, abi: APP_ABI, functionName: "ordersOf", args: [me!] });
      return Promise.all(ids.map((id) => readOrder(COINS[s], Number(id))));
    }))).flat().sort(newest),
  });
}
export function useStreet() {
  return useQuery({
    queryKey: ["street"], refetchInterval: 15_000,
    queryFn: async () => (await Promise.all(SYMBOLS.map(async (s) => {
      const n = await readCount(COINS[s]);
      return Promise.all(Array.from({ length: Math.min(6, n) }, (_, i) => readOrder(COINS[s], n - 1 - i)));
    }))).flat().sort(newest),
  });
}
const rank = { Unsold: 0, Checking: 1, Waiting: 2, Sold: 3, Closed: 4, None: 5 } as const;
const newest = (a: Order, b: Order) => rank[a.state] - rank[b.state] || b.id - a.id;
export function useRefresh() {
  const q = useQueryClient();
  return useCallback(async () => { await sleep(900); await q.invalidateQueries(); }, [q]);
}

export function useAction() {
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<ReactNode>(null);
  const [error, setError] = useState<string | null>(null);
  const run = async (first: string, fn: (say: (s: string) => void) => Promise<ReactNode>) => {
    setBusy(first); setNote(null); setError(null);
    try { setNote(await fn(setBusy)); } catch (e) { setError(explain(e)); } finally { setBusy(null); }
  };
  const clear = () => { setNote(null); setError(null); };
  return { busy, note, error, run, clear };
}
export function Status({ a }: { a: ReturnType<typeof useAction> }) {
  return (
    <div className="status" aria-live="polite">
      {a.busy && <p className="busy"><span className="blink" aria-hidden="true" />{a.busy}</p>}
      {a.note && <p className="ok">{a.note}</p>}
      {a.error && <p className="bad" role="alert">{a.error}</p>}
    </div>
  );
}
/** The age of a price, counted every second. */
export function Ago({ at }: { at: number }) {
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(t); }, []);
  return <>{ago(at)}</>;
}
/** A price that flashes green or red when it moves. */
export function Tick({ value }: { value: number }) {
  const last = useRef(value), way = useRef("");
  if (value !== last.current) { way.current = value > last.current ? "rise" : "fall"; last.current = value; }
  return <span key={value} className={`num ${way.current}`}>{usd(value, 2)}</span>;
}
export const Tx = ({ hash, children }: { hash: string; children: ReactNode }) => <a href={`${EXPLORER}/tx/${hash}`} target="_blank" rel="noreferrer">{children}</a>;

export function ConnectButton({ className = "btn main", label = "Connect wallet", disabled = false, first }: { className?: string; label?: string; disabled?: boolean; first?: () => void }) {
  const { connect, isPending, error } = useConnect();
  const has = typeof window !== "undefined" && "ethereum" in window;
  const here = typeof window === "undefined" ? "" : window.location.host + window.location.pathname;
  const [asked, setAsked] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!asked) return;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setAsked(false); };
    // In the header and the order list the message floats over the page, so a tap anywhere else closes it.
    const tap = (e: PointerEvent) => { if (box.current?.closest(".bar, .row") && !box.current.contains(e.target as Node)) setAsked(false); };
    document.addEventListener("keydown", key);
    document.addEventListener("pointerdown", tap);
    return () => { document.removeEventListener("keydown", key); document.removeEventListener("pointerdown", tap); };
  }, [asked]);
  return (
    <span className="connect" ref={box}>
      <button type="button" className={className} disabled={isPending || disabled} onClick={() => { first?.(); if (has) connect({ connector: injected() }); else setAsked(true); }}>{isPending ? "Look at your wallet" : label}</button>
      {asked && !has && (
        <span className="nowallet" role="status">
          No wallet in this browser. On a phone, <a href={`https://metamask.app.link/dapp/${here}`}>open this page in MetaMask</a>. On a computer, install <a href="https://metamask.io/download/" target="_blank" rel="noreferrer">MetaMask</a> or <a href="https://rabby.io/" target="_blank" rel="noreferrer">Rabby</a> and reload.
          <button type="button" className="link" onClick={() => setAsked(false)}>Close</button>
        </span>
      )}
      {error && <span className="nowallet bad" role="alert">{explain(error)}</span>}
    </span>
  );
}
export function SwitchButton({ className = "btn main", label = "Switch to BNB Chain testnet" }: { className?: string; label?: string }) {
  const { switchChain, isPending, error } = useSwitchChain();
  return <span className="connect"><button type="button" className={className} disabled={isPending} onClick={() => switchChain({ chainId: CHAIN.id })}>{label}</button>{error && <span className="nowallet bad" role="alert">{explain(error)}</span>}</span>;
}
export type { Coin };
