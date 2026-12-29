import "./site.css";
import { startHero } from "./hero";
import { away, SIZE, START } from "../lib/draft";
import { COINS, EXPLORER, readCount, readOrder, readPrice, short, SYMBOLS, usd, type Order, type Sym } from "../lib/chain";
import btc from "../../../contracts/deployments/order-run-btc.json";
import bnb from "../../../contracts/deployments/order-run-bnb.json";
import eth from "../../../contracts/deployments/order-run-eth.json";

const $ = <T extends HTMLElement>(q: string) => document.querySelector<T>(q)!;
startHero($("#try"), matchMedia("(prefers-reduced-motion: reduce)").matches);

const menu = $<HTMLDetailsElement>(".menu");
document.addEventListener("click", (e) => { if (menu.open && (!menu.contains(e.target as Node) || (e.target as Element).closest("a"))) menu.open = false; });
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && menu.open) { menu.open = false; menu.querySelector("summary")!.focus(); } });

// ------------------------------------------------------------ live orders
/** The newest order still waiting, or the newest one if none is. */
async function newest(s: Sym) {
  const n = await readCount(COINS[s]);
  const last = await Promise.all(Array.from({ length: Math.min(4, n) }, (_, i) => readOrder(COINS[s], n - 1 - i)));
  return { n, order: last.find((o) => o.state === "Waiting") ?? last[0] };
}
const fill = (q: string, values: string[]) => document.querySelectorAll(`${q} dd`).forEach((dd, i) => { dd.textContent = values[i]!; });
async function refresh() {
  const waiting: Order[] = [];
  const counts = await Promise.all(SYMBOLS.map(async (s) => {
    const [p, { n, order: o }] = await Promise.all([readPrice(COINS[s]), newest(s)]);
    if (o?.state === "Waiting") waiting.push(o);
    if (s === "BTC") fill("#open", ["BTC", usd(away(s, p.usd, START.low)), usd(away(s, p.usd, START.high)), `${SIZE[s]} BTC`]);
    return n;
  }));
  const o = waiting[0];
  if (o) {
    fill("#sealed", [o.coin, short(o.low, 14, 6), short(o.high, 14, 6), short(o.amount, 14, 6)]);
    $("#sealed-id").textContent = `Live from the chain, ${o.coin} order ${o.id}`;
  }
  $("#fresh").textContent = `${counts.reduce((a, b) => a + b, 0)} orders placed so far on BNB Chain testnet, for all three coins.`;
}
const live = () => refresh().catch(() => { $("#fresh").textContent = "The network did not answer. Trying again soon."; });
void live();
setInterval(() => { if (!document.hidden) void live(); }, 30_000);

// ------------------------------------------------------------------ proof
const tx = (hash: string, label: string) => `<a href="${EXPLORER}/tx/${hash}">${label}</a>`;
const sold = (r: { resolveTx: string; sold: number }) => `<span>${tx(r.resolveTx, `Sold for ${usd(r.sold, 2)}`)} <small>test dollars</small></span>`;
$("#runs").innerHTML = [btc, bnb, eth].map((r) => {
  const wait = r.steps["round, should wait"], low = r.steps["round, stop-loss should sell"], high = r.steps["round, take-profit should sell"];
  return `<tr><td>${r.coin}</td><td data-h="No price reached">${tx(wait.resolveTx, "Waited")}</td><td data-h="Stop-loss reached">${sold(low)}</td><td data-h="Take-profit reached">${sold(high)}</td><td data-h="Check to sale">${Math.max(low.seconds, high.seconds)} s</td></tr>`;
}).join("");
$("#build").textContent = `Build ${__BUILD_ID__}`;
