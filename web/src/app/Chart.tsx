import { useEffect, useRef } from "react";
import type { Sym } from "../lib/chain";
import type { Point } from "../lib/chart";
import { mountPlot, type Side } from "../lib/plot";

export function Chart({ sym, day, failed, again, low, high, locked, onMove }: { sym: Sym; day: Point[]; failed: boolean; again: () => void; low: number | null; high: number | null; locked: boolean; onMove: (side: Side, usd: number) => void }) {
  const box = useRef<HTMLDivElement>(null), plot = useRef<ReturnType<typeof mountPlot>>(null), move = useRef(onMove);
  move.current = onMove;
  useEffect(() => {
    plot.current = mountPlot(box.current!, (k, v) => move.current(k, v));
    return () => plot.current?.stop();
  }, []);
  useEffect(() => plot.current?.set({ day, low, high, locked }));
  return (
    <div className="chart">
      <div ref={box} className="plot" role="group" aria-label={`${sym} price over the last 24 hours, with your stop-loss and take-profit`} />
      {day.length < 2 && <p className="cover" role="status">{failed ? <>Could not load the past prices. <button type="button" className="link" onClick={again}>Try again</button></> : "Loading prices…"}</p>}
    </div>
  );
}
