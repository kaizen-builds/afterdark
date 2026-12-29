// "Share my BTC orders": let one wallet read them until a date, and stop it again.
import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useZamaSDK } from "@zama-fhe/react-sdk";
import type { Address } from "viem";
import { COINS, short, SYMBOLS, type Sym } from "../lib/chain";
import { parseViewer, remember, sharedLink, viewers } from "../lib/share";
import { retry, Status, Tx, useAction } from "./use";

const DAYS = [1, 7, 30] as const;
const day = (seconds: number) => new Date(seconds * 1000).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

export function ShareWindow({ me, first, close }: { me: Address; first: Sym; close: () => void }) {
  const box = useRef<HTMLDialogElement>(null), sdk = useZamaSDK(), q = useQueryClient(), a = useAction();
  const [coin, setCoin] = useState<Sym>(first), [text, setText] = useState(""), [days, setDays] = useState<number>(7);
  const [tried, setTried] = useState(false), [link, setLink] = useState<string | null>(null), [copied, setCopied] = useState(false);
  useEffect(() => { box.current?.showModal(); }, []);
  const app = COINS[coin].afterdark, who = parseViewer(text, me), until = Math.ceil(Date.now() / 1000) + days * 86_400;
  const known = [...new Set([...(who.ok ? [who.address] : []), ...viewers(me, coin)].map((x) => x.toLowerCase()))] as Address[];
  /** Asked from the chain every time, because a permission ends by itself. */
  const open = useQuery({
    queryKey: ["viewers", me, coin, known.join()], enabled: known.length > 0,
    queryFn: async () => (await Promise.all(known.map(async (v) => ({ v, end: Number(await sdk.delegations.getExpiry({ contractAddress: app, delegatorAddress: me, delegateAddress: v })) })))).filter((x) => x.end > Date.now() / 1000),
  }).data ?? [];
  /** The public servers lag a little, so wait until they show the change before the list is read again. */
  const settle = async (v: Address, end: number) => {
    await retry(async () => { if (Number(await sdk.delegations.getExpiry({ contractAddress: app, delegatorAddress: me, delegateAddress: v })) !== end) throw new Error("not yet"); }, 10, 1000).catch(() => undefined);
    await q.invalidateQueries({ queryKey: ["viewers"] });
  };
  const share = () => {
    setTried(true);
    if (!who.ok) return;
    setLink(null);
    void a.run(`Sharing your ${coin} orders. Confirm in your wallet`, async () => {
      const r = await sdk.delegations.delegateDecryption({ contractAddress: app, delegateAddress: who.address, expirationDate: new Date(until * 1000) });
      remember(me, coin, who.address);
      await settle(who.address, until);
      setLink(sharedLink(window.location.origin + window.location.pathname, { owner: me, coin }));
      return <>Shared until {day(until)}. Send them the link below. <Tx hash={r.txHash}>See it on BscScan</Tx></>;
    });
  };
  const stop = (v: Address) => a.run("Stopping. Confirm in your wallet", async () => {
    const r = await sdk.delegations.revokeDelegation({ contractAddress: app, delegateAddress: v });
    setLink(null); await settle(v, 0);
    return <>Stopped. {short(v)} can no longer open your {coin} numbers. <Tx hash={r.txHash}>See it on BscScan</Tx></>;
  });
  const copy = () => navigator.clipboard.writeText(link!).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }, () => undefined);
  const bad = tried && !who.ok ? who.error : null;
  return (
    <dialog ref={box} className="wallets share" aria-labelledby="share-title" onClose={close} onClick={(e) => { if (e.target === box.current) box.current.close(); }}>
      <div>
        <header><h2 id="share-title">Share my {coin} orders</h2><button type="button" className="x" aria-label="Close" onClick={() => box.current?.close()}>×</button></header>
        <form className="pair" onSubmit={(e) => { e.preventDefault(); share(); }}>
          <div className="chips" role="group" aria-label="Coin">{SYMBOLS.map((s) => <button key={s} type="button" aria-pressed={s === coin} disabled={!!a.busy} onClick={() => { setCoin(s); setLink(null); a.clear(); }}>{s}</button>)}</div>
          <label htmlFor="viewer">Viewer's wallet address</label>
          <div className="box"><textarea id="viewer" rows={2} value={text} placeholder="0x…" autoComplete="off" spellCheck={false} disabled={!!a.busy} aria-invalid={!!bad} aria-describedby="viewer-bad" onChange={(e) => { setText(e.target.value); setLink(null); a.clear(); }} /></div>
          <p id="viewer-bad" className="field bad" role="alert">{bad}</p>
          <p className="until">Until</p>
          <div className="chips" role="group" aria-label="Until">{DAYS.map((d) => <button key={d} type="button" aria-pressed={d === days} disabled={!!a.busy} onClick={() => setDays(d)}>{d === 1 ? "1 day" : `${d} days`}</button>)}</div>
          <p className="hint">They can read both prices and the amount of <b>all your {coin} orders, old and new</b>, until {day(until)}. They cannot move your coins or cancel an order.</p>
          <p className="hint">Everyone can see that you gave this address access, but not your numbers. You can stop at any time, but they may already have read them.</p>
          <button type="submit" className="btn main" disabled={!!a.busy}>Share my {coin} orders</button>
          <Status a={a} />
          {link && <><p className="num copy">{link}</p><button type="button" className="btn" onClick={() => void copy()}>{copied ? "Copied" : "Copy link"}</button></>}
          {open.length > 0 && <ul aria-label="Who can read them now">{open.map(({ v, end }) => <li key={v}><div><span><b className="num">{short(v)}</b><small>until {day(end)}</small></span><button type="button" className="btn sm" disabled={!!a.busy} onClick={() => void stop(v)}>Stop</button></div></li>)}</ul>}
          <p className="hint">Shared from another device? Enter that address above. If it can still read your {coin} orders, you can stop it here.</p>
        </form>
      </div>
    </dialog>
  );
}
