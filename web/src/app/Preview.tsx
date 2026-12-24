import type { Kind } from "../lib/amount";
import type { Sym } from "../lib/chain";

/** The order in one sentence, then what the owner reads next to what everyone else reads. */
export function Preview({ sym, kind, size, price, worth, done }: { sym: Sym; kind: Kind; size: string; price: string; worth: string | null; done: boolean }) {
  const type = kind === "stop" ? "Stop-loss" : "Take-profit";
  const rows = [["Sells at", price], ["Amount", `${size} ${sym}`], ["Type", type]] as const;
  return (
    <aside className="view" aria-label="Who can see your order">
      <h2>{done ? "Your order is set." : "Who can see your order"}</h2>
      <p>If {sym} {kind === "stop" ? "falls" : "rises"} to <b>{price}</b>, Afterdark sells <b>{size} {sym}</b>{worth && <> for about <b>{worth}</b></>}.</p>
      <table>
        <thead><tr><td /><th scope="col">You</th><th scope="col">Everyone else</th></tr></thead>
        <tbody>
          <tr><th scope="row">Coin</th><td>{sym}</td><td>{sym}</td></tr>
          {rows.map(([label, v]) => <tr key={label}><th scope="row">{label}</th><td>{v}</td><td>Encrypted</td></tr>)}
        </tbody>
      </table>
      <p className="hint">Your wallet address and the coin are public. The amount becomes public if the order sells.</p>
    </aside>
  );
}
