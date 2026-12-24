// One window for every wallet: the ones in this browser, a phone wallet by QR code, or how to get one.
import { useEffect, useRef, useState } from "react";
import { useConnect, useConnection, useConnectors, useDisconnect, type Connector } from "wagmi";
import { renderSVG } from "uqr";
import { short } from "../lib/chain";
import { explain } from "../lib/errors";
import { phoneWallet } from "./config";

const opener = { current: () => {} };
export const openWallets = () => opener.current();

const onPhone = () => /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
const WAIT = 20_000;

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
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const stop = useRef(() => {});
  useEffect(() => () => stop.current(), []);

  const start = (c: Connector) => {
    stop.current(); reset(); setError(null); setLink(null); setAsking(c.id);
    let live = true;
    stop.current = () => { live = false; };
    connect({ connector: c }, { onError: (e) => { if (live) { setAsking(null); setLink(null); setError(explain(e)); } } });
  };
  const phone = () => {
    const c = phoneWallet();
    const got = (m: { type: string; data?: unknown }) => { if (m.type === "display_uri") { clearTimeout(late); setLink(String(m.data)); } };
    start(c);
    const halt = stop.current;
    c.emitter.on("message", got);
    const late = setTimeout(() => { stop.current(); setAsking(null); setError("No code arrived. An ad blocker or your network may be blocking it. Try again, or use a wallet in this browser."); }, WAIT);
    stop.current = () => { halt(); clearTimeout(late); c.emitter.off("message", got); };
  };
  const back = () => { stop.current(); reset(); setAsking(null); setLink(null); setError(null); };
  const copy = () => navigator.clipboard.writeText(link!).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }, () => undefined);

  if (asking === "walletConnect") return (
    <div className="pair">
      {link ? <>
        {onPhone()
          ? <><p>Open your wallet app and accept the connection.</p>
            <a className="btn main" href={`https://metamask.app.link/wc?uri=${encodeURIComponent(link)}`}>Open MetaMask</a><a className="btn" href={link}>Open another wallet app</a></>
          : <><div className="qr" role="img" aria-label="QR code for your phone wallet" dangerouslySetInnerHTML={{ __html: renderSVG(link, { border: 0 }) }} /><p>Scan this with the wallet app on your phone, not with the camera.</p></>}
        <p className="hint">The wallet has to support BNB Chain testnet. MetaMask does.</p>
      </> : <p className="busy" role="status"><span className="blink" aria-hidden="true" />{onPhone() ? "Preparing the connection" : "Getting a code"}</p>}
      <div className="ways"><button type="button" className="link" onClick={back}>Back</button>{link && <button type="button" className="link" onClick={() => void copy()}>{copied ? "Copied" : "Copy the link"}</button>}</div>
    </div>
  );
  const page = window.location.host + window.location.pathname;
  return (
    <>
      <ul>
        {here.map((c) => <li key={c.uid}><button type="button" disabled={!!asking} onClick={() => start(c)}>
          {c.icon ? <img src={c.icon.trim()} alt="" width="32" height="32" /> : <i aria-hidden="true" />}
          <b>{c.id === "injected" ? "Browser wallet" : c.name}</b><small>{asking === c.id ? "Look at your wallet" : "In this browser"}</small></button></li>)}
        <li><button type="button" disabled={!!asking} onClick={phone}><i className="ph" aria-hidden="true" /><b>{onPhone() ? "Wallet app" : "Phone wallet"}</b><small>{onPhone() ? "On this phone" : "QR code"}</small></button></li>
        {!here.length && (onPhone()
          ? <li><a href={`https://metamask.app.link/dapp/${page}`}><i aria-hidden="true" /><b>MetaMask browser</b><small>Open this page there</small></a></li>
          : [["MetaMask", "https://metamask.io/download/"], ["Rabby", "https://rabby.io/"]].map(([n, href]) => <li key={n}><a href={href} target="_blank" rel="noreferrer"><i aria-hidden="true" /><b>{n}</b><small>Install, then reload</small></a></li>))}
      </ul>
      {error && <p className="bad" role="alert">{error}</p>}
      <p className="hint">Connecting only shows us your address. It moves nothing and costs nothing.</p>
    </>
  );
}

function Mine({ address, name, icon, close }: { address: string; name: string | undefined; icon: string | undefined; close: () => void }) {
  const { disconnect } = useDisconnect();
  const [copied, setCopied] = useState(false);
  const copy = () => navigator.clipboard.writeText(address).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }, () => undefined);
  return (
    <div className="pair">
      <p className="who">{icon && <img src={icon.trim()} alt="" width="32" height="32" />}<span><b className="num">{short(address)}</b><small>{name === "Injected" ? "Browser wallet" : name === "WalletConnect" ? "Phone wallet" : name}</small></span></p>
      <button type="button" className="btn" onClick={() => void copy()}>{copied ? "Copied" : "Copy address"}</button>
      <button type="button" className="btn" onClick={() => { disconnect(); close(); }}>Disconnect</button>
    </div>
  );
}
