import { useEffect, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import { useZamaSDK } from "@zama-fhe/react-sdk";
import { APP_ABI, client, COINS, MARKET_ABI, MAX_PRICE_AGE, SYMBOLS, TOKEN_ABI, usd, type Price, type Sym } from "../lib/chain";
import { bare, NO_HIGH, NO_LOW, parsePrice, pretty, parseSize, reached, units } from "../lib/amount";
import { follow, quote, signed } from "../lib/chart";
import { SPANS, type Span } from "../lib/ticker";
import { away, MOST, readDraft, saveDraft, SIZE, START, tidy, type Written } from "../lib/draft";
import { keep, kept } from "../lib/purse";
import { Ago, carry, ConnectButton, retry, Status, SwitchButton, Tick, Tx, useAction, useCandles, useMe, useOtherRanges, useRead, ZamaBusy, useRefresh, useSend, useTicks } from "./use";
import { Chart } from "./Chart";

/** Free test coins per tap, in whole coins. */
const FREE: Record<Sym, bigint> = { BTC: 1n, BNB: 50n, ETH: 10n };
const MONTH = 30 * 86_400;
const DRAFT = readDraft();
/** A price a preset set is worked out again from the market. One that was typed or dragged stays as it is. */
const again = ({ size, low, high, lowBy, highBy }: Written): Written => ({
  ...(size === undefined ? {} : { size }), ...(lowBy !== undefined ? { lowBy } : low === undefined ? {} : { low: pretty(low) }), ...(highBy !== undefined ? { highBy } : high === undefined ? {} : { high: pretty(high) }),
});

export function Desk({ prices, children }: { prices: Record<Sym, Price> | undefined; children: ReactNode }) {
  const { me, connected, wrong } = useMe();
  const [sym, setSym] = useState<Sym>(DRAFT?.sym ?? "BTC");
  // Each coin keeps its own numbers, so looking at another coin never loses them.
  const [forms, setForms] = useState<Partial<Record<Sym, Written>>>(() => Object.fromEntries(Object.entries(DRAFT?.at ?? {}).map(([s, v]) => [s, again(v)])));
  const [span, setSpan] = useState<Span>(DRAFT?.span && Object.hasOwn(SPANS, DRAFT.span) ? DRAFT.span as Span : "1D");
  useEffect(() => { if (Object.keys(forms).length) saveDraft({ sym, at: forms, span }); }, [sym, forms, span]);
  const { size = SIZE[sym], low = "", high = "", lowBy, highBy } = forms[sym] ?? {};
  const [last, setLast] = useState<"low" | "high">("low"); // the price changed last: a problem between the two shows there
  const [typing, setTyping] = useState(0);
  const [done, setDone] = useState<string | null>(null);
  const coin = COINS[sym], now = prices?.[sym];
  const sdk = useZamaSDK(), send = useSend(), read = useRead(), refresh = useRefresh(), a = useAction();

  const ticks = useTicks(), market = ticks?.[sym].usd ?? now?.usd;
  const days = { BTC: useCandles("BTC", "1D").data?.bars, BNB: useCandles("BNB", "1D").data?.bars, ETH: useCandles("ETH", "1D").data?.bars };
  const past = useCandles(sym, span), bars = past.data ? follow(past.data.bars, market) : [];
  useOtherRanges(sym, !!days[sym]);
  const quoted = (x: Sym) => ticks?.[x] ?? (days[x] ? quote(follow(days[x], prices?.[x].usd)) : null), today = quoted(sym);
  const at = (pct: number, s = sym) => (prices ? pretty(String(away(s, prices[s].usd, pct))) : "");
  const edit = (patch: Written) => {
    // A new number is no longer the preset's. The same number with or without its commas still is.
    if (patch.low !== undefined && bare(patch.low) !== bare(low)) patch = { lowBy: undefined, ...patch };
    if (patch.high !== undefined && bare(patch.high) !== bare(high)) patch = { highBy: undefined, ...patch };
    setForms((f) => ({ ...f, [sym]: { ...f[sym], ...patch } })); if ("low" in patch) setLast("low"); if ("high" in patch) setLast("high"); setDone(null); };
  useEffect(() => {
    if (prices) setForms((f) => Object.fromEntries(SYMBOLS.map((s) => [s, { ...f[s], ...(f[s]?.low === undefined ? { low: at(f[s]?.lowBy ?? START.low, s), lowBy: f[s]?.lowBy ?? START.low } : {}), ...(f[s]?.high === undefined ? { high: at(f[s]?.highBy ?? START.high, s), highBy: f[s]?.highBy ?? START.high } : {}) }])));
  }, [!!prices]); // eslint-disable-line
  const pick = (s: Sym) => { setSym(s); setTyping(0); setDone(null); };
  // The chart follows a typed price at once when it is near the market. A half-typed one waits for a pause, or the chart would jump at every digit.
  useEffect(() => { if (!typing) return; const t = setTimeout(() => setTyping(0), 500); return () => clearTimeout(t); }, [typing]);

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
  // What this browser already knows of the balance: the exact amount, or the least it can be.
  const mem = wallet.data && me ? kept(me, sym, wallet.data.handle) : null, sure = mem?.value ?? 0n;
  const known = wallet.data && (BigInt(wallet.data.handle) === 0n ? 0n : mem?.exact ? mem.value : null);

  const s = parseSize(size);
  // An empty box means "not set". It is still sent, encrypted, as a price that never sells.
  const lo = low.trim() ? parsePrice(low) : { ok: true as const, value: NO_LOW }, hi = high.trim() ? parsePrice(high) : { ok: true as const, value: NO_HIGH };
  const now8 = now?.raw ?? 0n;
  const early = lo.ok && hi.ok && now ? reached(lo.value, hi.value, now8) : null;
  const free = FREE[sym] * 1_000_000n;
  // A preset's price is worked out from the market, so until that has loaded the box is waiting, not empty.
  const waits = (side: "low" | "high") => forms[sym]?.[side] === undefined;
  // Each problem is shown under the box that caused it. Two empty boxes are one problem, so that one is shown by the button.
  const none = !waits("low") && !waits("high") && !low.trim() && !high.trim(), crossed = lo.ok && hi.ok && lo.value >= hi.value;
  const wrongSize = !s.ok ? s.error
    : s.value > MOST[sym] ? `The most for one order is ${units(MOST[sym])} test ${sym}. Our test pool is small, and a bigger sale would be refused.`
    : typeof known === "bigint" && s.value > known + free ? `You hold ${units(known)} test ${sym} and can get ${FREE[sym]} more for free. Use ${units(known + free)} or less.` : null;
  const wrongLow = !lo.ok ? lo.error : last === "low" ? (crossed ? "This has to be lower than your take-profit." : null) : null;
  const wrongHigh = !hi.ok ? hi.error : last === "high" ? (crossed ? "This has to be higher than your stop-loss." : null) : null;
  const fix = wrongSize ? ["size", "amount"] : wrongLow ? ["low", "stop-loss"] : wrongHigh ? ["high", "take-profit"] : null, problem = !!fix || none;
  const soon = (side: string) => `This is at or ${side} the market price now, so it would sell at the next check. You can still place it.`;

  // Zama's public encryption keys are about 4.5 MB. Fetch them once a wallet is connected, not after the button.
  useEffect(() => { if (me && !wrong) void Promise.resolve().then(() => sdk.relayer.fetchFheEncryptionKeyBytes()).catch(() => {}); }, [me, wrong, sdk]);

  // The steps of the order being placed, ticked off as they finish.
  const [plan, setPlan] = useState<{ key: string; label: string; done: boolean }[]>([]);
  const tick = (key: string, label?: string) => setPlan((l) => l.map((x) => (x.key !== key ? x : label ? { ...x, label } : { ...x, done: true })));

  async function hide() {
    if (!s.ok || !lo.ok || !hi.ok || problem || !me || !wallet.data) return;
    await a.run("Reading your wallet", async (say) => {
      // Encrypting takes the longest, so it starts now and runs while you confirm the other steps.
      let ready = false;
      const sealed = retry(() => sdk.encrypt({
        values: [{ value: s.value, type: "euint64" }, { value: lo.value, type: "euint64" }, { value: hi.value, type: "euint64" }],
        contractAddress: coin.afterdark, userAddress: me,
      }), 3, 2500).finally(() => { ready = true; });
      sealed.then(() => tick("seal"), () => {}); // a failure is reported below, where it is awaited
      const get = `Get ${FREE[sym]} free test ${sym}`;
      setPlan([
        ...((known ?? sure) < s.value ? [{ key: "coins", label: known === null ? "Read your private balance" : get, done: false }] : []),
        ...(wallet.data!.allowed ? [] : [{ key: "allow", label: "Allow Afterdark to lock your coins", done: false }]),
        { key: "seal", label: "Encrypt your prices and amount on this device", done: false },
        { key: "place", label: "Place the order", done: false },
      ]);
      let have = known ?? null;
      let handle: string = wallet.data!.handle, floor = sure;
      if (have === null && floor < s.value) {
        say("Sign to read your own private balance. This is free");
        // Free test coins are quicker than a long wait: after them we know the wallet holds at least that many.
        have = await read([{ handle: wallet.data!.handle, at: coin.shielded }], say, s.value <= free ? 20_000 : undefined)
          .then((v) => v[0] as bigint, (e: unknown) => { if (e instanceof ZamaBusy && s.value <= free) return null; throw e; });
        if (have !== null) keep(me, sym, { handle, value: have, exact: true });
      }
      if (have === null ? floor < s.value : have < s.value) {
        if (have !== null && have + free < s.value) throw new Error(`You hold ${units(have)} ${sym}. Lower the amount, or get more test ${sym} below.`);
        tick("coins", get);
        say(`${have === null ? "Zama is busy, so we skip the wait. " : ""}Getting ${FREE[sym]} free test ${sym}. Confirm in your wallet`);
        await send({ address: coin.market, abi: MARKET_ABI, functionName: "faucet", args: [FREE[sym] * 10n ** 18n] });
        if (have !== null) have += free; else floor += free;
        handle = await carry(me, coin, handle, have ?? floor, have !== null);
      }
      tick("coins");
      if (!wallet.data!.allowed) {
        say("Allow Afterdark to lock your coins. Confirm in your wallet");
        await send({ address: coin.shielded, abi: TOKEN_ABI, functionName: "setOperator", args: [coin.afterdark, Math.floor(Date.now() / 1000) + MONTH] });
        tick("allow");
      }
      if (!ready) say("Encrypting in your browser. A few seconds");
      const e = await sealed;
      say("Placing your order. Confirm in your wallet");
      const [amount, encLow, encHigh] = e.encryptedValues;
      const r = await send({ address: coin.afterdark, abi: APP_ABI, functionName: "place", args: [amount, encLow, encHigh, e.inputProof] });
      setDone(r.transactionHash);
      await carry(me, coin, handle, (have ?? floor) - s.value, have !== null);
      await refresh();
      return <>Order placed. Your prices and amount are encrypted. <a href="#/orders">See or cancel it</a>, or <Tx hash={r.transactionHash}>view it on BscScan</Tx>.</>;
    });
    setPlan([]);
    void refresh(); // after an error too, so the list of steps shows what is left
  }
  const more = () => a.run(`Getting ${FREE[sym]} free test ${sym}. Confirm in your wallet`, async () => {
    await send({ address: coin.market, abi: MARKET_ABI, functionName: "faucet", args: [FREE[sym] * 10n ** 18n] });
    await carry(me!, coin, wallet.data!.handle, (known ?? sure) + free, typeof known === "bigint");
    await refresh();
    return `${FREE[sym]} test ${sym} added to your private balance.`;
  });

  const steps = wallet.data ? [
    known === 0n && `Get ${FREE[sym]} free test ${sym}`,
    known === null && s.ok && sure < s.value && "Sign to read your own balance",
    !wallet.data.allowed && "Allow Afterdark to lock your coins",
    "Place the order",
  ].filter(Boolean) : [];

  const stale = !!now && Date.now() / 1000 - now.at > MAX_PRICE_AGE;
  const lowUsd = low.trim() && lo.ok ? Number(lo.value) / 1e8 : null, highUsd = high.trim() && hi.ok ? Number(hi.value) / 1e8 : null;
  const lines = useRef({ low: lowUsd, high: highUsd });
  const near = (usd: number | null) => usd !== null && !!market && Math.abs(usd / market - 1) < 0.3;
  lines.current = { low: !typing || near(lowUsd) ? lowUsd : lines.current.low, high: !typing || near(highUsd) ? highUsd : lines.current.high };
  const worth = (price: number | null | undefined) => (price && s.ok && !wrongSize ? usd((Number(s.value) / 1e6) * price, 0) : "–");
  const mine = [["Stop-loss", !lo.ok ? "Needs fixing" : waits("low") ? "…" : lowUsd === null ? "Not set" : usd(lowUsd)], ["Take-profit", !hi.ok ? "Needs fixing" : waits("high") ? "…" : highUsd === null ? "Not set" : usd(highUsd)], ["Amount", s.ok ? `${units(s.value)} test ${sym}` : "Needs fixing"]] as const;

  return (
    <div className="desk">
      <h1 className="sr">Place a hidden order</h1>
      <section className="strip" aria-label="Market">
        <div className="coins" role="group" aria-label="Coin">
          {SYMBOLS.map((x) => {
            const q = quoted(x), c = q?.change ?? 0;
            return <button key={x} type="button" aria-pressed={x === sym} disabled={!!a.busy} onClick={() => pick(x)}><b>{x}</b>{prices ? <Tick value={ticks?.[x].usd ?? prices[x].usd} /> : <span className="num">…</span>}<span className={`num ${c > 0 ? "up" : c < 0 ? "down" : ""}`}>{q && <>{signed(c)} <small>24h</small></>}</span></button>;
          })}
        </div>
        <dl>
          <div><dt>24 h high</dt><dd className="num">{today ? usd(today.high) : "…"}</dd></div>
          <div><dt>24 h low</dt><dd className="num">{today ? usd(today.low) : "…"}</dd></div>
          <div><dt>Sells on Chainlink</dt><dd>{now ? <><span className="num">{usd(now.usd, 2)}</span> <small><Ago at={now.at} /></small></> : "…"}{stale && ", checks paused"}</dd></div>
        </dl>
      </section>
      <Chart sym={sym} bars={bars} span={span} setSpan={setSpan} from={past.data?.from ?? "Binance"} failed={past.isError} again={() => void past.refetch()} {...lines.current} locked={!!a.busy}
        onMove={(side, v) => { setTyping(0); edit({ [side]: pretty(String(tidy(sym, v))) }); }} />
      <section className="ticket" aria-label="New order">
        <h2>Hide your sell price</h2>
        <p className="lead">If {sym} falls to your stop-loss or rises to your take-profit, your test {sym} is sold for cUSDC, a private dollar balance.</p>
        <label htmlFor="size">Amount to sell</label>
        <div className="box"><input id="size" inputMode="decimal" autoComplete="off" value={size} aria-invalid={!!wrongSize} aria-describedby="size-note" disabled={!!a.busy} onChange={(e) => edit({ size: e.target.value })} onBlur={() => { if (s.ok && bare(size) !== size) edit({ size: bare(size) }); }} /><span>test {sym}</span></div>
        <p className="bad field" id="size-note" role="status">{wrongSize}</p>
        <p className="hold">
          <span>{!connected ? `You get ${FREE[sym]} test ${sym} for free. One order can sell up to ${units(MOST[sym])}.` : known === null ? "Balance is private" : known !== undefined ? `You hold ${units(known)} test ${sym}` : ""}</span>
          {connected && !wrong && wallet.data && known !== 0n && <button type="button" className="link" disabled={!!a.busy} onClick={() => void more()}>Get {String(FREE[sym])} more</button>}
        </p>
        <Level id="low" waits={waits("low")} title="Stop-loss" hint="Sell if it falls to" value={low} by={lowBy} bad={wrongLow} warn={early === "stop" && !crossed ? soon("above") : null} set={(low, lowBy) => edit(lowBy ? { low, lowBy } : { low })} type={() => setTyping((n) => n + 1)} pcts={[-3, -5, -10]} at={at} now={now?.usd} off={!!a.busy} />
        <Level id="high" waits={waits("high")} title="Take-profit" hint="Sell if it rises to" value={high} by={highBy} bad={wrongHigh} warn={early === "profit" && !crossed ? soon("below") : null} set={(high, highBy) => edit(highBy ? { high, highBy } : { high })} type={() => setTyping((n) => n + 1)} pcts={[4, 8, 12]} at={at} now={now?.usd} off={!!a.busy} />
        <dl className="sums">
          <div><dt>At your stop-loss, about</dt><dd className="num">{worth(lowUsd)}</dd></div>
          <div><dt>At your take-profit, about</dt><dd className="num">{worth(highUsd)}</dd></div>
        </dl>
        {problem && now && (!fix ? <p className="bad" role="status">Set a stop-loss, a take-profit, or both first.</p> : <p className="bad">Fix the <a href={`#${fix[0]}`} onClick={(e) => { e.preventDefault(); document.getElementById(fix[0]!)?.focus(); }}>{fix[1]}</a> above first.</p>)}
        {!connected ? <ConnectButton label="Connect wallet" disabled={problem || !now} /> : wrong ? <SwitchButton /> : (
          <button type="button" className="btn main go" disabled={!!a.busy || problem || !wallet.data || !now} onClick={() => { if (done) { setDone(null); a.clear(); } else void hide(); }}>{a.busy ? "Working…" : done ? "Place another order" : "Place hidden order"}</button>
        )}
        {connected && !wrong && !a.busy && !done && steps.length > 1 && <ol className="steps">{steps.map((x) => <li key={String(x)}>{x}</li>)}</ol>}
        {a.busy && plan.length > 0 && <ol className="steps live">{plan.map((x) => <li key={x.key} className={x.done ? "done" : ""}>{x.label}{x.done && <span className="sr"> (done)</span>}</li>)}</ol>}
        <Status a={a} />
        {!connected && <p className="hint">You need a little test BNB for fees. <a href="https://www.bnbchain.org/en/testnet-faucet" target="_blank" rel="noreferrer">Get some free</a></p>}
        <p className="hint">You can close this page after placing. The order sells at the first check that finds your price. Our checker runs a few times a day, so that can be hours later. Anyone can press "Check price" at any time.</p>
        <p className="hint"><b>Just testing?</b> Set the stop-loss about 1% above the market price and place the order. Then press "Check price" to see it sell.</p>
        <table className="eyes">
          <thead><tr><td /><th scope="col">You see</th><th scope="col">Everyone else</th></tr></thead>
          <tbody>{mine.map(([label, v]) => <tr key={label}><th scope="row">{label}</th><td className="num">{v}</td><td>Encrypted</td></tr>)}<tr><th scope="row">Wallet, coin, time</th><td>Public</td><td>Public</td></tr></tbody>
        </table>
        <p className="hint">After a sale, the amount and the dollars are public too.</p>
      </section>
      {children}
    </div>
  );
}

function Level({ id, waits, title, hint, value, by, bad, warn, set, type, pcts, at, now, off }: { id: "low" | "high"; waits: boolean; title: string; hint: string; value: string; by: number | undefined; bad: string | null; warn: string | null; set: (v: string, by?: number) => void; type: () => void; pcts: number[]; at: (pct: number) => string; now: number | undefined; off: boolean }) {
  const p = parsePrice(value), pct = p.ok && now ? (Number(p.value) / 1e8 / now - 1) * 100 : null;
  return (
    <div className={`level ${id}`}>
      <label htmlFor={id}>{title} <small>{hint}</small></label>
      <div className="box"><span>$</span><input id={id} inputMode="decimal" autoComplete="off" placeholder={waits ? "…" : "Not set"} value={value} aria-invalid={!!bad} aria-describedby={`${id}-note`} disabled={off} onChange={(e) => { type(); set(e.target.value); }} onFocus={(e) => { const el = e.target; if (bare(value) !== value) flushSync(() => set(bare(value))); el.select(); }} onBlur={() => pretty(value) !== value && set(pretty(value))} />{pct !== null && <em>{pct > 999 ? "over +999%" : signed(pct, 1)}</em>}</div>
      <p className={`field ${bad ? "bad" : ""}`} id={`${id}-note`} role="status">{bad ?? warn}</p>
      <div className="chips">{pcts.map((x) => <button key={x} type="button" aria-pressed={!!value && by === x} disabled={off || !now} onClick={() => set(at(x), x)}>{x > 0 ? "+" : ""}{x}%</button>)}<button type="button" aria-pressed={!!now && !value.trim()} disabled={off || !now} aria-label={`No ${title.toLowerCase()}`} onClick={() => set("")}>None</button></div>
    </div>
  );
}
