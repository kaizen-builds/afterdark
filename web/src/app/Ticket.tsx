import { useEffect, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import { useZamaSDK } from "@zama-fhe/react-sdk";
import { APP_ABI, client, COINS, MARKET_ABI, MAX_PRICE_AGE, SYMBOLS, TOKEN_ABI, usd, type Price, type Sym } from "../lib/chain";
import { bare, NO_HIGH, NO_LOW, parsePrice, pretty, parseSize, reached, units } from "../lib/amount";
import { change, edge, lastDay, signed } from "../lib/chart";
import { away, SIZE, START, takeDraft, tidy } from "../lib/draft";
import { Ago, ConnectButton, retry, Status, SwitchButton, Tick, Tx, useAction, useHistory, useMe, useRead, useRefresh, useSend, useTicks } from "./use";
import { Chart } from "./Chart";

/** Free test coins per tap, in whole coins. */
const FREE: Record<Sym, bigint> = { BTC: 1n, BNB: 50n, ETH: 10n };
const MONTH = 30 * 86_400;
const DRAFT = takeDraft();

/** The last 24 hours of one coin: Chainlink's readings, ending at the market price now. */
function useDay(sym: Sym, now: Price | undefined, tick: number | undefined) {
  const past = useHistory(sym);
  return { past, day: past.data && now ? lastDay([...past.data.filter((p) => p.at < now.at), now, ...(tick ? [{ at: Math.max(now.at, Date.now() / 1000), usd: tick }] : [])], edge()) : [] };
}

export function Desk({ prices, children }: { prices: Record<Sym, Price> | undefined; children: ReactNode }) {
  const { me, connected, wrong } = useMe();
  const [draft, setDraft] = useState(DRAFT);
  const [sym, setSym] = useState<Sym>(draft?.sym ?? "BTC");
  const [size, setSize] = useState(SIZE[sym]);
  const [low, setLow] = useState("");
  const [high, setHigh] = useState("");
  const [done, setDone] = useState<string | null>(null);
  const coin = COINS[sym], now = prices?.[sym];
  const sdk = useZamaSDK(), send = useSend(), read = useRead(), refresh = useRefresh(), a = useAction();

  const ticks = useTicks(), market = ticks?.[sym] ?? now?.usd;
  const days = { BTC: useDay("BTC", prices?.BTC, ticks?.BTC), BNB: useDay("BNB", prices?.BNB, ticks?.BNB), ETH: useDay("ETH", prices?.ETH, ticks?.ETH) };
  const { past, day } = days[sym], seen = day.map((p) => p.usd);
  const at = (pct: number) => (now ? pretty(String(away(sym, now.usd, pct))) : "");
  useEffect(() => { setLow(draft ? pretty(draft.low) : at(START.low)); setHigh(draft ? pretty(draft.high) : at(START.high)); if (now) setDraft(null); }, [sym, !!now]); // eslint-disable-line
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

  const stale = !!now && Date.now() / 1000 - now.at > MAX_PRICE_AGE;
  const lowUsd = low.trim() && lo.ok ? Number(lo.value) / 1e8 : null, highUsd = high.trim() && hi.ok ? Number(hi.value) / 1e8 : null;
  const crossed = lo.ok && hi.ok && lo.value >= hi.value; // an impossible pair is explained in words, not drawn
  const worth = (price: number | null | undefined) => (price && s.ok ? usd((Number(s.value) / 1e6) * price, 0) : "–");
  const mine = [["Stop-loss", lowUsd === null ? "Not set" : usd(lowUsd)], ["Take-profit", highUsd === null ? "Not set" : usd(highUsd)], ["Amount", s.ok ? `${units(s.value)} ${sym}` : "–"]] as const;

  return (
    <div className="desk">
      <h1 className="sr">Place a hidden order</h1>
      <section className="strip" aria-label="Market">
        <div className="coins" role="group" aria-label="Coin">
          {SYMBOLS.map((x) => {
            const c = change(days[x].day);
            return <button key={x} type="button" aria-pressed={x === sym} disabled={!!a.busy} onClick={() => pick(x)}><b>{x}</b>{prices ? <Tick value={ticks?.[x] ?? prices[x].usd} /> : <span className="num">…</span>}<span className={`num ${c > 0 ? "up" : c < 0 ? "down" : ""}`}>{days[x].day.length ? signed(c) : ""}</span></button>;
          })}
        </div>
        <dl>
          <div><dt>24 h high</dt><dd className="num">{seen.length ? usd(Math.max(...seen)) : "…"}</dd></div>
          <div><dt>24 h low</dt><dd className="num">{seen.length ? usd(Math.min(...seen)) : "…"}</dd></div>
          <div><dt>Chainlink price</dt><dd>{now ? <><span className="num">{usd(now.usd, 2)}</span> <small><Ago at={now.at} /></small></> : "…"}{stale && ", checks paused"}</dd></div>
        </dl>
      </section>
      <Chart sym={sym} day={day} failed={past.isError} again={() => void past.refetch()} low={crossed ? null : lowUsd} high={crossed ? null : highUsd} locked={!!a.busy}
        onMove={(side, v) => { (side === "low" ? setLow : setHigh)(pretty(String(tidy(sym, v)))); setDone(null); }} />
      <section className="ticket" aria-label="New order">
        <h2>Sell {sym}</h2>
        <label htmlFor="size">Amount</label>
        <div className="box"><input id="size" inputMode="decimal" autoComplete="off" value={size} disabled={!!a.busy} onChange={(e) => { setSize(e.target.value); setDone(null); }} onBlur={() => { if (s.ok) setSize(bare(size)); }} /><span>{sym}</span></div>
        <p className="hold">
          <span>{!connected ? "You will get free test coins" : known === null ? "Balance is private" : known !== undefined ? `You hold ${units(known)} test ${sym}` : ""}</span>
          {connected && !wrong && wallet.data && known !== 0n && <button type="button" className="link" disabled={!!a.busy} onClick={() => void more()}>Get {String(FREE[sym])} more</button>}
        </p>
        <Level id="low" title="Stop-loss" hint="Sell if it falls to" value={low} set={(v) => { setLow(v); setDone(null); }} pcts={[-3, -5, -10]} at={at} now={now?.usd} off={!!a.busy} />
        <Level id="high" title="Take-profit" hint="Sell if it rises to" value={high} set={(v) => { setHigh(v); setDone(null); }} pcts={[4, 8, 12]} at={at} now={now?.usd} off={!!a.busy} />
        <dl className="sums">
          <div><dt>Worth now</dt><dd className="num">{worth(market)}</dd></div>
          <div><dt>At your stop-loss, about</dt><dd className="num">{worth(lowUsd)}</dd></div>
          <div><dt>At your take-profit, about</dt><dd className="num">{worth(highUsd)}</dd></div>
        </dl>
        {early && !problem && <p className="warn">{early === "stop" ? "The price is already at or under your stop-loss" : "The price is already at or over your take-profit"}, so it will sell at the next check.</p>}
        {problem && now && <p className="bad">{problem}</p>}
        {!connected ? <ConnectButton label="Connect wallet" disabled={!!problem || !now} /> : wrong ? <SwitchButton /> : (
          <button type="button" className="btn main go" disabled={!!a.busy || !!problem || !wallet.data || !now} onClick={() => { if (done) { setDone(null); a.clear(); } else void hide(); }}>{a.busy ? "Working…" : done ? "Place another order" : "Place hidden order"}</button>
        )}
        {connected && !wrong && !a.busy && !done && steps.length > 1 && <ol className="steps">{steps.map((x) => <li key={String(x)}>{x}</li>)}</ol>}
        <Status a={a} />
        <p className="hint"><b>Checks run by themselves.</b> The moving price is from Binance. Orders sell on Chainlink's signed price, new about once a minute. Our checker can start late, so you can also press "Check price" yourself.</p>
        {!connected && <p className="hint">You need a little test BNB for fees, from the <a href="https://www.bnbchain.org/en/testnet-faucet" target="_blank" rel="noreferrer">BNB testnet faucet</a>.</p>}
        <table className="eyes">
          <thead><tr><td /><th scope="col">You see</th><th scope="col">Everyone else</th></tr></thead>
          <tbody>{mine.map(([label, v]) => <tr key={label}><th scope="row">{label}</th><td className="num">{v}</td><td>Encrypted</td></tr>)}</tbody>
        </table>
        <p className="hint">Your wallet address and the coin are public. After a sale the amount is public too, and people can guess which price was reached.</p>
      </section>
      {children}
    </div>
  );
}

function Level({ id, title, hint, value, set, pcts, at, now, off }: { id: "low" | "high"; title: string; hint: string; value: string; set: (v: string) => void; pcts: number[]; at: (pct: number) => string; now: number | undefined; off: boolean }) {
  const p = parsePrice(value), pct = p.ok && now ? (Number(p.value) / 1e8 / now - 1) * 100 : null;
  return (
    <div className={`level ${id}`}>
      <label htmlFor={id}>{title} <small>{hint}</small></label>
      <div className="box"><span>$</span><input id={id} inputMode="decimal" autoComplete="off" placeholder="Not set" value={value} disabled={off} onChange={(e) => set(e.target.value)} onFocus={(e) => { const el = e.target; if (bare(value) !== value) flushSync(() => set(bare(value))); el.select(); }} onBlur={() => pretty(value) !== value && set(pretty(value))} />{pct !== null && (id === "low" ? pct < 0 : pct > 0) && <em>{signed(pct, 1)}</em>}</div>
      <div className="chips">{pcts.map((x) => <button key={x} type="button" disabled={off || !now} onClick={() => set(at(x))}>{x > 0 ? "+" : ""}{x}%</button>)}<button type="button" disabled={off || !value} aria-label={`No ${title.toLowerCase()}`} onClick={() => set("")}>None</button></div>
    </div>
  );
}
