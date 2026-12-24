import "./site.css";
import { City, type Room } from "./city";
import { Tower } from "./tower";
import { ago, COINS, EXPLORER, readCount, readOrder, readPrice, SYMBOLS, usd } from "../lib/chain";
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
  const sights = city.sights();
  const dark = turn % 2 === 1;
  if (dark && city.yours) show(city.yours, true);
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

// ------------------------------------------------------- one order, two sides
const fire = btc.steps["place, stop above the price"];
$("#o-trigger").textContent = usd(btc.steps.price.usd * 1.04);
$("#o-size").textContent = "0.5 BTC";
void readOrder(COINS.BTC, fire.id).then((o) => {
  $("#s-trigger").textContent = o.trigger;
  $("#s-size").textContent = o.amount;
  $("#s-side").textContent = o.below;
  const a = document.createElement("a");
  a.href = `${EXPLORER}/address/${COINS.BTC.afterdark}`;
  a.textContent = "Look it up on BscScan";
  $("#s-note").append(o.state === "Sold"
    ? `Order ${o.id} has since sold, so its size is public now. Its exact price is still encrypted. We can show it on the left because it is our own test order, set above the market so it would fire at once. ` : `Order ${o.id}. `, a, ".");
}).catch(() => { for (const id of ["#s-trigger", "#s-size", "#s-side"]) $(id).textContent = "The network did not answer. Reload to try again."; });

// --------------------------------------------------------------------- live
void Promise.all(SYMBOLS.map(async (s) => {
  const p = await readPrice(COINS[s]);
  $(`[data-price="${s}"] b`).textContent = usd(p.usd);
  if (s === "BTC") { btcUsd = p.usd; tower.price(btcUsd); $("#fresh").textContent = `Chainlink on BNB Chain testnet, Bitcoin updated ${ago(p.at)}`; }
})).catch(() => { $("#fresh").textContent = "The network did not answer. Prices will be back on reload."; });
void Promise.all(SYMBOLS.map((s) => readCount(COINS[s]))).then((n) => { $("#count").textContent = String(n.reduce((a, b) => a + b, 0)); }).catch(() => undefined);

// -------------------------------------------------------------------- proof
const tx = (hash: string, label: string) => `<a href="${EXPLORER}/tx/${hash}">${label}</a>`;
$("#runs").innerHTML = [btc, bnb, eth].map((r) => {
  const wait = r.steps["round, should wait"], sold = r.steps["round, should sell"];
  return `<tr><td>${r.coin}</td><td data-h="Had to wait">${tx(wait.resolveTx, "It waited")}</td><td data-h="Had to fire">${tx(sold.resolveTx, "It sold 0.5")}</td><td data-h="Sold for">${usd(sold.sold, 2)}</td><td data-h="Check to sale">${sold.seconds} s</td></tr>`;
}).join("");
$("#build").textContent = `Build ${__BUILD_ID__}`;
