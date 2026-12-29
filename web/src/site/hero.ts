// The screen in the hero: the same chart as the app, with two lines anyone can drag and a
// switch that shows what everybody else would see. Nothing here is sent anywhere.
import { candles, edge, follow, lastDay, quote, signed, type Candle } from "../lib/chart";
import { ago, COINS, readHistory, readPrice, SYMBOLS, usd, type Price, type Sym } from "../lib/chain";
import { away, saveDraft, SIZE, START, tidy } from "../lib/draft";
import { readCandles, watchTicks, type Ticks } from "../lib/ticker";
import { mountPlot } from "../lib/plot";

export function startHero(root: HTMLElement, still: boolean) {
  const $ = <T extends Element>(q: string) => root.querySelector<T>(q)!;
  const age = document.querySelector<HTMLElement>("#age")!, source = document.querySelector<HTMLElement>("#source")!;
  const cover = $<HTMLElement>(".cover"), views = [...root.querySelectorAll<HTMLButtonElement>("[data-view]")];
  const coin = Object.fromEntries(SYMBOLS.map((s) => [s, $<HTMLButtonElement>(`[data-sym="${s}"]`)])) as Record<Sym, HTMLButtonElement>;
  const days = new Map<Sym, Candle[]>(), link = new Map<Sym, Price>(), set = new Map<Sym, { low: number; high: number }>();
  let ticks: Ticks | null = null;
  let sym: Sym = "BTC", everyone = false, touched = false;

  const plot = mountPlot($<HTMLElement>(".plot"), (side, v) => { touched = true; set.get(sym)![side] = tidy(sym, v); draw(); });
  /** The last candle ends at the price now: the market's, or Chainlink's if the market price stops coming. */
  const bars = (s: Sym) => follow(days.get(s) ?? [], ticks?.[s].usd ?? link.get(s)?.usd);

  function draw() {
    const day = bars(sym), at = set.get(sym) ?? null;
    plot.set({ key: sym, bars: day, low: at?.low ?? null, high: at?.high ?? null, sealed: everyone });
    cover.hidden = day.length > 1;
    tellAge();
    for (const s of SYMBOLS) { coin[s].setAttribute("aria-pressed", String(s === sym)); show(s); }
    for (const b of views) b.setAttribute("aria-pressed", String((b.dataset.view === "all") === everyone));
    root.classList.toggle("everyone", everyone);
    const reveal = (v: string) => (at ? (everyone ? "Encrypted" : v) : "…");
    $("#v-size").textContent = reveal(`${SIZE[sym]} ${sym}`);
    $("#v-high").textContent = reveal(at ? usd(at.high) : "");
    $("#v-low").textContent = reveal(at ? usd(at.low) : "");
    $("#say").textContent = everyone ? "They see that an order exists, not its prices or amount." : "Drag the two lines to set your prices.";
  }
  function tellAge() { const p = link.get(sym); age.textContent = p ? `Chainlink's ${sym} price: ${usd(p.usd, 2)}, ${ago(p.at)}.` : "Reading the price…"; }
  function show(s: Sym) {
    const day = bars(s), q = ticks?.[s] ?? (day.length > 1 ? quote(day) : null);
    if (!q) return;
    const [price, moved] = coin[s].querySelectorAll("span"), text = usd(q.usd, 2), was = price!.textContent;
    if (was !== text) {
      price!.textContent = text;
      price!.classList.remove("rise", "fall");
      void price!.offsetWidth; // start the flash again
      if (was) price!.classList.add(q.usd > Number(was.replace(/[$,]/g, "")) ? "rise" : "fall");
    }
    moved!.innerHTML = `${signed(q.change)} <small>24h</small>`;
    moved!.className = `num ch ${q.change > 0 ? "up" : q.change < 0 ? "down" : ""}`;
  }
  const history = async (s: Sym) => readCandles(s, "1D").then((c) => { source.textContent = "Binance"; return c; }, async () => {
    const day = lastDay(await readHistory(COINS[s]), edge());
    if (day.length < 2) throw new Error("no prices");
    source.textContent = "Chainlink too";
    return candles(day, 48);
  });
  async function load(s: Sym) {
    if (days.has(s)) return;
    if (s === sym) cover.textContent = "Loading the price…";
    try {
      const [day, p] = await Promise.all([history(s), readPrice(COINS[s])]);
      days.set(s, day); link.set(s, p);
      set.set(s, { low: away(s, p.usd, START.low), high: away(s, p.usd, START.high) });
      draw();
    } catch { if (s === sym) cover.textContent = "The price did not load. Press a coin to try again."; }
  }
  const every = (ms: number, job: (s: Sym) => Promise<void>) => setInterval(() => {
    if (!document.hidden) void Promise.all([...days.keys()].map((s) => job(s).catch(() => undefined))).then(draw);
  }, ms);

  for (const s of SYMBOLS) coin[s].addEventListener("click", () => { touched = true; sym = s; draw(); void load(s); });
  for (const b of views) b.addEventListener("click", () => { touched = true; everyone = b.dataset.view === "all"; draw(); });
  $("#place").addEventListener("click", () => {
    if (set.has(sym)) saveDraft({ sym, at: touched ? Object.fromEntries([...set].map(([s, v]) => [s, { low: String(v.low), high: String(v.high) }])) : { [sym]: { lowBy: START.low, highBy: START.high } } });
  });

  draw();
  setInterval(tellAge, 1000);
  watchTicks((t) => { ticks = t; draw(); });
  every(5_000, async (s) => { link.set(s, await readPrice(COINS[s])); });
  every(60_000, async (s) => { days.set(s, await history(s)); });
  // Once, on its own: show what everyone else sees, then come back. It stops as soon as someone touches it.
  void load("BTC").then(() => {
    void load("BNB"); void load("ETH");
    if (still || !days.has("BTC")) return;
    setTimeout(() => { if (!touched) { everyone = true; draw(); } }, 3500);
    setTimeout(() => { if (!touched) { everyone = false; draw(); } }, 7000);
  });
}
