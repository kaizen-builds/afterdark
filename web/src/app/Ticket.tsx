import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useZamaSDK } from "@zama-fhe/react-sdk";
import { APP_ABI, client, COINS, MARKET_ABI, SYMBOLS, TOKEN_ABI, usd, type Price, type Sym } from "../lib/chain";
import { NO_HIGH, NO_LOW, parsePrice, parseSize, reached, units } from "../lib/amount";
import { ConnectButton, retry, Status, SwitchButton, Tx, useAction, useMe, useRead, useRefresh, useSend } from "./use";
import { takeDraft } from "../lib/draft";
import { Preview } from "./Preview";
import { PriceChart } from "./PriceChart";

/** Free test coins per tap, in whole coins. */
const FREE: Record<Sym, bigint> = { BTC: 1n, BNB: 50n, ETH: 10n };
const SIZE: Record<Sym, string> = { BTC: "0.5", BNB: "20", ETH: "4" };
const GRID: Record<Sym, number> = { BTC: 10, BNB: 0.5, ETH: 1 };
const MONTH = 30 * 86_400;
const DRAFT = takeDraft();

export function Ticket({ prices }: { prices: Record<Sym, Price> | undefined }) {
  const { me, connected, wrong } = useMe();
  const [draft, setDraft] = useState(DRAFT);
  const [sym, setSym] = useState<Sym>(draft?.sym ?? "BTC");
  const [size, setSize] = useState(SIZE[sym]);
  const [low, setLow] = useState("");
  const [high, setHigh] = useState("");
  const [done, setDone] = useState<string | null>(null);
  const coin = COINS[sym], now = prices?.[sym];
  const sdk = useZamaSDK(), send = useSend(), read = useRead(), refresh = useRefresh(), a = useAction();

  const at = (pct: number) => (now ? String(Math.round((now.usd * (1 + pct / 100)) / GRID[sym]) * GRID[sym]) : "");
  useEffect(() => { setLow(draft?.low ?? at(-8)); setHigh(draft?.high ?? at(8)); if (now) setDraft(null); }, [sym, !!now]); // eslint-disable-line
  const pick = (s: Sym) => { setDraft(null); setSym(s); setSize(SIZE[s]); setDone(null); };

  const wallet = useQuery({
    queryKey: ["wallet", me, sym], enabled: !!me && !wrong,
    queryFn: async () => {
      const [handle, allowed] = await Promise.all([
        client.readContract({ address: coin.shielded, abi: TOKEN_ABI, functionName: "confidentialBalanceOf", args: [me!] }),
        client.readContract({ address: coin.shielded, abi: TOKEN_ABI, functionName: "isOperator", args: [me!, coin.afterdark] }),
      ]);
      return { handle, allowed };
    },
  });
  const [held, setHeld] = useState<{ handle: string; value: bigint } | null>(null);
  const known = wallet.data && (BigInt(wallet.data.handle) === 0n ? 0n : held?.handle === wallet.data.handle ? held.value : null);

  const s = parseSize(size);
  // An empty box means "not set". It is still sent, encrypted, as a price that never sells.
  const lo = low.trim() ? parsePrice(low) : { ok: true as const, value: NO_LOW }, hi = high.trim() ? parsePrice(high) : { ok: true as const, value: NO_HIGH };
  const now8 = now?.raw ?? 0n;
  const early = lo.ok && hi.ok && now ? reached(lo.value, hi.value, now8) : null;
  const free = FREE[sym] * 1_000_000n;
  const problem = !s.ok ? s.error : !lo.ok ? `Stop-loss: ${lo.error}` : !hi.ok ? `Take-profit: ${hi.error}`
    : !low.trim() && !high.trim() ? "Set a stop-loss, a take-profit, or both."
    : lo.value >= hi.value ? "The stop-loss has to be lower than the take-profit."
    : s.value > free && known === 0n ? `One tap gives you ${FREE[sym]} test ${sym}. Use that much or less for now.` : null;

  async function hide() {
    if (!s.ok || !lo.ok || !hi.ok || problem || !me || !wallet.data) return;
    await a.run("Reading your wallet", async (say) => {
      let have = known ?? null;
      const handle = wallet.data!.handle;
      if (have === null) {
        say("Sign to read your own private balance. This is free");
        have = (await read([{ handle, at: coin.shielded }]))[0] as bigint;
        setHeld({ handle, value: have });
      }
      if (have < s.value) {
        if (have + free < s.value) throw new Error(`You hold ${units(have)} ${sym}. Lower the size, or get more test ${sym} below.`);
        say(`Getting ${FREE[sym]} free test ${sym}. Confirm in your wallet`);
        await send({ address: coin.market, abi: MARKET_ABI, functionName: "faucet", args: [FREE[sym] * 10n ** 18n] });
      }
      if (!wallet.data!.allowed) {
        say("Allow Afterdark to lock your coins. Confirm in your wallet");
        await send({ address: coin.shielded, abi: TOKEN_ABI, functionName: "setOperator", args: [coin.afterdark, Math.floor(Date.now() / 1000) + MONTH] });
      }
      say("Encrypting in your browser. A few seconds");
      const e = await retry(() => sdk.encrypt({
        values: [{ value: s.value, type: "euint64" }, { value: lo.value, type: "euint64" }, { value: hi.value, type: "euint64" }],
        contractAddress: coin.afterdark, userAddress: me,
      }), 3, 2500);
      say("Placing your order. Confirm in your wallet");
      const [amount, encLow, encHigh] = e.encryptedValues;
      const r = await send({ address: coin.afterdark, abi: APP_ABI, functionName: "place", args: [amount, encLow, encHigh, e.inputProof] });
      setDone(r.transactionHash);
      await refresh();
      return <>Order placed. Its prices and amount are encrypted. <a href="#/orders">Go to my orders</a> or <Tx hash={r.transactionHash}>see it on BscScan</Tx>.</>;
    });
  }
  const more = () => a.run(`Getting ${FREE[sym]} free test ${sym}. Confirm in your wallet`, async () => {
    await send({ address: coin.market, abi: MARKET_ABI, functionName: "faucet", args: [FREE[sym] * 10n ** 18n] });
    await refresh();
    return `${FREE[sym]} test ${sym} added to your private balance.`;
  });

  const steps = wallet.data ? [
    known === 0n && `Get ${FREE[sym]} free test ${sym}`,
    known === null && "Sign to read your own balance",
    !wallet.data.allowed && "Allow Afterdark to lock your coins",
    "Place the order",
  ].filter(Boolean) : [];

  return (
    <div className="desk">
      <section className="market" aria-label="Coin and price">
        <h1>Place a hidden order</h1>
        <div className="coins" role="group" aria-label="Coin">
          {SYMBOLS.map((x) => <button key={x} type="button" aria-pressed={x === sym} disabled={!!a.busy} onClick={() => pick(x)}><b>{x}</b><span>{prices ? usd(prices[x].usd) : "…"}</span></button>)}
        </div>
        <PriceChart sym={sym} now={now} low={low.trim() && lo.ok ? Number(lo.value) / 1e8 : null} high={high.trim() && hi.ok ? Number(hi.value) / 1e8 : null} />
      </section>
      <section className="ticket" aria-label="Your prices and amount">
        <Level id="low" title="Stop-loss" hint="Sell if the price falls to" value={low} set={(v) => { setLow(v); setDone(null); }} pcts={[-5, -8, -15]} at={at} now={now?.usd} off={!!a.busy} />
        <Level id="high" title="Take-profit" hint="Sell if the price rises to" value={high} set={(v) => { setHigh(v); setDone(null); }} pcts={[5, 8, 15]} at={at} now={now?.usd} off={!!a.busy} />
        <label htmlFor="size">How much to sell</label>
        <div className="box"><input id="size" inputMode="decimal" autoComplete="off" value={size} disabled={!!a.busy} onChange={(e) => { setSize(e.target.value); setDone(null); }} /><span>{sym}</span></div>
        <p className="hold">
          {!connected ? "You will get free test coins." : known === null ? "Your balance is private. Sign to read it." : known !== undefined ? `You hold ${units(known)} test ${sym}.` : ""}
          {connected && !wrong && wallet.data && known !== 0n && <button type="button" className="link" disabled={!!a.busy} onClick={() => void more()}>Get {String(FREE[sym])} more</button>}
        </p>
        {early && !problem && <p className="warn">{early === "stop" ? "The price is already at or under your stop-loss" : "The price is already at or over your take-profit"}, so it will sell at the next check.</p>}
        {problem && connected && <p className="bad">{problem}</p>}
        {!connected ? <ConnectButton label="Connect wallet" /> : wrong ? <SwitchButton /> : (
          <button type="button" className="btn main go" disabled={!!a.busy || !!problem || !wallet.data || !now} onClick={() => { if (done) { setDone(null); a.clear(); } else void hide(); }}>{a.busy ? "Working…" : done ? "Place another order" : "Place hidden order"}</button>
        )}
        {connected && !wrong && !a.busy && !done && steps.length > 1 && <ol className="steps">{steps.map((x) => <li key={String(x)}>{x}</li>)}</ol>}
        <Status a={a} />
        {!connected && <p className="hint">You need a little test BNB for fees, from the <a href="https://www.bnbchain.org/en/testnet-faucet" target="_blank" rel="noreferrer">BNB testnet faucet</a>.</p>}
      </section>
      <Preview sym={sym} size={s.ok ? units(s.value) : "?"} low={low.trim() ? (lo.ok ? usd(Number(lo.value) / 1e8) : "?") : null} high={high.trim() ? (hi.ok ? usd(Number(hi.value) / 1e8) : "?") : null} done={!!done} />
    </div>
  );
}

function Level({ id, title, hint, value, set, pcts, at, now, off }: { id: string; title: string; hint: string; value: string; set: (v: string) => void; pcts: number[]; at: (pct: number) => string; now: number | undefined; off: boolean }) {
  const p = parsePrice(value), pct = p.ok && now ? (Number(p.value) / 1e8 / now - 1) * 100 : null;
  return (
    <div className="level">
      <label htmlFor={id}>{title} <small>{hint}</small></label>
      <div className="box"><span>$</span><input id={id} inputMode="decimal" autoComplete="off" placeholder="Not set" value={value} disabled={off} onChange={(e) => set(e.target.value)} />{pct !== null && <em>{pct > 0 ? "+" : ""}{pct.toFixed(1)}%</em>}</div>
      <div className="chips">{pcts.map((x) => <button key={x} type="button" disabled={off || !now} onClick={() => set(at(x))}>{x > 0 ? "+" : ""}{x}%</button>)}<button type="button" disabled={off || !value} aria-label={`No ${title.toLowerCase()}`} onClick={() => set("")}>None</button></div>
    </div>
  );
}
