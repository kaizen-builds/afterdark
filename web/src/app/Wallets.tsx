// One window for every wallet: the ones in this browser, the MetaMask phone app, or how to get one.
import { useEffect, useRef, useState } from "react";
import { useConnect, useConnection, useConnectors, useDisconnect, type Connector } from "wagmi";
import { renderSVG } from "uqr";
import { short } from "../lib/chain";
import { explain } from "../lib/errors";
import { forget } from "../lib/purse";
import { metaMaskApp, onPhone } from "./config";

const opener = { current: () => {} };
export const openWallets = () => opener.current();

const WAIT = 20_000, LIFE = 60_000; // how long we wait for a code, and how long MetaMask accepts one

export function WalletWindow() {
  const box = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const { address, connector, isConnected } = useConnection();
  useEffect(() => { opener.current = () => { setOpen(true); box.current?.showModal(); }; }, []);
  const close = () => box.current?.close();
  // The list closes by itself once a wallet is connected.
  const was = useRef(isConnected);
  useEffect(() => { if (isConnected && !was.current) close(); was.current = isConnected; }, [isConnected]);
  return (
    <dialog ref={box} className="wallets" aria-labelledby="wallets-title" onClose={() => setOpen(false)} onClick={(e) => { if (e.target === box.current) close(); }}>
      <div>
        <header><h2 id="wallets-title">{isConnected ? "Your wallet" : "Connect a wallet"}</h2><button type="button" className="x" aria-label="Close" onClick={close}>×</button></header>
        {open && (isConnected && address ? <Mine address={address} name={connector?.name} icon={connector?.icon} close={close} /> : <Choose />)}
      </div>
    </dialog>
  );
}

