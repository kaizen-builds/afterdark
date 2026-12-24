import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useZamaSDK } from "@zama-fhe/react-sdk";
import { APP_ABI, client, COINS, MARKET_ABI, SYMBOLS, TOKEN_ABI, usd, type Price, type Sym } from "../lib/chain";
import { firesAt, parsePrice, parseSize, units, type Kind } from "../lib/amount";
import { ConnectButton, retry, Status, SwitchButton, Tx, useAction, useMe, useRead, useRefresh, useSend } from "./use";
import { Preview } from "./Preview";

/** Free test coins per tap, in whole coins. */
const FREE: Record<Sym, bigint> = { BTC: 1n, BNB: 50n, ETH: 10n };
const SIZE: Record<Sym, string> = { BTC: "0.5", BNB: "20", ETH: "4" };
const GRID: Record<Sym, number> = { BTC: 10, BNB: 0.5, ETH: 1 };
const MONTH = 30 * 86_400;

export function Ticket({ prices }: { prices: Record<Sym, Price> | undefined }) {
  const { me, connected, wrong } = useMe();
  const [sym, setSym] = useState<Sym>("BTC");
  const [kind, setKind] = useState<Kind>("stop");
  const [size, setSize] = useState(SIZE.BTC);
  const [price, setPrice] = useState("");
  const [done, setDone] = useState<string | null>(null);
  const coin = COINS[sym], now = prices?.[sym];
  const sdk = useZamaSDK(), send = useSend(), read = useRead(), refresh = useRefresh(), a = useAction();

  const preset = (pct: number) => now && setPrice(String(Math.round((now.usd * (1 + pct / 100)) / GRID[sym]) * GRID[sym]));
  useEffect(() => { preset(kind === "stop" ? -8 : 8); }, [sym, kind, !!now]); // eslint-disable-line
  const pick = (s: Sym) => { setSym(s); setSize(SIZE[s]); setDone(null); };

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

  const s = parseSize(size), p = parsePrice(price);
  const now8 = now?.raw ?? 0n;
  const early = p.ok && now && firesAt(kind, p.value, now8);
  const pct = p.ok && now ? (Number(p.value) / Number(now8) - 1) * 100 : 0;
  const worth = s.ok && p.ok ? usd((Number(s.value) / 1e6) * (Number(early ? now8 : p.value) / 1e8)) : null;
  const free = FREE[sym] * 1_000_000n;
  const problem = !s.ok ? s.error : !p.ok ? p.error : s.value > free && known === 0n ? `One tap gives you ${FREE[sym]} test ${sym}. Use that much or less for now.` : null;

  async function hide() {
    if (!s.ok || !p.ok || !me || !wallet.data) return;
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
        values: [{ value: s.value, type: "euint64" }, { value: p.value, type: "euint64" }, { value: kind === "stop", type: "ebool" }],
        contractAddress: coin.afterdark, userAddress: me,
      }), 3, 2500);
      say("Placing your order. Confirm in your wallet");
      const [amount, trigger, below] = e.encryptedValues;
      const r = await send({ address: coin.afterdark, abi: APP_ABI, functionName: "place", args: [amount, trigger, below, e.inputProof] });
      setDone(r.transactionHash);
      await refresh();
      return <>Order placed. Its price and amount are encrypted. <a href="#/orders">Go to my orders</a> or <Tx hash={r.transactionHash}>see it on BscScan</Tx>.</>;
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
    !wallet.data.allowed && "Allow Afterdark to lock them",
    "Place the order",
  ].filter(Boolean) : [];

  return (
    <div className="desk">
      <section className="ticket" aria-label="New order">
        <h1>{kind === "stop" ? "Set a hidden stop-loss" : "Set a hidden take-profit"}</h1>
        <div className="coins" role="group" aria-label="Coin">
          {SYMBOLS.map((x) => <button key={x} type="button" aria-pressed={x === sym} disabled={!!a.busy} onClick={() => pick(x)}><b>{x}</b><span>{prices ? usd(prices[x].usd) : "…"}</span></button>)}
        </div>
        <div className="seg" role="group" aria-label="Type">
          <button type="button" aria-pressed={kind === "stop"} disabled={!!a.busy} onClick={() => setKind("stop")}>Stop-loss</button>
          <button type="button" aria-pressed={kind === "profit"} disabled={!!a.busy} onClick={() => setKind("profit")}>Take-profit</button>
        </div>
        <label htmlFor="price">{kind === "stop" ? "Sell if the price falls to" : "Sell if the price rises to"}</label>
        <div className="box"><span>$</span><input id="price" inputMode="decimal" autoComplete="off" value={price} disabled={!!a.busy} onChange={(e) => { setPrice(e.target.value); setDone(null); }} />{p.ok && now && <em>{pct > 0 ? "+" : ""}{pct.toFixed(1)}%</em>}</div>
        <div className="chips">{(kind === "stop" ? [-3, -8, -15, -25] : [3, 8, 15, 25]).map((x) => <button key={x} type="button" disabled={!!a.busy || !now} onClick={() => { preset(x); setDone(null); }}>{x > 0 ? "+" : ""}{x}%</button>)}</div>
        <label htmlFor="size">How much to sell</label>
        <div className="box"><input id="size" inputMode="decimal" autoComplete="off" value={size} disabled={!!a.busy} onChange={(e) => { setSize(e.target.value); setDone(null); }} /><span>{sym}</span></div>
        <p className="hold">
          {!connected ? "You will get free test coins." : known === null ? "Your balance is private. Sign to read it." : known !== undefined ? `You hold ${units(known)} test ${sym}.` : ""}
          {connected && !wrong && wallet.data && known !== 0n && <button type="button" className="link" disabled={!!a.busy} onClick={() => void more()}>Get {String(FREE[sym])} more</button>}
        </p>
        {early && <p className="warn">{kind === "stop" ? "That is above the price right now" : "That is below the price right now"}, so it will sell at the next check.</p>}
        {problem && connected && <p className="bad">{problem}</p>}
        {!connected ? <ConnectButton label="Connect wallet" /> : wrong ? <SwitchButton /> : (
          <button type="button" className="btn main go" disabled={!!a.busy || !!problem || !wallet.data || !now} onClick={() => { if (done) { setDone(null); a.clear(); } else void hide(); }}>{a.busy ? "Working…" : done ? "Place another order" : kind === "stop" ? "Place hidden stop-loss" : "Place hidden take-profit"}</button>
        )}
        {connected && !wrong && !a.busy && !done && steps.length > 1 && <ol className="steps">{steps.map((x) => <li key={String(x)}>{x}</li>)}</ol>}
        <Status a={a} />
        {!connected && <p className="hint">You need a little test BNB for fees, from the <a href="https://www.bnbchain.org/en/testnet-faucet" target="_blank" rel="noreferrer">BNB testnet faucet</a>.</p>}
      </section>
      <Preview sym={sym} kind={kind} size={s.ok ? units(s.value) : "?"} price={p.ok ? usd(Number(p.value) / 1e8) : "?"} worth={worth} done={!!done} />
    </div>
  );
}
