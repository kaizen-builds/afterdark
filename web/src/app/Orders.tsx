import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useZamaSDK } from "@zama-fhe/react-sdk";
import { UnshieldAlreadyFinalizedError } from "@zama-fhe/sdk";
import { parseEventLogs } from "viem";
import { APP_ABI, client, COINS, CUSD, MARKET_ABI, MAX_PRICE_AGE, PRICE_ABI, short, TOKEN_ABI, usd, type Order, type Price, type StateName, type Sym } from "../lib/chain";
import { NO_HIGH, NO_LOW, units } from "../lib/amount";
import { explain } from "../lib/errors";
import { signedPrice, type Signed } from "../lib/live";
import { kept } from "../lib/purse";
import type { Shared } from "../lib/share";
import { ShareWindow } from "./Share";
import { Ago, balanceOf, carry, ConnectButton, retry, Status, SwitchButton, Tx, useAction, useMe, useMyOrders, useRead, useReadShared, useRefresh, useSend, useStreet } from "./use";

type Prices = Record<Sym, Price> | undefined;
type Secret = { amount: bigint; low: bigint; high: bigint };
const WORD: Record<StateName, string> = { None: "", Waiting: "Waiting", Checking: "Checking", Unsold: "Reached, not sold", Sold: "Sold", Closed: "Cancelled" };
const price = (v: bigint) => (v === NO_LOW || v === NO_HIGH ? "Not set" : usd(Number(v) / 1e8));
const key = (o: Order) => `${o.coin}-${o.id}`;

