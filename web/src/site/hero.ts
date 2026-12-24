// The card in the hero: a real price, two lines anyone can drag, and a switch that
// shows what everybody else would see. Nothing here is sent anywhere.
import { lastDay, range, ticks, type Point } from "../lib/chart";
import { COINS, readHistory, usd, type Sym } from "../lib/chain";
import { saveDraft } from "../lib/draft";

const SIZE: Record<Sym, string> = { BTC: "0.5", BNB: "20", ETH: "4" };
const GRID: Record<Sym, number> = { BTC: 10, BNB: 0.5, ETH: 1 };
const REACH = 0.1, GAP = 0.01; // a line can go 10% away and stays 1% off the market
type Side = "high" | "low";

export function startHero(root: HTMLElement, still: boolean) {
  const $ = <T extends Element>(q: string) => root.querySelector<T>(q)!;
  const plot = $<HTMLElement>(".plot"), svg = $<SVGSVGElement>("svg"), wait = $<HTMLElement>(".wait");
  const line = { high: $<HTMLElement>("#line-high"), low: $<HTMLElement>("#line-low") };
  const grip = { high: $<HTMLButtonElement>("#line-high button"), low: $<HTMLButtonElement>("#line-low button") };
  const value = { high: $<HTMLElement>("#v-high"), low: $<HTMLElement>("#v-low"), size: $<HTMLElement>("#v-size") };
  const coins = [...root.querySelectorAll<HTMLButtonElement>("[data-sym]")], views = [...root.querySelectorAll<HTMLButtonElement>("[data-view]")];
  const cache = new Map<Sym, Promise<Point[]>>();
  let sym: Sym = "BTC", day: Point[] = [], pct = { high: 0.06, low: -0.05 }, everyone = false, touched = false;

  const now = () => day.at(-1)!.usd;
  const price = (k: Side) => Math.round((now() * (1 + pct[k])) / GRID[sym]) * GRID[sym];
  const scale = () => {
    const { lo, hi } = range(day, []), H = plot.clientHeight;
    return { lo, hi, y: (v: number) => ((hi - v) / (hi - lo)) * H, back: (y: number) => hi - (y / H) * (hi - lo) };
  };

  function draw() {
    if (!day.length) return;
    const W = plot.clientWidth, H = plot.clientHeight, { lo, hi, y } = scale(), t0 = day[0]!.at, t1 = day.at(-1)!.at;
    const d = day.map((p, i) => `${i ? "L" : "M"}${(((p.at - t0) / (t1 - t0)) * W).toFixed(1)} ${y(p.usd).toFixed(1)}`).join("");
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    svg.innerHTML = ticks(lo, hi).map((v) => `<line class="grid" x1="0" x2="${W}" y1="${y(v)}" y2="${y(v)}"/>`).join("") + `<path class="fill" d="${d}L${W} ${H}L0 ${H}Z"/><path class="price" d="${d}"/><circle class="dot" cx="${W}" cy="${y(now())}" r="5"/>`;
    for (const k of ["high", "low"] as const) {
      const v = price(k), name = k === "high" ? "Take-profit" : "Stop-loss";
      line[k].style.transform = `translateY(${y(v)}px)`;
      grip[k].innerHTML = `${name} <b>${usd(v)}</b>`;
      grip[k].setAttribute("aria-valuenow", String(v));
      grip[k].setAttribute("aria-valuetext", usd(v));
      grip[k].setAttribute("aria-valuemin", String(Math.round(now() * (k === "high" ? 1 + GAP : 1 - REACH))));
      grip[k].setAttribute("aria-valuemax", String(Math.round(now() * (k === "high" ? 1 + REACH : 1 - GAP))));
      value[k].textContent = everyone ? "Encrypted" : usd(v);
    }
    value.size.textContent = everyone ? "Encrypted" : `${SIZE[sym]} ${sym}`;
    $("#now").textContent = usd(now());
    root.classList.toggle("everyone", everyone);
    for (const b of views) b.setAttribute("aria-pressed", String((b.dataset.view === "all") === everyone));
    for (const k of ["high", "low"] as const) grip[k].disabled = everyone;
    $("#say").textContent = everyone ? "They see that an order exists. Not the prices, not the amount." : "Real price, last 24 hours. Drag the two lines. It sells when either is reached.";
  }
  const move = (k: Side, to: number) => {
    pct[k] = k === "high" ? Math.min(REACH, Math.max(GAP, to)) : Math.max(-REACH, Math.min(-GAP, to));
    draw();
  };

  async function load(s: Sym) {
    sym = s;
    for (const b of coins) b.setAttribute("aria-pressed", String(b.dataset.sym === s));
    if (!cache.has(s)) { cache.set(s, readHistory(COINS[s])); wait.hidden = false; wait.textContent = "Loading the price…"; root.classList.remove("ready"); }
    try {
      const got = lastDay(await cache.get(s)!, Date.now() / 1000);
      if (s !== sym) return;
      if (got.length < 2) throw new Error("no prices");
      day = got; wait.hidden = true; root.classList.add("ready"); draw();
    } catch {
      cache.delete(s);
      if (s === sym) { wait.hidden = false; wait.textContent = "The price did not load. Tap a coin to try again."; }
    }
  }

  for (const k of ["high", "low"] as const) {
    let from = 0;
    grip[k].addEventListener("pointerdown", (e) => {
      if (everyone) return;
      touched = true;
      grip[k].setPointerCapture(e.pointerId);
      from = e.clientY - (plot.getBoundingClientRect().top + scale().y(price(k)));
      line[k].classList.add("held");
    });
    grip[k].addEventListener("pointermove", (e) => {
      if (grip[k].hasPointerCapture(e.pointerId)) move(k, scale().back(e.clientY - from - plot.getBoundingClientRect().top) / now() - 1);
    });
    for (const end of ["pointerup", "pointercancel"] as const) grip[k].addEventListener(end, () => line[k].classList.remove("held"));
    grip[k].addEventListener("keydown", (e) => {
      const d = e.key === "ArrowUp" || e.key === "ArrowRight" ? 0.005 : e.key === "ArrowDown" || e.key === "ArrowLeft" ? -0.005 : 0;
      if (d) { e.preventDefault(); touched = true; move(k, pct[k] + d); }
    });
  }
  for (const b of views) b.addEventListener("click", () => { touched = true; everyone = b.dataset.view === "all"; draw(); });
  for (const b of coins) b.addEventListener("click", () => { touched = true; void load(b.dataset.sym as Sym); });
  $("#place").addEventListener("click", () => { if (day.length && touched) saveDraft({ sym, low: String(price("low")), high: String(price("high")) }); });
  new ResizeObserver(draw).observe(plot);

  // Once, on its own: show what everyone else sees, then come back. It stops as soon as someone touches the card.
  void load("BTC").then(() => {
    if (still || !day.length) return;
    setTimeout(() => { if (!touched) { everyone = true; draw(); } }, 3200);
    setTimeout(() => { if (!touched) { everyone = false; draw(); } }, 6800);
  });
}
