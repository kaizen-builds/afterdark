import type { Sym } from "../lib/chain";

/** The order in one sentence, then what the owner reads next to what everyone else reads. */
export function Preview({ sym, size, low, high, done }: { sym: Sym; size: string; low: string | null; high: string | null; done: boolean }) {
  const rows = [["Stop-loss", low ?? "Not set"], ["Take-profit", high ?? "Not set"], ["Amount", `${size} ${sym}`]] as const;
  return (
    <aside className="view" aria-label="Who can see your order">
      <h2>{done ? "Your order is set." : "Who can see your order"}</h2>
      {(low || high) && <p>Sells <b>{size} {sym}</b> if the price {low && <>falls to <b>{low}</b></>}{low && high && " or "}{high && <>rises to <b>{high}</b></>}{low && high && ", whichever comes first"}.</p>}
      <table>
        <thead><tr><td /><th scope="col">You</th><th scope="col">Everyone else</th></tr></thead>
        <tbody>
          <tr><th scope="row">Coin</th><td>{sym}</td><td>{sym}</td></tr>
          {rows.map(([label, v]) => <tr key={label}><th scope="row">{label}</th><td>{v}</td><td>Encrypted</td></tr>)}
        </tbody>
      </table>
      <p className="hint">Nobody can tell if you set one price or both. Your wallet address and the coin are public. The amount becomes public if the order sells.</p>
    </aside>
  );
}
