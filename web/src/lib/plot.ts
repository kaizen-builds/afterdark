// The price chart on the website and in the app: candles, and two lines anyone can drag. The lines exist only on this screen.
import { range, spread, ticks, type Candle } from "./chart";
import { usd } from "./chain";

export type Side = "high" | "low";
/** `key` names what is shown; `least` and `reach` set the scale (see range); `dates` shows days instead of hours; `boxes` says prices can be typed too. */
export interface Scene { bars: Candle[]; key?: string; least?: number; reach?: number; dates?: boolean; low: number | null; high: number | null; sealed?: boolean; locked?: boolean; boxes?: boolean }
const NAME = { high: "Take-profit", low: "Stop-loss" }, SIDES = ["high", "low"] as const;
const TOP = 8, FOOT = 28, GAP = 0.005; // a dragged line stays half a percent off the market

export function mountPlot(box: HTMLElement, onMove: (side: Side, usd: number) => void) {
  box.innerHTML = `<svg aria-hidden="true"></svg><div class="ln mkt" hidden><span class="at"><b></b></span></div>${SIDES.map((k) =>
    `<div class="ln ${k}" hidden><button type="button" role="slider" aria-orientation="vertical" aria-label="${NAME[k]}"><span><i></i><b></b></span></button><span class="at"><b></b></span></div>`).join("")}<p class="tip" hidden></p><p class="why" role="status"></p>`;
  const $ = <T extends Element>(q: string) => box.querySelector<T>(q)!;
  const svg = $<SVGSVGElement>("svg"), tip = $<HTMLElement>(".tip"), why = $<HTMLElement>(".why"), mkt = $<HTMLElement>(".mkt");
  const line = { high: $<HTMLElement>(".ln.high"), low: $<HTMLElement>(".ln.low") };
  const grip = { high: $<HTMLButtonElement>(".high button"), low: $<HTMLButtonElement>(".low button") };
  let scene: Scene = { bars: [], low: null, high: null }, held: { lo: number; hi: number } | null = null, hover: number | null = null, wide = false, quiet: ReturnType<typeof setTimeout> | undefined;

  const now = () => scene.bars.at(-1)!.close;
  const clock = (at: number) => (scene.dates ? new Date(at * 1000).toLocaleDateString([], { day: "numeric", month: "short" }) : new Date(at * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }));
  function scale() {
    const { lo, hi } = held ?? range([...scene.bars.flatMap((b) => [{ at: b.at, usd: b.high }, { at: b.at, usd: b.low }]), { at: 0, usd: now() }], [scene.low, scene.high], scene.least, wide ? Infinity : scene.reach);
    const W = box.clientWidth, H = box.clientHeight, base = H - FOOT, right = W - parseFloat(getComputedStyle(box).getPropertyValue("--side"));
    return { lo, hi, W, H, base, right, y: (v: number) => TOP + ((hi - v) / (hi - lo)) * (base - TOP), back: (y: number) => hi - ((y - TOP) / (base - TOP)) * (hi - lo) };
  }
  function draw() {
    const on = scene.bars.length > 1 && box.clientWidth > 200;
    mkt.hidden = !on;
    for (const k of SIDES) line[k].hidden = !on || scene[k] === null;
    if (!on) { svg.innerHTML = ""; tip.hidden = true; return; }
    const { lo, hi, W, H, base, right, y } = scale(), bars = scene.bars, step = right / bars.length, w = Math.max(2, Math.round(step * 0.62));
    const taken = [now(), ...(scene.sealed ? [] : [scene.low, scene.high])].flatMap((v) => (v === null ? [] : [Math.min(base - 14, Math.max(TOP + 12, y(v)))]));
    const t0 = bars[0]!.at, t1 = bars.at(-1)!.at;
    if (hover !== null && hover >= bars.length) hover = null;
    const crossed = scene.low !== null && scene.high !== null && scene.low >= scene.high;
    const zones = scene.sealed || crossed ? "" : SIDES.map((k) => {
      const v = scene[k];
      if (v === null || v > hi || v < lo) return "";
      return `<rect class="zone-${k}" width="${right}" y="${k === "high" ? 0 : y(v)}" height="${k === "high" ? y(v) : base - y(v)}"/>`;
    }).join("");
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    svg.innerHTML = zones
      + ticks(lo, hi).map((v) => `<line class="grid" x2="${right}" y1="${y(v)}" y2="${y(v)}"/>${y(v) < base - 12 && taken.every((t) => Math.abs(t - y(v)) > 20) ? `<text x="${W - 4}" y="${y(v) + 4}" text-anchor="end">${usd(v)}</text>` : ""}`).join("")
      + `<line class="axis" x1="${right}" x2="${right}" y2="${base}"/><line class="axis" x2="${W}" y1="${base}" y2="${base}"/>`
      + (W > 620 ? [0, 0.25, 0.5, 0.75] : [0, 0.5]).map((f) => `<text x="${Math.max(4, f * right)}" y="${H - 8}" text-anchor="${f ? "middle" : "start"}">${clock(t0 + f * (t1 - t0))}</text>`).join("") + `<text x="${right - 4}" y="${H - 8}" text-anchor="end">Now</text>`
      + bars.map((c, i) => {
        const x = Math.round((i + 0.5) * step), top = y(Math.max(c.open, c.close)), tall = Math.max(1.5, Math.abs(y(c.open) - y(c.close)));
        return `<g class="${c.close > c.open ? "bar-up" : "bar-down"}"><line x1="${x}" x2="${x}" y1="${y(c.high)}" y2="${y(c.low)}"/><rect x="${x - w / 2}" y="${top}" width="${w}" height="${tall}"/></g>`;
      }).join("")
      + `<line class="now" x2="${right}" y1="${y(now())}" y2="${y(now())}"/>`
      + (hover === null ? "" : `<line class="cross" x1="${Math.round((hover + 0.5) * step)}" x2="${Math.round((hover + 0.5) * step)}" y2="${base}"/>`);
    const inside = (v: number) => Math.min(base - 14, Math.max(TOP + 12, y(v)));
    mkt.style.transform = `translateY(${y(now())}px)`;
    mkt.querySelector("b")!.textContent = usd(now());
    for (const k of SIDES) {
      const v = scene[k];
      if (v === null) continue;
      const far = v > hi ? " (above)" : v < lo ? " (below)" : "";
      line[k].style.transform = `translateY(${inside(v)}px)`;
      line[k].style.opacity = scene.sealed ? "0" : "1";
      grip[k].querySelector("b")!.textContent = NAME[k] + far;
      line[k].querySelector(".at b")!.textContent = usd(v);
      grip[k].disabled = !!scene.sealed || !!scene.locked;
      const ends = k === "high" ? [Math.min(now() * (1 + GAP), v), Math.max(hi, v)] : [Math.min(lo, v), Math.max(now() * (1 - GAP), v)];
      for (const [name, value] of Object.entries({ valuenow: v, valuetext: usd(v), valuemin: Math.round(ends[0]!), valuemax: Math.round(ends[1]!) })) grip[k].setAttribute(`aria-${name}`, String(value));
    }
    // Two lines close together: the lines stay at their prices, only the labels move apart.
    const shown = scene.sealed ? [] : SIDES.filter((k) => scene[k] !== null), at = shown.map((k) => inside(scene[k]!));
    const apart = (els: HTMLElement[], from: number[], gap: number) => spread(from, gap, TOP + 12, base - 14).forEach((to, i) => { els[i]!.style.transform = `translateY(${to - from[i]!}px)`; });
    apart(shown.map((k) => grip[k]), at, grip.high.offsetHeight || grip.low.offsetHeight);
    apart([...shown.map((k) => line[k].querySelector<HTMLElement>(".at")!), mkt.querySelector<HTMLElement>(".at")!], [...at, y(now())], 25);
    tip.hidden = hover === null;
    if (hover !== null) {
      const c = bars[hover]!, x = (hover + 0.5) * step;
      tip.innerHTML = `<b>${clock(c.at)}</b>${[["Open", c.open], ["High", c.high], ["Low", c.low], ["Close", c.close]].map(([n, v]) => `<span>${n}</span><span>${usd(v as number)}</span>`).join("")}`;
      tip.style.left = `${x > right / 2 ? Math.max(0, x - 176) : x + 16}px`;
    }
  }
  /** Keeps a line on its own side of the market, but never pulls it away from the price it `had` when it was picked up. */
  function put(k: Side, v: number, had: number, end = false) {
    const stop = k === "high" ? Math.min(now() * (1 + GAP), had) : Math.max(now() * (1 - GAP), had), held = k === "high" ? v < stop : v > stop;
    onMove(k, held ? stop : k === "high" ? v : Math.max(Math.min(now() * 0.01, had), v));
    say(held ? `Dragging stops just ${k === "high" ? "above" : "below"} the market price, so the order does not sell right away.${scene.boxes ? " To cross it, type a price." : ""}`
      : end ? `This is the end of the chart.${scene.boxes ? " To go further, type a price." : ""}` : "", v);
  }
  /** Why a line stopped. It stays a few seconds after the finger is gone. */
  function say(text: string, v = 0) {
    clearTimeout(quiet);
    if (why.textContent !== text) why.textContent = text;
    if (!text) return;
    const { y, base } = scale();
    why.classList.toggle("under", y(v) < base / 2);
    quiet = setTimeout(() => say(""), 5000);
  }

  for (const k of SIDES) {
    let from = 0, had = 0, start = 0, moved = false;
    const g = grip[k], top = () => box.getBoundingClientRect().top;
    g.addEventListener("pointerdown", (e) => {
      if (g.disabled) return;
      const { lo, hi, y } = scale();
      hover = null; had = scene[k]!; start = e.clientY; moved = false;
      if (had < lo || had > hi) { wide = true; draw(); return; } // off the chart: show where it really is first
      held = { lo, hi }; // the scale must not move under the finger
      g.setPointerCapture(e.pointerId);
      from = e.clientY - (top() + y(had));
      draw();
    });
    g.addEventListener("pointermove", (e) => { 
      if (!g.hasPointerCapture(e.pointerId) || (!moved && Math.abs(e.clientY - start) < 3)) return; // a press alone changes nothing
      moved = true;
      const { lo, hi, back } = scale(), v = back(e.clientY - from - top());
      put(k, Math.min(hi, Math.max(lo, v)), had, v > hi || v < lo);
    });
    for (const end of ["pointerup", "pointercancel"] as const) g.addEventListener(end, () => { held = null; draw(); });
    g.addEventListener("keydown", (e) => {
      const d = e.key === "ArrowUp" || e.key === "ArrowRight" ? 1 : e.key === "ArrowDown" || e.key === "ArrowLeft" ? -1 : 0;
      if (d && !g.disabled) { e.preventDefault(); put(k, scene[k]! + d * now() * GAP, scene[k]!); }
    });
  }
  const look = (e: PointerEvent) => {
    if (held || scene.bars.length < 2) return;
    const x = e.clientX - box.getBoundingClientRect().left, { right } = scale();
    const next = x < 0 || x > right || (e.target as Element).closest("button") ? null : Math.min(scene.bars.length - 1, Math.floor((x / right) * scene.bars.length));
    if (next !== hover) { hover = next; draw(); }
  };
  box.addEventListener("pointermove", look);
  box.addEventListener("pointerdown", look);
  box.addEventListener("pointerleave", () => { hover = null; draw(); });
  const watch = new ResizeObserver(draw);
  watch.observe(box);
  return { set(s: Scene) { if (s.key !== scene.key) { wide = false; say(""); } scene = s; draw(); }, stop() { clearTimeout(quiet); watch.disconnect(); box.innerHTML = ""; } };
}
