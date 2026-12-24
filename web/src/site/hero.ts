// The screen in the hero: the same chart as the app, with two lines anyone can drag and a
// switch that shows what everybody else would see. Nothing here is sent anywhere.
import { candles, change, edge, lastDay, signed, type Point } from "../lib/chart";
import { ago, COINS, readHistory, readPrice, SYMBOLS, usd, type Sym } from "../lib/chain";
import { away, saveDraft, SIZE, START, tidy } from "../lib/draft";
import { watchTicks, type Ticks } from "../lib/ticker";
import { mountPlot } from "../lib/plot";

export function startHero(root: HTMLElement, still: boolean) {
  const $ = <T extends Element>(q: string) => root.querySelector<T>(q)!;
  const age = document.querySelector<HTMLElement>("#age")!;
  const cover = $<HTMLElement>(".cover"), views = [...root.querySelectorAll<HTMLButtonElement>("[data-view]")];
  const coin = Object.fromEntries(SYMBOLS.map((s) => [s, $<HTMLButtonElement>(`[data-sym="${s}"]`)])) as Record<Sym, HTMLButtonElement>;
  const days = new Map<Sym, Point[]>(), posted = new Map<Sym, number>(), set = new Map<Sym, { low: number; high: number }>();
  let ticks: Ticks | null = null;
  let sym: Sym = "BTC", everyone = false, touched = false;

  const plot = mountPlot($<HTMLElement>(".plot"), (side, v) => { touched = true; set.get(sym)![side] = tidy(sym, v); draw(); });

  function draw() {
    const day = days.get(sym) ?? [], at = set.get(sym) ?? null;
    plot.set({ bars: day.length > 1 ? candles(day, 48) : [], low: at?.low ?? null, high: at?.high ?? null, sealed: everyone });
    cover.hidden = day.length > 1;
    tellAge();
    for (const s of SYMBOLS) coin[s].setAttribute("aria-pressed", String(s === sym));
    for (const b of views) b.setAttribute("aria-pressed", String((b.dataset.view === "all") === everyone));
    root.classList.toggle("everyone", everyone);
    const reveal = (v: string) => (at ? (everyone ? "Encrypted" : v) : "…");
    $("#v-size").textContent = reveal(`${SIZE[sym]} ${sym}`);
    $("#v-high").textContent = reveal(at ? usd(at.high) : "");
    $("#v-low").textContent = reveal(at ? usd(at.low) : "");
    $("#say").textContent = everyone ? "They see that an order exists. Not the prices, not the amount." : "Drag the two lines on the chart. The order sells once a check finds the price at either one.";
  }
  function tellAge() { age.textContent = posted.has(sym) ? `Chainlink's ${sym} price: ${usd(days.get(sym)!.filter((p) => p.at <= posted.get(sym)!).at(-1)!.usd, 2)}, ${ago(posted.get(sym)!)}.` : "Reading the price…"; }
  function show(s: Sym) {
    const day = days.get(s)!, c = change(day), [price, moved] = coin[s].querySelectorAll("span");
    const usdNow = usd(day.at(-1)!.usd, 2), was = price!.textContent;
    if (was !== usdNow) {
      price!.textContent = usdNow;
      price!.classList.remove("rise", "fall");
      void price!.offsetWidth; // start the flash again
      if (was) price!.classList.add(Number(usdNow.replace(/[$,]/g, "")) > Number(was.replace(/[$,]/g, "")) ? "rise" : "fall");
    }
    moved!.textContent = signed(c);
    moved!.className = `num ch ${c > 0 ? "up" : c < 0 ? "down" : ""}`;
  }
  /** Chainlink's readings, then the market price now. */
  function join(s: Sym, points: Point[]) {
    days.set(s, lastDay([...points.filter((p) => p.at <= posted.get(s)!), ...(ticks ? [{ at: Math.max(posted.get(s)!, Date.now() / 1000), usd: ticks[s] }] : [])], edge()));
    show(s);
  }
  /** Chainlink posts about once a minute. Add each new price to the end of the chart. */
  async function follow() {
    if (document.hidden) return;
    const fresh = await Promise.all([...days.keys()].map(async (s) => {
      const p = await readPrice(COINS[s]).catch(() => null);
      if (!p || p.at <= posted.get(s)!) return false;
      const past = days.get(s)!.filter((x) => x.at <= posted.get(s)!); // drop the end drawn after Chainlink's last price
      posted.set(s, p.at);
      join(s, [...past, p]);
      return true;
    }));
    if (fresh.some(Boolean)) draw();
  }
  async function load(s: Sym) {
    if (days.has(s)) return;
    if (s === sym) cover.textContent = "Loading the price…";
    try {
      const past = await readHistory(COINS[s]), day = lastDay(past, edge());
      if (day.length < 2) throw new Error("no prices");
      const now = day.at(-1)!.usd;
      posted.set(s, Math.max(...past.map((p) => p.at)));
      join(s, day);
      set.set(s, { low: away(s, now, START.low), high: away(s, now, START.high) });
      draw();
    } catch { if (s === sym) cover.textContent = "The price did not load. Press a coin to try again."; }
  }

  for (const s of SYMBOLS) coin[s].addEventListener("click", () => { touched = true; sym = s; draw(); void load(s); });
  for (const b of views) b.addEventListener("click", () => { touched = true; everyone = b.dataset.view === "all"; draw(); });
  $("#place").addEventListener("click", () => {
    const at = set.get(sym);
    if (at && touched) saveDraft({ sym, low: String(at.low), high: String(at.high) });
  });

  draw();
  setInterval(tellAge, 1000);
  watchTicks((t) => { ticks = t; for (const s of days.keys()) join(s, days.get(s)!); draw(); });
  setInterval(() => void follow(), 5000);
  // Once, on its own: show what everyone else sees, then come back. It stops as soon as someone touches it.
  void load("BTC").then(() => {
    void load("BNB"); void load("ETH");
    if (still || !days.has("BTC")) return;
    setTimeout(() => { if (!touched) { everyone = true; draw(); } }, 3500);
    setTimeout(() => { if (!touched) { everyone = false; draw(); } }, 7000);
  });
}
