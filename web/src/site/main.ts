import "./site.css";
import { startHero } from "./hero";
import { away, SIZE, START } from "../lib/draft";
import { COINS, EXPLORER, readCount, readOrder, readPrice, short, SYMBOLS, usd, type Order, type StateName, type Sym } from "../lib/chain";
import btc from "../../../contracts/deployments/order-run-btc.json";
import bnb from "../../../contracts/deployments/order-run-bnb.json";
import eth from "../../../contracts/deployments/order-run-eth.json";

const $ = <T extends HTMLElement>(q: string) => document.querySelector<T>(q)!;
startHero($("#try"), matchMedia("(prefers-reduced-motion: reduce)").matches);

const menu = $<HTMLDetailsElement>(".menu");
document.addEventListener("click", (e) => { if (menu.open && (!menu.contains(e.target as Node) || (e.target as Element).closest("a"))) menu.open = false; });
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && menu.open) { menu.open = false; menu.querySelector("summary")!.focus(); } });

// ------------------------------------------------------------ live orders
const rows = SYMBOLS.map((s) => ({ s, tr: $(`[data-coin="${s}"]`) }));
const cells = (s: Sym, price: string, low: string, high: string, size: string, state: string, sold = false) =>
  `<td>${s}</td><td data-h="Market price">${price}</td><td data-h="Stop-loss">${low}</td><td data-h="Take-profit">${high}</td><td data-h="Amount">${size}</td><td data-h="Status"><span class="pill ${sold ? "Sold" : ""}">${state}</span></td>`;
for (const { s, tr } of rows) tr.innerHTML = cells(s, "…", "…", "…", "…", "…");
const WORD: Record<StateName, string> = { None: "", Waiting: "Waiting", Checking: "Checking", Unsold: "Reached", Sold: "Sold", Closed: "Cancelled" };

/** The newest order still waiting, or the newest one if none is. */
async function newest(s: Sym) {
  const n = await readCount(COINS[s]);
  const last = await Promise.all(Array.from({ length: Math.min(4, n) }, (_, i) => readOrder(COINS[s], n - 1 - i)));
  return { n, order: last.find((o) => o.state === "Waiting") ?? last[0] };
}
const fill = (q: string, values: string[]) => document.querySelectorAll(`${q} dd`).forEach((dd, i) => { dd.textContent = values[i]!; });
async function refresh() {
  const waiting: Order[] = [];
  const counts = await Promise.all(rows.map(async ({ s, tr }) => {
    const [p, { n, order: o }] = await Promise.all([readPrice(COINS[s]), newest(s)]);
    const code = (h: string) => `<code>${short(h, 10, 4)}</code>`;
    if (o) tr.innerHTML = cells(s, usd(p.usd), code(o.low), code(o.high), o.size > 0n ? `<span>${Number(o.size) / 1e6} test ${s} <small>public after the sale</small></span>` : code(o.amount), WORD[o.state], o.state === "Sold");
    if (o?.state === "Waiting") waiting.push(o);
    if (s === "BTC") fill("#open", ["BTC", usd(away(s, p.usd, START.low)), usd(away(s, p.usd, START.high)), `${SIZE[s]} BTC`]);
    return n;
  }));
  const o = waiting[0];
  if (o) {
    fill("#sealed", [o.coin, short(o.low, 14, 6), short(o.high, 14, 6), short(o.amount, 14, 6)]);
    $("#sealed-id").textContent = `Live from the chain, ${o.coin} order ${o.id}`;
  }
  $("#fresh").textContent = `Read live from BNB Chain testnet. ${counts.reduce((a, b) => a + b, 0)} test orders so far.`;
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
