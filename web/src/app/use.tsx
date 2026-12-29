// What every screen shares: prices, the wallet, private reading, one action at a time.
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useZamaSDK } from "@zama-fhe/react-sdk";
import { useConnection, useSwitchChain, useWriteContract } from "wagmi";
import type { Address, Hex } from "viem";
import { ago, CHAIN, client, COINS, CUSD, EXPLORER, readCount, readHistory, readOrder, readPrice, APP_ABI, short, SYMBOLS, TOKEN_ABI, usd, type Coin, type Order, type Price, type Sym } from "../lib/chain";
import { candles, edge, lastDay, type Candle } from "../lib/chart";
import { readCandles, SPANS, watchTicks, type Span, type Ticks } from "../lib/ticker";
import { explain } from "../lib/errors";
import { keep } from "../lib/purse";
import { openWallets } from "./Wallets";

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

/** Candles from Binance. Some networks block it. Then the same chart is drawn from Chainlink's own past prices, and says so. */
export interface Past { bars: Candle[]; from: "Binance" | "Chainlink" }
const candlesOf = (sym: Sym, span: Span) => ({
  queryKey: ["candles", sym, span], staleTime: 20_000, gcTime: Infinity, retry: 1,
  queryFn: (): Promise<Past> => readCandles(sym, span).then((bars) => ({ bars, from: "Binance" as const }), async () => {
    const { n, every, length } = SPANS[span], now = span === "1D" ? edge() : Date.now() / 1000;
    const seen = lastDay(await readHistory(COINS[sym], every), now, length);
    if (seen.length < 2) throw new Error("No past prices came back");
    return { bars: candles(seen, n), from: "Chainlink" };
  }),
});
export const useCandles = (sym: Sym, span: Span) => useQuery({ ...candlesOf(sym, span), refetchInterval: span === "1H" ? 20_000 : 60_000 });
/** Once the day is drawn, the other ranges of this coin load quietly, so a tap on one shows it at once. */
export function useOtherRanges(sym: Sym, ready: boolean) {
  const q = useQueryClient();
  useEffect(() => { if (ready) for (const span of Object.keys(SPANS) as Span[]) void q.prefetchQuery(candlesOf(sym, span)); }, [q, sym, ready]);
}

export function useMe() {
  const { address, chainId, isConnected } = useConnection();
  return { me: address, connected: isConnected, wrong: isConnected && chainId !== CHAIN.id };
}

/** Write, wait for the receipt, and fail loudly if it reverted. */
export function useSend() {
  const { writeContractAsync } = useWriteContract();
  return useCallback(async (call: { address: Address; abi: readonly unknown[]; functionName: string; args: readonly unknown[] }) => {
    const hash = await writeContractAsync({ ...call, chainId: CHAIN.id } as Parameters<typeof writeContractAsync>[0]);
    // A phone puts this page to sleep while the wallet app is in front, so the wait can run out before we look once.
    const r = await retry(() => client.waitForTransactionReceipt({ hash, timeout: 60_000 }), 15, 2000);
    if (r.status !== "success") {
      // Usually someone else, often our checker, did the same step a moment earlier. Ask the chain for the reason.
      await client.simulateContract({ ...call, abi: [...call.abi, ...APP_ABI.filter((x) => x.type === "error")], account: r.from, blockNumber: r.blockNumber } as Parameters<typeof client.simulateContract>[0]);
      throw new Error("The transaction failed on chain. Nothing was changed.");
    }
    return r;
  }, [writeContractAsync]);
}

const READABLE: Address[] = [...SYMBOLS.flatMap((s) => [COINS[s].afterdark, COINS[s].shielded]), CUSD];
export const balanceOf = (me: Address, coin: Coin) => client.readContract({ address: coin.shielded, abi: TOKEN_ABI, functionName: "confidentialBalanceOf", args: [me] });
/** The balance changed by an amount we know. Remember it under its new encrypted value, once the chain shows it. */
export async function carry(me: Address, coin: Coin, from: string, value: bigint, exact: boolean) {
  const next = await retry(async () => { const h = await balanceOf(me, coin); if (h === from) throw new Error("not yet"); return h; }, 8, 1000).catch(() => null);
  if (next) keep(me, coin.sym, { handle: next, value, exact });
  return next ?? from;
}
export class ZamaBusy extends Error {
  constructor() { super("Zama has not opened your private numbers yet. Its test network is busy. Your coins are safe. Try again later."); }
}
/** Decrypt values this wallet may read. One free signature covers every screen. */
export function useRead() {
  const sdk = useZamaSDK();
  return useCallback(async (items: { handle: Hex; at: Address }[], say?: (s: string) => void, patience = 240_000) => {
    const real = items.filter((i) => BigInt(i.handle) !== 0n);
    if (real.length) { await sdk.permits.grantPermit(READABLE); say?.("Zama is opening your private numbers. This takes seconds, or minutes when it is busy"); }
    const out = real.length
      ? await Promise.race([
          retry(() => sdk.decryption.decryptValues(real.map((i) => ({ encryptedValue: i.handle, contractAddress: i.at }))), 5, 2000),
          sleep(patience).then(() => { throw new ZamaBusy(); }),
        ])
      : {};
    return items.map((i) => (BigInt(i.handle) === 0n ? 0n : (out as Record<Hex, bigint | boolean>)[i.handle]!));
  }, [sdk]);
}

/** Decrypt numbers another wallet lets this one read. The chain is asked first, so a "no" is instant and says why. */
export function useReadShared() {
  const sdk = useZamaSDK(), { me } = useMe();
  return useCallback(async (owner: Address, at: Address, handles: Hex[], say?: (s: string) => void) => {
    const end = Number(await sdk.delegations.getExpiry({ contractAddress: at, delegatorAddress: owner, delegateAddress: me! }));
    if (end === 0) throw new Error(`These orders are not shared with this wallet, ${short(me!)}.`);
    if (end * 1000 <= Date.now()) throw new Error("The time to read these orders is over. Ask the owner to share them again.");
    const real = [...new Set(handles.filter((h) => BigInt(h) !== 0n))];
    if (real.length) { await sdk.permits.grantDelegationPermit(owner, [at]); say?.("Zama is opening the numbers. This takes seconds, or minutes when it is busy"); }
    const out = real.length
      ? await Promise.race([
          retry(() => sdk.decryption.delegatedDecryptValues(real.map((encryptedValue) => ({ encryptedValue, contractAddress: at })), owner), 5, 2000),
          sleep(240_000).then(() => { throw new Error("Zama has not opened the numbers yet. Its test network is busy. Try again later."); }),
        ])
      : {};
    return handles.map((h) => (BigInt(h) === 0n ? 0n : (out as Record<Hex, bigint>)[h]!));
  }, [sdk, me]);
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
  return <button type="button" className={className} disabled={disabled} onClick={() => { first?.(); openWallets(); }}>{label}</button>;
}
export function SwitchButton({ className = "btn main", label = "Switch to BNB Chain testnet" }: { className?: string; label?: string }) {
  const { switchChain, isPending, error } = useSwitchChain();
  return <span className="connect"><button type="button" className={className} disabled={isPending} onClick={() => switchChain({ chainId: CHAIN.id })}>{label}</button>{error && <span className="nowallet bad" role="alert">{explain(error)}</span>}</span>;
}
export type { Coin };
