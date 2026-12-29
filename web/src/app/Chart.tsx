import { useEffect, useRef } from "react";
import type { Sym } from "../lib/chain";
import type { Candle } from "../lib/chart";
import { mountPlot, type Side } from "../lib/plot";
import { SPANS, type Span } from "../lib/ticker";

export function Chart({ sym, bars, span, setSpan, from, failed, again, low, high, locked, onMove }: { sym: Sym; bars: Candle[]; span: Span; setSpan: (s: Span) => void; from: string; failed: boolean; again: () => void; low: number | null; high: number | null; locked: boolean; onMove: (side: Side, usd: number) => void }) {
  const box = useRef<HTMLDivElement>(null), plot = useRef<ReturnType<typeof mountPlot>>(null), move = useRef(onMove);
  move.current = onMove;
  useEffect(() => {
    plot.current = mountPlot(box.current!, (k, v) => move.current(k, v));
    return () => plot.current?.stop();
  }, []);
  useEffect(() => plot.current?.set({ bars, key: sym + span, ...(span === "1H" ? { least: 0.004, reach: 0.012 } : {}), dates: span === "1W" || span === "1M", low, high, locked, boxes: true }));
  return (
    <div className="chart">
      <div className="spans" role="group" aria-label="Time on the chart">{(Object.keys(SPANS) as Span[]).map((s) => <button key={s} type="button" aria-pressed={s === span} aria-label={`Last ${SPANS[s].name}`} onClick={() => setSpan(s)}>{s}</button>)}<span>Chart: {from}</span></div>
      <div ref={box} className="plot" role="group" aria-label={`${sym} price over the last ${SPANS[span].name}, with your stop-loss and take-profit`} />
      {bars.length < 2 && <p className="cover" role="status">{failed ? <>Could not load the past prices. <button type="button" className="link" onClick={again}>Try again</button></> : "Loading prices…"}</p>}
    </div>
  );
}
