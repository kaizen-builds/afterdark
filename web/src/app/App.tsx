import { useEffect, useState } from "react";
import { useDisconnect } from "wagmi";
import { ago, COINS, EXPLORER, short, SYMBOLS, usd } from "../lib/chain";
import { ConnectButton, useMe, useMyOrders, usePrices } from "./use";
import { Mine, Street } from "./Orders";
import { Ticket } from "./Ticket";

const TABS = [["hide", "Hide a stop"], ["orders", "My orders"], ["street", "The street"]] as const;
type Tab = (typeof TABS)[number][0];
const tabNow = (): Tab => TABS.find(([t]) => window.location.hash === `#/${t}`)?.[0] ?? "hide";

export function App() {
  const [tab, setTab] = useState<Tab>(tabNow);
  useEffect(() => {
    const go = () => { setTab(tabNow()); window.scrollTo(0, 0); };
    window.addEventListener("hashchange", go);
    return () => window.removeEventListener("hashchange", go);
  }, []);
  const { me, connected } = useMe();
  const { disconnect } = useDisconnect();
  const prices = usePrices();
  const live = useMyOrders(me).data?.filter((o) => o.state !== "Sold" && o.state !== "Closed").length ?? 0;
  return (
    <>
      <header className="bar">
        <a className="logo" href="/" aria-label="Afterdark home"><span className="pane" aria-hidden="true"><i /><i /><i /><i /></span><span className="word">Afterdark</span></a>
        <nav aria-label="Main">
          {TABS.map(([t, label]) => <a key={t} href={`#/${t}`} aria-current={tab === t ? "page" : undefined}>{label}{t === "orders" && live > 0 && <small>{live}</small>}</a>)}
        </nav>
        {connected && me
          ? <button type="button" className="btn ghost sm" title="Disconnect" onClick={() => disconnect()}>{short(me)}</button>
          : <ConnectButton className="btn lamp sm" label="Connect" />}
      </header>
      <main>
        {tab === "hide" && <Ticket prices={prices} />}
        {tab === "orders" && <Mine prices={prices} />}
        {tab === "street" && <Street prices={prices} />}
      </main>
      <footer>
        <p>{prices ? SYMBOLS.map((s) => <span key={s}>{s} <b>{usd(prices[s].usd)}</b> {ago(prices[s].at)}</span>) : <span>Reading Chainlink…</span>}</p>
        <p>BNB Chain testnet. Test money only, unaudited. {SYMBOLS.map((s, i) => <span key={s}>{i > 0 && ", "}<a href={`${EXPLORER}/address/${COINS[s].afterdark}`} target="_blank" rel="noreferrer">{s} contract</a></span>)}. Build {__BUILD_ID__}</p>
      </footer>
    </>
  );
}
