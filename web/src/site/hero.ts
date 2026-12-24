// The screen in the hero: the same chart as the app, with two lines anyone can drag and a
// switch that shows what everybody else would see. Nothing here is sent anywhere.
import { change, lastDay, signed, type Point } from "../lib/chart";
import { ago, COINS, readHistory, SYMBOLS, usd, type Sym } from "../lib/chain";
import { away, saveDraft, SIZE, START, tidy } from "../lib/draft";
import { mountPlot } from "../lib/plot";

export function startHero(root: HTMLElement, still: boolean) {
  const $ = <T extends Element>(q: string) => root.querySelector<T>(q)!;
  const age = document.querySelector<HTMLElement>("#age")!;
  const cover = $<HTMLElement>(".cover"), views = [...root.querySelectorAll<HTMLButtonElement>("[data-view]")];
  const coin = Object.fromEntries(SYMBOLS.map((s) => [s, $<HTMLButtonElement>(`[data-sym="${s}"]`)])) as Record<Sym, HTMLButtonElement>;
  const days = new Map<Sym, Point[]>(), posted = new Map<Sym, number>(), set = new Map<Sym, { low: number; high: number }>();
  let sym: Sym = "BTC", everyone = false, touched = false;

  const plot = mountPlot($<HTMLElement>(".plot"), (side, v) => { touched = true; set.get(sym)![side] = tidy(sym, v); draw(); });

  function draw() {
    const day = days.get(sym) ?? [], at = set.get(sym) ?? null;
    plot.set({ day, low: at?.low ?? null, high: at?.high ?? null, sealed: everyone });
    cover.hidden = day.length > 1;
    age.textContent = posted.has(sym) ? `${sym} price updated ${ago(posted.get(sym)!)}.` : "Reading the price…";
    for (const s of SYMBOLS) coin[s].setAttribute("aria-pressed", String(s === sym));
    for (const b of views) b.setAttribute("aria-pressed", String((b.dataset.view === "all") === everyone));
    root.classList.toggle("everyone", everyone);
    const show = (v: string) => (at ? (everyone ? "Encrypted" : v) : "…");
    $("#v-size").textContent = show(`${SIZE[sym]} ${sym}`);
    $("#v-high").textContent = show(at ? usd(at.high) : "");
    $("#v-low").textContent = show(at ? usd(at.low) : "");
    $("#say").textContent = everyone ? "They see that an order exists. Not the prices, not the amount." : "Drag the two lines on the chart. The order sells once a check finds the price at either one.";
  }
  async function load(s: Sym) {
    if (days.has(s)) return;
    if (s === sym) cover.textContent = "Loading the price…";
    try {
      const past = await readHistory(COINS[s]), day = lastDay(past, Date.now() / 1000);
      if (day.length < 2) throw new Error("no prices");
      const now = day.at(-1)!.usd, c = change(day), [price, moved] = coin[s].querySelectorAll("span");
      days.set(s, day);
      posted.set(s, Math.max(...past.map((p) => p.at)));
      set.set(s, { low: away(s, now, START.low), high: away(s, now, START.high) });
      price!.textContent = usd(now);
      moved!.textContent = signed(c);
      moved!.className = `num ch ${c > 0 ? "up" : c < 0 ? "down" : ""}`;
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
  setInterval(draw, 60_000); // keeps the age of the price true
  // Once, on its own: show what everyone else sees, then come back. It stops as soon as someone touches it.
  void load("BTC").then(() => {
    void load("BNB"); void load("ETH");
    if (still || !days.has("BTC")) return;
    setTimeout(() => { if (!touched) { everyone = true; draw(); } }, 3500);
    setTimeout(() => { if (!touched) { everyone = false; draw(); } }, 7000);
  });
}
