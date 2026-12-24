import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useZamaSDK } from "@zama-fhe/react-sdk";
import { parseEventLogs } from "viem";
import { ago, APP_ABI, client, COINS, CUSD, MARKET_ABI, MAX_PRICE_AGE, short, TOKEN_ABI, usd, type Order, type Price, type StateName, type Sym } from "../lib/chain";
import { NO_HIGH, NO_LOW, units } from "../lib/amount";
import { ConnectButton, retry, Status, SwitchButton, Tx, useAction, useMe, useMyOrders, useRead, useRefresh, useSend, useStreet } from "./use";

type Prices = Record<Sym, Price> | undefined;
type Secret = { amount: bigint; low: bigint; high: bigint };
const WORD: Record<StateName, string> = { None: "", Waiting: "Waiting", Checking: "Checking", Unsold: "Price reached, not sold yet", Sold: "Sold", Closed: "Cancelled" };
const price = (v: bigint) => (v === NO_LOW || v === NO_HIGH ? "Not set" : usd(Number(v) / 1e8));
const key = (o: Order) => `${o.coin}-${o.id}`;

/** Everything anyone can do to an order after it is placed. */
function useCheck() {
  const sdk = useZamaSDK(), send = useSend(), refresh = useRefresh();
  return async (o: Order, say: (s: string) => void) => {
    const coin = COINS[o.coin], ids = [BigInt(o.id)];
    let request = o.request;
    if (o.state === "Waiting") {
      say("Step 1 of 2: compare the prices. Confirm in your wallet");
      const r = await send({ address: coin.afterdark, abi: APP_ABI, functionName: "check", args: [ids] });
      request = parseEventLogs({ abi: APP_ABI, logs: r.logs, eventName: "Checked" })[0]!.args.request;
    }
    say("Zama is reading the answer: sell or wait");
    const out = await retry(() => sdk.decryption.decryptPublicValues([request]), 25, 1200);
    const v = BigInt(out.clearValues[request] as bigint);
    say("Step 2 of 2: send the answer to the contract. Confirm in your wallet");
    const r = v === 0n
      ? await send({ address: coin.afterdark, abi: APP_ABI, functionName: "resolve", args: [ids[0], v, out.decryptionProof] })
      : await send({ address: coin.market, abi: MARKET_ABI, functionName: "alignAndResolve", args: [coin.afterdark, ids[0], v, out.decryptionProof] });
    await refresh();
    if (v === 0n) return <>No price reached yet. The order keeps waiting, still hidden. <Tx hash={r.transactionHash}>See it on BscScan</Tx></>;
    const [sold] = parseEventLogs({ abi: APP_ABI, logs: r.logs, eventName: "Sold" });
    return sold ? <>A price was reached. Sold for {usd(Number(sold.args.proceeds) / 1e6, 2)}. <Tx hash={r.transactionHash}>See it on BscScan</Tx></>
      : "The price was reached, but the sale would have paid too little. Try the sale again, or cancel and get the coins back.";
  };
}

