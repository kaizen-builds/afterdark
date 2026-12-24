import "./site.css";
import { startDemo } from "./demo";
import { COINS, EXPLORER, readCount, readOrder, readPrice, short, SYMBOLS, usd, type StateName, type Sym } from "../lib/chain";
import btc from "../../../contracts/deployments/order-run-btc.json";
import bnb from "../../../contracts/deployments/order-run-bnb.json";
import eth from "../../../contracts/deployments/order-run-eth.json";

const $ = <T extends HTMLElement>(q: string) => document.querySelector<T>(q)!;
startDemo($("#demo"), matchMedia("(prefers-reduced-motion: reduce)").matches);

// ------------------------------------------------------------ live orders
const rows = SYMBOLS.map((s) => ({ s, tr: $(`[data-coin="${s}"]`) }));
const cells = (s: Sym, price: string, at: string, size: string, state: string, sold = false) =>
  `<td>${s}</td><td data-h="Market price">${price}</td><td data-h="Sells at">${at}</td><td data-h="Amount">${size}</td><td data-h="Status"><span class="pill ${sold ? "sold" : ""}">${state}</span></td>`;
for (const { s, tr } of rows) tr.innerHTML = cells(s, "…", "…", "…", "…");
const WORD: Record<StateName, string> = { None: "", Waiting: "Waiting", Checking: "Checking", Unsold: "Reached", Sold: "Sold", Closed: "Cancelled" };

/** The newest order still waiting, or the newest one if none is. */
async function newest(s: Sym) {
  const n = await readCount(COINS[s]);
  const last = await Promise.all(Array.from({ length: Math.min(4, n) }, (_, i) => readOrder(COINS[s], n - 1 - i)));
  return { n, order: last.find((o) => o.state === "Waiting") ?? last[0] };
}
async function refresh() {
  const counts = await Promise.all(rows.map(async ({ s, tr }) => {
    const [p, { n, order: o }] = await Promise.all([readPrice(COINS[s]), newest(s)]);
    const code = (h: string) => `<code>${short(h, 10, 4)}</code>`;
    if (o) tr.innerHTML = cells(s, usd(p.usd), code(o.trigger), o.size > 0n ? `${Number(o.size) / 1e6} ${s}` : code(o.amount), WORD[o.state], o.state === "Sold");
    return n;
  }));
  $("#fresh").textContent = `Read live from BNB Chain testnet. ${counts.reduce((a, b) => a + b, 0)} test orders so far.`;
}
const live = () => refresh().catch(() => { $("#fresh").textContent = "The network did not answer. Trying again soon."; });
void live();
setInterval(() => { if (!document.hidden) void live(); }, 30_000);

// ------------------------------------------------------------------ proof
const tx = (hash: string, label: string) => `<a href="${EXPLORER}/tx/${hash}">${label}</a>`;
$("#runs").innerHTML = [btc, bnb, eth].map((r) => {
  const wait = r.steps["round, should wait"], sold = r.steps["round, should sell"];
  return `<tr><td>${r.coin}</td><td data-h="Had to wait">${tx(wait.resolveTx, "Waited")}</td><td data-h="Had to sell">${tx(sold.resolveTx, `Sold 0.5 ${r.coin}`)}</td><td data-h="Sold for">${usd(sold.sold, 2)}</td><td data-h="Time">${sold.seconds} s</td></tr>`;
}).join("");
$("#build").textContent = `Build ${__BUILD_ID__}`;
