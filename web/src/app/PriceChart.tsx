import { useEffect, useRef, useState } from "react";
import { usd, type Sym } from "../lib/chain";
import { lastDay, nearest, range, ticks, type Point } from "../lib/chart";
import { useHistory } from "./use";

const H = 300, TOP = 14, FOOT = 28, SIDE = 72;
const clock = (at: number) => new Date(at * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

/** Real Chainlink prices for the last 24 hours, with the two prices being typed. Those two never leave this screen. */
export function PriceChart({ sym, now, low, high }: { sym: Sym; now: Point | undefined; low: number | null; high: number | null }) {
  const past = useHistory(sym);
  const box = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(0);
  const [on, setOn] = useState<number | null>(null);
  useEffect(() => {
    const o = new ResizeObserver(([e]) => setW(Math.round(e!.contentRect.width)));
    o.observe(box.current!);
    return () => o.disconnect();
  }, []);
  useEffect(() => setOn(null), [sym]);

  const at = Date.now() / 1000;
  const day = past.data && now ? lastDay([...past.data.filter((p) => p.at < now.at), now], at) : [];
  const ready = day.length > 1 && W > 0;
  const values = day.map((p) => p.usd), change = ready ? (values.at(-1)! / values[0]! - 1) * 100 : 0;

  let art = null, tip = null;
  if (ready) {
    const { lo, hi } = range(day, [low, high]), t0 = day[0]!.at, right = W - SIDE, base = H - FOOT;
    const x = (t: number) => ((t - t0) / (at - t0)) * right;
    const y = (v: number) => TOP + ((hi - v) / (hi - lo)) * (base - TOP);
    const line = day.map((p, i) => `${i ? "L" : "M"}${x(p.at).toFixed(1)} ${y(p.usd).toFixed(1)}`).join("");
    const levels = [["high", "Take-profit", high], ["low", "Stop-loss", low]] as const;
    const hit = on === null ? null : day[on]!;
    const last = values.at(-1)!;
    const used = levels.flatMap(([, , v]) => (v !== null && v >= lo && v <= hi ? [y(v)] : [])).concat(y(last));
    art = (
      <svg width={W} height={H} aria-hidden="true">
        {ticks(lo, hi).map((v) => <g key={v}><line className="grid" x1={0} x2={right} y1={y(v)} y2={y(v)} />{used.every((u) => Math.abs(u - y(v)) > 20) && <text x={W} y={y(v) + 5} textAnchor="end">{usd(v)}</text>}</g>)}
        {(W > 560 ? [0.25, 0.5, 0.75] : [0.5]).map((f) => <text key={f} x={f * right} y={H - 6} textAnchor="middle">{clock(t0 + f * (at - t0))}</text>)}
        <text x={0} y={H - 6}>24 h ago</text><text x={right} y={H - 6} textAnchor="end">Now</text>
        {levels.map(([k, name, v]) => {
          if (v === null) return null;
          const inside = v >= lo && v <= hi, top = k === "high", yy = inside ? y(v) : top ? TOP : base;
          return (
            <g key={k} className="lvl" data-level={k}>
              {inside && <rect x={0} width={right} y={top ? 0 : yy} height={top ? yy : base - yy} />}
              {inside && <line x1={0} x2={right} y1={yy} y2={yy} />}
              <text x={0} y={top && yy >= 24 ? yy - 7 : top ? yy + 18 : yy + 18 > base ? yy - 7 : yy + 18}>{name}{inside ? "" : top ? ", far above" : ", far below"}</text>
              {inside && <text x={W} y={yy + 5} textAnchor="end">{usd(v)}</text>}
            </g>
          );
        })}
        <path className="price" d={line} />
        <circle className="dot" cx={right} cy={y(last)} r={5} />
        {used.slice(0, -1).every((u) => Math.abs(u - y(last)) > 18) && <text className="last" x={W} y={y(last) + 5} textAnchor="end">{usd(last)}</text>}
        {hit && <g><line className="cross" x1={x(hit.at)} x2={x(hit.at)} y1={TOP} y2={base} /><circle className="dot" cx={x(hit.at)} cy={y(hit.usd)} r={5} /></g>}
      </svg>
    );
    if (hit) tip = <p className="tip" style={{ left: Math.max(0, Math.min(W - 130, x(hit.at) - 65)), top: Math.max(0, y(hit.usd) - 66) }}><b>{usd(hit.usd, 2)}</b>{on === day.length - 1 ? "Now" : clock(hit.at)}</p>;
    const move = (clientX: number) => setOn(nearest(day, t0 + (Math.max(0, Math.min(right, clientX - box.current!.getBoundingClientRect().left)) / right) * (at - t0)));
    return shell(
      <div ref={box} className="plot" tabIndex={0} role="img" aria-label={`${sym} price over the last 24 hours: now ${usd(last)}, lowest ${usd(Math.min(...values))}, highest ${usd(Math.max(...values))}. Use the arrow keys to read each price.`}
        onPointerMove={(e) => move(e.clientX)} onPointerDown={(e) => move(e.clientX)} onPointerLeave={() => setOn(null)} onBlur={() => setOn(null)}
        onKeyDown={(e) => { const d = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0; if (d) { e.preventDefault(); setOn((i) => Math.max(0, Math.min(day.length - 1, (i ?? day.length - 1) + d))); } }}>
        {art}{tip}
      </div>);
  }
  return shell(<div ref={box} className="plot wait">{past.error ? <p>Could not load the past prices. <button type="button" className="link" onClick={() => void past.refetch()}>Try again</button></p> : <p>Loading prices…</p>}</div>);

  function shell(plot: React.ReactNode) {
    return (
      <figure className="chart">
        <figcaption>
          <b>{sym} {now ? usd(now.usd) : ""}</b>
          {ready && <span>{change > 0 ? "+" : ""}{change.toFixed(2)}% in 24 h</span>}
          {ready && <span className="lohi">Low {usd(Math.min(...values))}, high {usd(Math.max(...values))}</span>}
        </figcaption>
        {plot}
        <p className="hint">Real prices from Chainlink, the same ones the contract uses. Your two lines are drawn only on your screen.</p>
      </figure>
    );
  }
}
