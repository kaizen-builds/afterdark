import { useCallback, useEffect, useState } from "react";
import { COINS, EXPLORER, short, SYMBOLS } from "../lib/chain";
import { sharedFrom, type Shared } from "../lib/share";
import { ConnectButton, useMe, useMyOrders, usePrices } from "./use";
import { Book, type View } from "./Orders";
import { Desk } from "./Ticket";
import { openWallets, WalletWindow } from "./Wallets";

/** One screen: the market, the ticket, and the orders under the chart. #/orders, #/all and #/shared/… open the table. */
export function App() {
  const { me, connected } = useMe();
  const prices = usePrices();
  const [view, setView] = useState<View | null>(null);
  const [from, setFrom] = useState<Shared | null>(null);
  const live = useMyOrders(me).data?.filter((o) => o.state !== "Sold" && o.state !== "Closed").length ?? 0;
  const go = useCallback(() => {
    const to = window.location.hash === "#/orders" ? "mine" : window.location.hash === "#/all" ? "all" : sharedFrom(window.location.hash) ? "shared" : null;
    if (to === "shared") setFrom(sharedFrom(window.location.hash));
    if (to) setView(to);
    if (to) document.getElementById("book")?.scrollIntoView({ block: "start" }); else window.scrollTo(0, 0);
  }, []);
  useEffect(() => {
    if (window.location.hash.length > 2) go();
    // A second click on the same link does not change the address, so clicks count too.
    const click = (e: MouseEvent) => { if ((e.target as Element).closest('a[href^="#/"]')) setTimeout(go); };
    document.addEventListener("click", click);
    window.addEventListener("hashchange", go);
    return () => { document.removeEventListener("click", click); window.removeEventListener("hashchange", go); };
  }, [go]);
  return (
    <>
      <header className="bar">
        <a className="logo" href="/"><img src="/logo.svg" alt="Afterdark" width="161" height="25" /></a>
        <nav aria-label="Main"><a href="#/new">New order</a><a href="#/orders">Orders{live > 0 && <small>{live}</small>}</a><a href="/#faq">Questions</a></nav>
        <span className="net">BNB Chain testnet, test money</span>
        {connected && me
          ? <button type="button" className="btn sm" title="Your wallet" onClick={openWallets}>{short(me)}</button>
          : <ConnectButton className="btn main sm" label="Connect" />}
      </header>
      <main><Desk prices={prices}><Book prices={prices} view={view ?? (connected ? "mine" : "all")} setView={setView} from={from} /></Desk></main>
      <WalletWindow />
      <footer>
        <p>Test money only, unaudited. The test coins and pools are ours. USDC and cUSDC are Zama's test versions. None of it is worth anything.</p>
        <p className="codes">Contracts on BscScan: {SYMBOLS.map((s) => <a key={s} href={`${EXPLORER}/address/${COINS[s].afterdark}`} target="_blank" rel="noreferrer">{s} <span className="num">{short(COINS[s].afterdark)}</span></a>)}</p>
        <p>Build {__BUILD_ID__}</p>
      </footer>
    </>
  );
}