function Choose() {
  const all = useConnectors(), { connect, reset } = useConnect();
  const named = all.filter((c) => c.type === "injected" && c.id !== "injected");
  // Older wallets do not announce themselves. They only leave window.ethereum behind.
  const here = named.length ? named : "ethereum" in window ? all.filter((c) => c.id === "injected") : [];
  const [asking, setAsking] = useState<string | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [old, setOld] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const stop = useRef(() => {});
  useEffect(() => () => stop.current(), []);

  const start = (c: Connector) => {
    stop.current(); reset(); setError(null); setLink(null); setOld(false); setAsking(c.id);
    let live = true;
    stop.current = () => { live = false; };
    connect({ connector: c }, { onError: (e) => { if (live) { stop.current(); setAsking(null); setLink(null); setError(explain(e)); } } });
  };
  const metaMask = async () => {
    const c = metaMaskApp();
    let ran: ReturnType<typeof setTimeout> | undefined;
    stop.current(); setError(null); setLink(null); setOld(false); setAsking(c.id);
    // Without this, a code nobody scanned blocks the next one.
    let left = false;
    stop.current = () => { left = true; };
    await c.disconnect().catch(() => undefined);
    if (left) return;
    const got = (m: { type: string; data?: unknown }) => {
      if (m.type !== "display_uri") return;
      clearTimeout(late); setLink(String(m.data)); setOld(false); ran = setTimeout(() => setOld(true), LIFE);
    };
    start(c);
    const halt = stop.current;
    c.emitter.on("message", got);
    const late = setTimeout(() => { stop.current(); setAsking(null); setError("MetaMask did not answer. An ad blocker or your network may be blocking it. Try again, or use a wallet in this browser."); }, WAIT);
    stop.current = () => { halt(); clearTimeout(late); clearTimeout(ran); c.emitter.off("message", got); };
  };
  const back = () => { stop.current(); reset(); setAsking(null); setLink(null); setError(null); };
  const copy = (text: string) => navigator.clipboard.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }, () => undefined);

  if (asking === "metaMaskSDK") return (
    <div className="pair">
      {!link ? <p className="busy" role="status"><span className="blink" aria-hidden="true" />{onPhone ? "Opening MetaMask" : "Getting a code"}</p>
        : old ? <><p role="status">{onPhone ? "This request is one minute old, so MetaMask will not take it any more." : "This code is one minute old, so MetaMask will not take it any more."} If MetaMask is already asking you, say yes there. If you said yes and nothing happened here, an ad blocker may be in the way.</p>
          <button type="button" className="btn main" onClick={() => void metaMask()}>{onPhone ? "Ask MetaMask again" : "Get a new code"}</button></>
        : onPhone ? <><p>Say yes in MetaMask, then come back here.</p><a className="btn main" href={link}>Open MetaMask</a></>
        : <><div className="qr" role="img" aria-label="QR code for MetaMask on your phone" dangerouslySetInnerHTML={{ __html: renderSVG(link, { border: 0 }) }} />
          <p>Open MetaMask on your phone and scan this with its scanner. The code lasts one minute.</p></>}
      <p className="hint">MetaMask may also list Ethereum. Afterdark only uses BNB Chain testnet.</p>
      <div className="ways"><button type="button" className="link" onClick={back}>Back</button></div>
    </div>
  );
  // Inside a wallet's own browser on a phone, that wallet is the only one that can answer.
  const more = !(onPhone && here.length), page = window.location.origin + window.location.pathname;
  return (
    <>
      <ul>
        {here.map((c) => <li key={c.uid}><button type="button" disabled={!!asking} onClick={() => start(c)}>
          {c.icon ? <img src={c.icon.trim()} alt="" width="32" height="32" /> : <i aria-hidden="true" />}
          <b>{c.id === "injected" ? "Browser wallet" : c.name}</b><small>{asking === c.id ? "Look at your wallet" : "In this browser"}</small></button></li>)}
        {more && <li><button type="button" disabled={!!asking} onClick={() => void metaMask()}><i className="ph" aria-hidden="true" /><b>{onPhone ? "MetaMask" : "MetaMask phone app"}</b><small>{onPhone ? "Opens the app" : "QR code"}</small></button></li>}
        {!here.length && !onPhone && [["MetaMask", "https://metamask.io/download/"], ["Rabby", "https://rabby.io/"]].map(([n, href]) => <li key={n}><a href={href} target="_blank" rel="noreferrer"><i aria-hidden="true" /><b>{n}</b><small>Install, then reload</small></a></li>)}
      </ul>
      {error && <p className="bad" role="alert">{error}</p>}
      {onPhone && !here.length && <p className="hint">Another wallet, such as Trust or OKX? Open this page in the browser inside that app. <button type="button" className="link" onClick={() => void copy(page)}>{copied ? "Copied" : "Copy this page's link"}</button></p>}
      <p className="hint">Connecting only shows us your address. It moves nothing and costs nothing.</p>
    </>
  );
}

function Mine({ address, name, icon, close }: { address: string; name: string | undefined; icon: string | undefined; close: () => void }) {
  const { disconnect } = useDisconnect(), { status } = useConnection();
  const [copied, setCopied] = useState(false), [leaving, setLeaving] = useState(false);
  // Just after a page load wagmi is still restoring the wallet, and drops a disconnect. So we wait for it.
  useEffect(() => { if (leaving && status === "connected") { forget(); disconnect(); close(); } }, [leaving, status]);
  const copy = () => navigator.clipboard.writeText(address).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }, () => undefined);
  return (
    <div className="pair">
      <p className="who">{icon && <img src={icon.trim()} alt="" width="32" height="32" />}<span><b className="num">{short(address)}</b><small>{name === "Injected" ? "Browser wallet" : name}</small></span></p>
      <button type="button" className="btn" onClick={() => void copy()}>{copied ? "Copied" : "Copy address"}</button>
      <button type="button" className="btn" disabled={leaving} onClick={() => setLeaving(true)}>{leaving ? "Disconnecting" : "Disconnect"}</button>
    </div>
  );
}