/** Everything anyone can do to an order after it is placed. */
function useCheck() {
  const sdk = useZamaSDK(), send = useSend(), refresh = useRefresh();
  return async (o: Order, say: (s: string) => void) => {
    const coin = COINS[o.coin], ids = [BigInt(o.id)];
    let request = o.request;
    if (o.state === "Waiting") {
      say("Getting Chainlink's latest signed price");
      // Without it the order is still checked, against the last price the contract was given.
      const signed: Signed | null = await retry(() => signedPrice(o.coin), 3, 1500).catch(() => null);
      say("Step 1 of 2: compare the prices. Confirm in your wallet");
      const r = await send(signed
        ? { address: coin.price, abi: PRICE_ABI, functionName: "postAndCheck", args: [signed, coin.afterdark, ids] }
        : { address: coin.afterdark, abi: APP_ABI, functionName: "check", args: [ids] });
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
    return sold ? <>A price was reached. Sold for {usd(Number(sold.args.proceeds) / 1e6, 2)} in test money. The owner receives it as cUSDC, a private dollar balance. <Tx hash={r.transactionHash}>See it on BscScan</Tx></>
      : "The price was reached, but the sale would have paid too little. Try the sale again, or cancel and get the coins back.";
  };
}

function Row({ o, now, mine, own, secret, stay, look }: { look: boolean; stay: () => void; o: Order; now: Price | undefined; mine: boolean; own: boolean; secret?: Secret | undefined }) {
  const a = useAction(), check = useCheck(), send = useSend(), refresh = useRefresh();
  const { me, connected, wrong } = useMe();
  const coin = COINS[o.coin], same = !!now && o.state === "Waiting" && Number(o.roundId) >= now.at;
  const stale = !!now && Date.now() / 1000 - now.at > MAX_PRICE_AGE;
  const act = (label: string, address: `0x${string}`, abi: readonly unknown[], functionName: string, args: readonly unknown[], done: string, then?: () => Promise<void>) =>
    a.run(`${label}. Confirm in your wallet`, async () => { await send({ address, abi, functionName, args }); await then?.(); await refresh(); return done; });
  const cancel = async () => {
    const from = me && await balanceOf(me, coin).catch(() => null), had = me && from ? kept(me, o.coin, from) : null;
    const back = o.state === "Waiting" && secret ? secret.amount : null, least = (had?.value ?? 0n) + (back ?? 0n);
    await act("Cancelling the order", coin.afterdark, APP_ABI, "close", [BigInt(o.id)], "Cancelled. Your test coins are back in your private balance.",
      async () => { if (me && from && least > 0n) await carry(me, coin, from, least, !!had?.exact && back !== null); });
  };
  const live = o.state === "Waiting" || o.state === "Checking" || o.state === "Unsold";
  const open = o.state === "Waiting" || o.state === "Checking", ask = o.state === "Checking" ? "Finish the check" : "Check price";
  const empty = secret && secret.amount === 0n && live;
  const code = (h: string) => <code>{short(h, 6, 4)}</code>;
  return (
    <li className={`row ${o.state === "Closed" ? "past" : ""}`} data-testid={key(o)}>
      <div className="id"><b>{o.coin}</b> <span>#{o.id}</span>{!own && <small className={mine ? "" : "num"}>{mine ? "You" : short(o.owner)}</small>}</div>
      <div data-h="Stop-loss">{secret ? <span className="num">{price(secret.low)}</span> : code(o.low)}</div>
      <div data-h="Take-profit">{secret ? <span className="num">{price(secret.high)}</span> : code(o.high)}</div>
      <div data-h="Amount">{secret ? <span className="num">{units(secret.amount)} test {o.coin}</span> : o.size > 0n ? <span className="num">{units(o.size)} test {o.coin}</span> : code(o.amount)}</div>
      <div data-h="Status" className="state"><span className={`pill ${o.state}`}>{WORD[o.state]}</span>{o.state === "Sold" && <span><b className="num">{usd(Number(o.proceeds) / 1e6, 2)}</b> <small>test dollars</small></span>}</div>
      <div className="acts">{!look && <>
        {!connected && open && <ConnectButton className="btn sm" label={ask} first={stay} />}
        {connected && wrong && open && <SwitchButton className="btn sm" label={ask} />}
        {live && connected && !wrong && <>
          {o.state !== "Unsold" && <button type="button" className="btn sm" disabled={!!a.busy || same || (stale && o.state === "Waiting")} title={same ? "Already checked at this price" : undefined} onClick={() => void a.run("Starting", (say) => check(o, say))}>{ask}</button>}
          {o.state === "Unsold" && <button type="button" className="btn sm" disabled={!!a.busy} onClick={() => void act("Trying the sale again", coin.market, MARKET_ABI, "alignAndSell", [coin.afterdark, BigInt(o.id)], "Done. The state above is up to date.")}>Try the sale again</button>}
          {mine && o.state !== "Checking" && <button type="button" className="btn sm" disabled={!!a.busy} aria-label="Cancel order" onClick={() => void cancel()}>Cancel</button>}
        </>}
      </>}</div>
      <div className="note">
        {empty && <p className="bad">This order locked nothing, because the wallet held less than the amount asked for. Cancel it and place it again.</p>}
        {live && connected && same && !look && <p className="hint">Already checked at {usd(o.price)}, Chainlink's newest price. The button opens again at the next price, usually in about a minute.</p>}
        {o.state === "Waiting" && !(connected && same && !look) && <p className="hint">{o.roundId === 0n ? "Not checked yet." : <>Last checked at {usd(o.price)}, Chainlink's price from <Ago at={Number(o.roundId)} />. Not reached.</>}</p>}
        {mine && connected && !wrong && o.state === "Checking" && <p className="hint">A check is running. Once it is finished, you can cancel again if it did not sell.</p>}
        {stale && o.state === "Waiting" && <p className="hint">Chainlink's last price is <Ago at={now.at} />. Checks pause after 3 hours without one.</p>}
        <Status a={a} />
      </div>
    </li>
  );
}

export type View = "mine" | "all" | "shared";
const SHORT = 6; // orders shown before "Show all"
const heads = <div className="row heads" aria-hidden="true"><span>Order</span><span>Stop-loss</span><span>Take-profit</span><span>Amount</span><span>Status</span><span /></div>;
/** The table under the chart: your own orders, someone's who let you read them, or everyone's exactly as the public sees them. */
export function Book({ prices, view, setView, from }: { prices: Prices; view: View; setView: (v: View) => void; from: Shared | null }) {
  const { me, connected, wrong } = useMe();
  const own = useMyOrders(wrong ? undefined : me), all = useStreet();
  const theirs = useMyOrders(view === "shared" ? from?.owner : undefined);
  const read = useRead(), readShared = useReadShared(), a = useAction(), b = useAction(), [whole, setWhole] = useState(false), [sharing, setSharing] = useState(false);
  const [opened, setOpened] = useState<{ of: string; got: Record<string, Secret> } | null>(null);
  const [secrets, setSecrets] = useState<Record<string, Secret> | null>(null);
  const [cash, setCash] = useState<{ handle: string; value: bigint } | null>(null);
  const money = useQuery({ queryKey: ["cash", me], enabled: !!me && !wrong, refetchInterval: 15_000, queryFn: () => client.readContract({ address: CUSD, abi: TOKEN_ABI, functionName: "confidentialBalanceOf", args: [me!] }) }).data;
  const reveal = () => a.run("Sign to read your own orders. This is free", async (say) => {
    const list = own.data ?? [];
    const purse = await client.readContract({ address: CUSD, abi: TOKEN_ABI, functionName: "confidentialBalanceOf", args: [me!] });
    const got = await read([...list.flatMap((o) => [o.amount, o.low, o.high].map((handle) => ({ handle, at: COINS[o.coin].afterdark }))), { handle: purse, at: CUSD }], say);
    setSecrets(Object.fromEntries(list.map((o, i) => [key(o), { amount: got[i * 3] as bigint, low: got[i * 3 + 1] as bigint, high: got[i * 3 + 2] as bigint }])));
    setCash({ handle: purse, value: got.at(-1) as bigint });
    return null;
  });
  const guest = view === "shared" && !!from, self = guest && me?.toLowerCase() === from.owner.toLowerCase();
  const of = guest ? `${from.owner}-${from.coin}-${me}`.toLowerCase() : "", open = opened?.of === of ? opened.got : null;
  const openTheirs = () => b.run("Sign to read the orders shared with you. This is free", async (say) => {
    const list = (theirs.data ?? []).filter((o) => o.coin === from!.coin);
    const got = await readShared(from!.owner, COINS[from!.coin].afterdark, list.flatMap((o) => [o.amount, o.low, o.high]), say);
    setOpened({ of, got: Object.fromEntries(list.map((o, i) => [key(o), { amount: got[i * 3]!, low: got[i * 3 + 1]!, high: got[i * 3 + 2]! }])) });
    return null;
  });
  const sdk = useZamaSDK(), refresh = useRefresh();
  const half = useQuery({ queryKey: ["half", me], enabled: !!me && !wrong, queryFn: () => sdk.createWrappedToken(CUSD).getPendingUnshield() }).data;
  /** Zama's own two steps: take the money out of the private balance, then prove how much it was. */
  const withdraw = () => a.run("Getting ready", async (say) => {
    const token = sdk.createWrappedToken(CUSD);
    if (!half) {
      say("Sign to read your own balance. This is free");
      if ((await read([{ handle: money!, at: CUSD }], say))[0] === 0n) return "Your private balance is empty. There is nothing to withdraw.";
    }
    let out = !!half; // the money has left the private balance
    const steps = { onUnwrapSubmitted: () => { out = true; say("Zama is reading how much you take out"); }, onFinalizing: () => say("Step 2 of 2: receive your test USDC. Confirm in your wallet") };
    if (half) { say("Finishing your last withdrawal. Confirm in your wallet"); }
    else say("Step 1 of 2: take the money out of your private balance. Confirm in your wallet");
    const r = await (half ? token.resumeUnshield(half, steps) : token.unshieldAll(steps)).catch((e: unknown) => {
      if (e instanceof UnshieldAlreadyFinalizedError) return null; // anyone may do the second step, and someone did
      throw out ? new Error(`${explain(e).replace(" Nothing was sent.", "")} Your money is safe. Press "Finish withdrawal" to receive it.`) : e;
    }).finally(() => { setSecrets(null); void refresh(); });
    return <>Done. It is plain test USDC in your wallet now, and everyone can see it. {r && <Tx hash={r.txHash}>See it on BscScan</Tx>}</>;
  });
  // A balance that was never paid into has no code at all. One that is known to be empty needs no button.
  const paid = !!money && BigInt(money) !== 0n && !(cash?.handle === money && cash.value === 0n);
  const shown = secrets !== null, mine = view === "mine", orders = mine ? own : guest ? theirs : all;
  // A row once shown stays, so an order that ends and moves down the list keeps its message.
  const seen = useRef(new Set<string>());
  const rows = guest ? orders.data?.filter((o) => o.coin === from.coin) : orders.data;
  const list = (rows ?? []).filter((o, i) => whole || i < SHORT || seen.current.has(key(o)));
  useEffect(() => { for (const o of list) seen.current.add(key(o)); });
  return (
    <section className="book" id="book" aria-label="Orders">
      <div className="tabs">
        <div role="group" aria-label="Which orders"><button type="button" aria-pressed={mine} onClick={() => setView("mine")}>My orders</button><button type="button" aria-pressed={!mine && !guest} onClick={() => setView("all")}>All orders</button>{from && <button type="button" aria-pressed={guest} onClick={() => setView("shared")}>Shared with me</button>}</div>
        {mine && connected && !wrong && (!!own.data?.length || !!half || paid) && <div className="purse">
          <span>Private cUSDC</span> <b className="num" data-testid="cash">{shown && cash && (!money || cash.handle === money) ? usd(Number(cash.value) / 1e6, 2) : "••••••"}</b>
          <button type="button" className="btn sm" disabled={!!a.busy} onClick={() => (shown ? setSecrets(null) : void reveal())}>{shown ? "Hide" : "Show my numbers"}</button>
          {!!own.data?.length && <button type="button" className="btn sm" onClick={() => setSharing(true)}>Share</button>}
          {(half || paid) && <button type="button" className="btn sm" disabled={!!a.busy} onClick={() => void withdraw()}>{half ? "Finish withdrawal" : "Withdraw"}</button>}
        </div>}
        {guest && connected && !wrong && !self && !!rows?.length && <div className="purse"><button type="button" className="btn sm" disabled={!!b.busy} onClick={() => (open ? setOpened(null) : void openTheirs())}>{open ? "Hide" : "Show their numbers"}</button></div>}
      </div>
      {sharing && me && <ShareWindow me={me} first={own.data?.[0]?.coin ?? "BTC"} close={() => setSharing(false)} />}
      <p className="hint">{guest ? `The ${from.coin} orders of ${short(from.owner)}. Only a wallet they gave access to can open the numbers.` : mine ? "Cancel gives your test coins back until an order sells, except while a check is running. Checking a price costs a little test BNB." : "This is what everyone sees. The list holds the newest 6 orders of each coin. Anyone can check one, for a little test BNB. If one of its prices is reached, it sells."}{mine && paid && " Withdraw turns cUSDC into plain test USDC, and that amount is public."}</p>
      {mine && <Status a={a} />}{guest && <Status a={b} />}
      {mine && !connected ? <div className="none"><p>Connect your wallet to see your orders. With <b>Share</b>, you can let another wallet read them until a date you pick.</p><ConnectButton className="btn sm" /></div>
        : guest && !connected ? <div className="none"><p>Connect the wallet they shared with.</p><ConnectButton className="btn sm" first={() => setView("shared")} /></div>
        : self ? <p className="none">This is your own link. Send it to the person you shared with.</p>
        : (mine || guest) && wrong ? <div className="none"><SwitchButton /></div>
        : orders.isError ? <p className="none bad">The network did not answer. Trying again.</p>
        : !rows ? <><p className="sr" role="status">Loading orders</p>{heads}<ul aria-hidden="true">{Array.from({ length: SHORT }, (_, i) => <li key={i} className="row skel"><div className="id" /><div /><div /><div /><div className="state" /><div className="acts" /></li>)}</ul></>
        : rows.length === 0 ? <p className="none">{guest ? `This wallet has no ${from.coin} orders.` : "You have no orders yet. Set your prices and place one. After that you can press Share here, to let another wallet read your orders until a date you pick."}</p>
        : <>
          {heads}
          <ul>{list.map((o) => <Row key={key(o)} look={guest} o={o} now={prices?.[o.coin]} own={mine} stay={() => setView("all")} mine={!!me && me.toLowerCase() === o.owner.toLowerCase()} secret={mine ? secrets?.[key(o)] : guest ? open?.[key(o)] : undefined} />)}</ul>
          {list.length < rows.length && <button type="button" className="btn sm more" onClick={() => setWhole(true)}>Show all {rows.length}</button>}
        </>}
    </section>
  );
}
