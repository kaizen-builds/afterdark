import "./site.css";
import { City, type Room } from "./city";
import { Tower } from "./tower";
import { COINS, EXPLORER, readCount, readOrder, readPrice, short, SYMBOLS, usd, type StateName, type Sym } from "../lib/chain";
import btc from "../../../contracts/deployments/order-run-btc.json";
import bnb from "../../../contracts/deployments/order-run-bnb.json";
import eth from "../../../contracts/deployments/order-run-eth.json";

const $ = <T extends HTMLElement>(q: string) => document.querySelector<T>(q)!;
const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
let btcUsd = btc.steps.price.usd;

// ------------------------------------------------------------------ the city
const canvas = $<HTMLCanvasElement>("#city"), tip = $("#tip"), hero = $(".hero");
const city = new City(canvas, still);
city.start();
let resize = 0;
addEventListener("resize", () => { clearTimeout(resize); resize = window.setTimeout(() => city.resize(), 120); });
new IntersectionObserver(([e]) => city.pause(!e!.isIntersecting)).observe(hero);

function show(room: Room | null, tour = false) {
  city.hover = room;
  city.repaint();
  if (!room) return tip.classList.remove("is");
  const [title, line] = [tip.querySelector("b")!, tip.querySelector("span")!];
  if (room.lit) {
    const s = city.stopIn(room);
    title.textContent = `Stop-loss at ${usd(btcUsd * (1 - s.under))}`;
    line.textContent = `${s.size} BTC. Anyone can read this.`;
  } else {
    title.textContent = tour ? "This one is on Afterdark" : "Dark";
    line.textContent = tour ? "Price, size and side: encrypted." : "Empty, or hiding a stop. No way to tell.";
  }
  tip.classList.toggle("hid", !room.lit);
  const w = tip.offsetWidth, h = tip.offsetHeight, W = hero.clientWidth;
  const x = Math.min(Math.max(12, room.x + 5 - w / 2), W - w - 12), y = room.y - h - 14;
  tip.style.transform = `translate(${Math.round(x)}px, ${Math.round(y < 80 ? room.y + 28 : y)}px)`;
  tip.classList.add("is");
}
let idle = 0, turn = 0;
function tour() {
  const card = $("#live").getBoundingClientRect(), box = canvas.getBoundingClientRect();
  const clear = (r: Room) => r.x < card.left - box.left - 130 || r.y - 90 > card.bottom - box.top || r.x > card.right - box.left + 130;
  const sights = city.sights().filter(clear);
  const dark = turn % 2 === 1;
  if (dark && city.yours && clear(city.yours)) show(city.yours, true);
  else if (sights.length) show(sights[(turn * 7) % sights.length]!);
  turn++;
  idle = window.setTimeout(tour, 3400);
}
idle = window.setTimeout(tour, still ? 0 : 3600);
hero.addEventListener("pointermove", (e) => {
  if (e.pointerType === "touch") return;
  clearTimeout(idle);
  const box = canvas.getBoundingClientRect();
  show(e.target === canvas ? city.at(e.clientX - box.left, e.clientY - box.top) : null);
  idle = window.setTimeout(tour, 5000);
});
canvas.addEventListener("click", (e) => {
  clearTimeout(idle);
  const box = canvas.getBoundingClientRect();
  show(city.at(e.clientX - box.left, e.clientY - box.top));
  idle = window.setTimeout(tour, 5000);
});

// ----------------------------------------------------------------- the tower
const tower = new Tower({
  el: $("#tower"), read: $("#read"), slider: $<HTMLInputElement>("#fall"), now: $("#now"),
  views: [...document.querySelectorAll<HTMLButtonElement>("[data-view]")],
});
tower.price(btcUsd);

// ------------------------------------------------------------- the live card
const rows = SYMBOLS.map((s) => ({ s, li: $(`[data-coin="${s}"]`) }));
for (const { s, li } of rows) li.innerHTML = `<div class="r1"><b>${s}</b><span class="px">…</span><em></em></div><dl><div><dt>Fires at</dt><dd><code>…</code></dd></div><div><dt>Size</dt><dd><code>…</code></dd></div></dl>`;
const WORD: Record<StateName, string> = { None: "", Waiting: "Waiting", Checking: "Being checked", Unsold: "Fired", Sold: "Sold", Closed: "Taken back" };
/** The newest order still waiting, or the newest one if none is. */
async function newest(s: Sym) {
  const n = await readCount(COINS[s]);
  const last = await Promise.all(Array.from({ length: Math.min(4, n) }, (_, i) => readOrder(COINS[s], n - 1 - i)));
  return { n, order: last.find((o) => o.state === "Waiting") ?? last[0] };
}
async function refresh() {
  const got = await Promise.all(rows.map(async ({ s, li }) => {
    const [p, { n, order: o }] = await Promise.all([readPrice(COINS[s]), newest(s)]);
    li.querySelector(".px")!.textContent = usd(p.usd);
    if (s === "BTC") { btcUsd = p.usd; tower.price(btcUsd); }
    if (o) {
      li.classList.toggle("on", o.state === "Sold" || o.state === "Unsold");
      li.querySelector("em")!.textContent = WORD[o.state];
      const [at, size] = li.querySelectorAll("dd");
      at!.innerHTML = `<code>${short(o.trigger, 8, 4)}</code>`;
      size!.innerHTML = o.size > 0n ? `${Number(o.size) / 1e6} ${s}` : `<code>${short(o.amount, 8, 4)}</code>`;
    }
    return n;
  }));
  $("#fresh").textContent = `Read live from BNB Chain testnet. ${got.reduce((a, b) => a + b, 0)} test orders so far.`;
}
const live = () => refresh().catch(() => { $("#fresh").textContent = "The network did not answer. Trying again soon."; });
void live();
setInterval(() => { if (!document.hidden) void live(); }, 30_000);

// -------------------------------------------------------------------- proof
const tx = (hash: string, label: string) => `<a href="${EXPLORER}/tx/${hash}">${label}</a>`;
$("#runs").innerHTML = [btc, bnb, eth].map((r) => {
  const wait = r.steps["round, should wait"], sold = r.steps["round, should sell"];
  return `<tr><td>${r.coin}</td><td data-h="Had to wait">${tx(wait.resolveTx, "It waited")}</td><td data-h="Had to fire">${tx(sold.resolveTx, "It sold 0.5")}</td><td data-h="Sold for">${usd(sold.sold, 2)}</td><td data-h="Check to sale">${sold.seconds} s</td></tr>`;
}).join("");
$("#build").textContent = `Build ${__BUILD_ID__}`;
