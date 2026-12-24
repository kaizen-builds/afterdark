// The building beside the ticket. Your window moves as you change the price,
// and one switch shows what the street would see.
import { useEffect, useState } from "react";
import { usd } from "../lib/chain";
import type { Kind } from "../lib/amount";

const ROWS = 13, COLS = 6;
export function Tower(p: { usdNow: number | undefined; pct: number; kind: Kind; sym: string; size: string; price: string; fresh: string; hidden: boolean }) {
  const [street, setStreet] = useState(false);
  useEffect(() => { if (p.hidden) setStreet(true); }, [p.hidden]); // the light goes off as soon as the order is placed
  const span = Math.max(10, Math.ceil((Math.abs(p.pct) * 1.25) / 5) * 5); // percent covered by the building
  const nowRow = p.kind === "stop" ? 1 : ROWS - 2;
  const per = span / (ROWS - 3);
  const row = Math.min(ROWS - 1, Math.max(0, Math.round(nowRow - p.pct / per)));
  const at = (r: number) => (p.usdNow ? usd(p.usdNow * (1 + ((nowRow - r) * per) / 100)) : "");
  return (
    <section className="view" aria-label="What others see">
      <div className="seg" role="group" aria-label="Whose view">
        <button type="button" aria-pressed={!street} onClick={() => setStreet(false)}>What you see</button>
        <button type="button" aria-pressed={street} onClick={() => setStreet(true)}>What the street sees</button>
      </div>
      <div className="house" aria-hidden="true">
        {Array.from({ length: ROWS }, (_, r) => (
          <div className="fl" key={r}>
            <span>{r % 2 === nowRow % 2 ? at(r) : ""}</span>
            {Array.from({ length: COLS }, (_, c) => <i key={c} className={r === row && c === 3 && !street ? "me" : ""} />)}
            {r === nowRow && <b className="now">{p.sym} now</b>}
          </div>
        ))}
      </div>
      <p className="says">{street
        ? <>An address placed {p.sym === "ETH" ? "an" : "a"} {p.sym} order. The price, the size and the type are <strong>encrypted</strong>. That is all.</>
        : <>{p.kind === "stop" ? "Stop-loss" : "Take-profit"}: sell <strong>{p.size} {p.sym}</strong> at <strong>{p.price}</strong>.{p.fresh && <> Chainlink's last price: {p.fresh}.</>}</>}</p>
    </section>
  );
}