function Card({ o, now, mine, secret }: { o: Order; now: Price | undefined; mine: boolean; secret?: Secret | undefined }) {
  const a = useAction(), check = useCheck(), send = useSend(), refresh = useRefresh();
  const { connected, wrong } = useMe();
  const coin = COINS[o.coin], same = !!now && o.state === "Waiting" && o.roundId === now.roundId;
  const stale = !!now && Date.now() / 1000 - now.at > MAX_PRICE_AGE;
  const lit = o.state === "Sold" || o.state === "Unsold";
  const act = (label: string, address: `0x${string}`, abi: readonly unknown[], functionName: string, args: readonly unknown[], done: string) =>
    a.run(`${label}. Confirm in your wallet`, async () => { await send({ address, abi, functionName, args }); await refresh(); return done; });
  const live = o.state === "Waiting" || o.state === "Checking" || o.state === "Unsold";
  const empty = secret && secret.amount === 0n && live;
  return (
    <li className={`card ${lit ? "lit" : ""} ${o.state === "Closed" ? "past" : ""}`} data-testid={key(o)}>
      <div className="ct"><h3>{o.coin} <small>order {o.id}{!mine && <>, by {short(o.owner)}</>}</small></h3><span className="pill">{WORD[o.state]}</span></div>
      <div className="main">
        {o.state === "Sold" && <p className="state">Sold {units(o.size)} {o.coin} for <b>{usd(Number(o.proceeds) / 1e6, 2)}</b></p>}
        {(o.state !== "Closed" || secret) && <dl>
          <div><dt>Stop-loss</dt><dd>{secret ? price(secret.low) : <code>{short(o.low, 10, 6)}</code>}</dd></div>
          <div><dt>Take-profit</dt><dd>{secret ? price(secret.high) : <code>{short(o.high, 10, 6)}</code>}</dd></div>
          <div><dt>Amount</dt><dd>{secret ? `${units(secret.amount)} ${o.coin}` : o.size > 0n ? `${units(o.size)} ${o.coin}` : <code>{short(o.amount, 10, 6)}</code>}</dd></div>
        </dl>}
        {empty && <p className="bad">This order locked nothing, because the wallet held less than the amount asked for. Cancel it and place it again.</p>}
        {live && connected && !wrong && (
          <div className="acts">
            {o.state !== "Unsold" && <button type="button" className="btn main sm" disabled={!!a.busy || same || (stale && o.state === "Waiting")} onClick={() => void a.run("Starting", (say) => check(o, say))}>{o.state === "Checking" ? "Finish the check" : "Check price"}</button>}
            {o.state === "Unsold" && <button type="button" className="btn main sm" disabled={!!a.busy} onClick={() => void act("Trying the sale again", coin.market, MARKET_ABI, "alignAndSell", [coin.afterdark, BigInt(o.id)], "Done. The state above is up to date.")}>Try the sale again</button>}
            {mine && o.state !== "Checking" && <button type="button" className="btn soft sm" disabled={!!a.busy} onClick={() => void act("Cancelling the order", coin.afterdark, APP_ABI, "close", [BigInt(o.id)], "Cancelled. Your coins are back in your private balance.")}>Cancel order</button>}
          </div>
        )}
        {live && same && <p className="hint">Checked at {usd(o.price)}. The next check opens when Chainlink posts a new price. The last one was {ago(now.at)}.</p>}
        {stale && o.state === "Waiting" && <p className="hint">Chainlink's last price is {ago(now.at)}. Checks pause after 3 hours without one.</p>}
        <Status a={a} />
      </div>
    </li>
  );
}

export function Mine({ prices }: { prices: Prices }) {
  const { me, connected, wrong } = useMe();
  const orders = useMyOrders(wrong ? undefined : me);
  const read = useRead(), a = useAction();
  const [secrets, setSecrets] = useState<Record<string, Secret> | null>(null);
  const [cash, setCash] = useState<{ handle: string; value: bigint } | null>(null);
  const money = useQuery({ queryKey: ["cash", me], enabled: !!me && !wrong, refetchInterval: 15_000, queryFn: () => client.readContract({ address: CUSD, abi: TOKEN_ABI, functionName: "confidentialBalanceOf", args: [me!] }) }).data;
  const reveal = () => a.run("Sign to read your own orders. This is free", async (say) => {
    const list = orders.data ?? [];
    const purse = await client.readContract({ address: CUSD, abi: TOKEN_ABI, functionName: "confidentialBalanceOf", args: [me!] });
    say("Reading");
    const got = await read([...list.flatMap((o) => [o.amount, o.low, o.high].map((handle) => ({ handle, at: COINS[o.coin].afterdark }))), { handle: purse, at: CUSD }]);
    setSecrets(Object.fromEntries(list.map((o, i) => [key(o), { amount: got[i * 3] as bigint, low: got[i * 3 + 1] as bigint, high: got[i * 3 + 2] as bigint }])));
    setCash({ handle: purse, value: got.at(-1) as bigint });
    return null;
  });
  const shown = secrets !== null;
  return (
    <section className="list">
      <div className="head">
        <div><h1>My orders</h1><p>Your prices and amounts are encrypted. Only your wallet can read them.</p></div>
        {connected && !wrong && !!orders.data?.length && <div className="purse">
          <span>Private dollars</span><b data-testid="cash">{shown && cash && (!money || cash.handle === money) ? usd(Number(cash!.value) / 1e6, 2) : "••••••"}</b>
          <button type="button" className="btn soft sm" disabled={!!a.busy} onClick={() => (shown ? setSecrets(null) : void reveal())}>{shown ? "Hide" : "Show my numbers"}</button>
        </div>}
      </div>
      <Status a={a} />
      {!connected ? <div className="none"><p>Connect your wallet to see your orders.</p><ConnectButton /></div>
        : wrong ? <div className="none"><SwitchButton /></div>
        : orders.isError ? <p className="none bad">The network did not answer. Trying again.</p>
        : !orders.data ? <p className="none">Reading the chain…</p>
        : orders.data.length === 0 ? <div className="none"><p>You have no orders yet.</p><a className="btn main" href="#/new">Place a hidden order</a></div>
        : <ul className="cards">{orders.data.map((o) => <Card key={key(o)} o={o} now={prices?.[o.coin]} mine secret={secrets?.[key(o)]} />)}</ul>}
    </section>
  );
}

export function All({ prices }: { prices: Prices }) {
  const { me, connected } = useMe();
  const all = useStreet();
  return (
    <section className="list">
      <div className="head"><div><h1>All orders</h1><p>The latest orders, exactly as the public sees them. {connected ? "" : "Connect a wallet, then "}{connected ? "Press" : "press"} "Check price" on any order. You will learn only if it sells or keeps waiting.</p></div></div>
      {all.isError ? <p className="none bad">The network did not answer. Trying again.</p> : !all.data ? <p className="none">Reading the chain…</p>
        : <ul className="cards">{all.data.map((o) => <Card key={key(o)} o={o} now={prices?.[o.coin]} mine={!!me && me.toLowerCase() === o.owner.toLowerCase()} />)}</ul>}
    </section>
  );
}
