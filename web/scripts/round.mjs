// One round of the automatic checker, shared by scripts/checker.mjs and the web endpoint api/check.mjs.
// It does only what anyone may do on the contract: check waiting orders, bring back
// Zama's answer, sell the ones that were reached. It cannot read a price, and it
// cannot send coins or dollars anywhere but to the order's owner.
import fs from "node:fs";
import path from "node:path";
import { livePrice, signedAt, signedPrice } from "../src/lib/live.ts";
import { chunks, needsCheck, widen } from "./checker-rules.mjs";
import { APP_ABI, COINS, events, feedNow, MARKET_ABI, MAX_PRICE_AGE, PRICE_ABI, pub, read, retry, ROOT, send, sleep, STATES } from "./lib.mjs";

const d = JSON.parse(fs.readFileSync(path.join(ROOT, "contracts/deployments/bsc-testnet.json"), "utf8"));
export const RESERVE = 1_000_000_000_000_000n; // stop at 0.001 test BNB
const PER_TX = 6; // orders in one transaction
const PER_ROUND = 18; // orders per coin in one round

/**
 * @param {ReturnType<typeof import("./lib.mjs").wallet>} w
 * @param {{ seen: Record<string, Record<string, [string, string]>>, log: (...a: unknown[]) => void, patience?: number }} o
 *   seen: the prices each order was already compared with. Losing it only costs extra checks.
 *   patience: when to stop waiting for Zama, in ms from now. What is not answered is finished by a later round.
 */
export function checker(w, { seen, log, patience }) {
  let failed = 0;
  const end = patience ? Date.now() + patience : Infinity;
  const finished = new Set(); // sold and cancelled orders never change again
  const said = {};

  /** One order that fails must not stop the others. Someone else may simply have been faster. */
  async function attempt(what, fn) {
    try {
      return await fn();
    } catch (e) {
      failed++;
      log(what, "skipped:", (e.shortMessage ?? e.message).split("\n")[0]);
    }
  }
  const answers = (requests) => {
    const ask = () => w.sdk.decryption.decryptPublicValues(requests);
    if (end === Infinity) return retry(ask, 25, 1200);
    let late, over = false;
    const stop = new Promise((_, no) => { late = setTimeout(() => { over = true; no(new Error("Zama has not answered yet, a later round will finish this")); }, Math.max(0, end - Date.now())); });
    const tries = async () => { for (;;) try { return await ask(); } catch (e) { if (over) throw e; await sleep(1200); } };
    const work = tries();
    work.catch(() => {}); // it may still fail after we stopped waiting
    return Promise.race([work, stop]).finally(() => clearTimeout(late));
  };

  async function coin(sym) {
    const { contracts } = d.coins[sym];
    const app = contracts.afterdark.address;
    const market = contracts.market.address;
    const feed = contracts.price.address;
    // Chainlink's live price. If it cannot be read, the last one the contract was given.
    const [live, count] = await Promise.all([
      livePrice(sym).then((p) => ({ price: p.raw, at: p.at, live: true })).catch(() => feedNow(feed)), read(app, APP_ABI, "count"),
    ]);
    const { price, at } = live;
    const orders = [];
    for (const ids of chunks(Array.from({ length: Number(count) }, (_, i) => BigInt(i)).filter((id) => !finished.has(app + id)), 20))
      orders.push(...(await Promise.all(ids.map(async (id) => ({ ...(await read(app, APP_ABI, "order", [id])), id })))));
    for (const o of orders) if (["Sold", "Closed"].includes(STATES[o.state])) finished.add(app + o.id);
    const inState = (s) => orders.filter((o) => STATES[o.state] === s);
    const fresh = BigInt(Math.floor(Date.now() / 1000) - at) < MAX_PRICE_AGE - 60n;

    // Remember what every waiting order has already been compared with.
    const ranges = {};
    for (const o of inState("Waiting")) {
      const was = seen[app]?.[o.id];
      const r = widen(was && { lo: BigInt(was[0]), hi: BigInt(was[1]) }, o.price);
      if (r) ranges[o.id] = r;
    }
    const time = end - Date.now() > 20_000; // do not start a check that this round has no time to finish
    const due = fresh && time ? inState("Waiting").filter((o) => Number(o.roundId) < at && needsCheck(ranges[o.id], price)).slice(0, PER_ROUND) : [];
    const open = inState("Checking").map((o) => ({ id: o.id, request: o.request, price: o.price }));
    const line = `${inState("Waiting").length} waiting, ${due.length} to check, ${open.length} to finish`;
    if (said[sym] !== line || due.length) log(sym, `$${Number(price) / 1e8}, ${Math.round(Date.now() / 1000 - at)} s old${live.live ? "" : ", from the contract"}${fresh ? "" : ", too old"}: ${line}`);
    said[sym] = line;

    const retrying = fresh ? inState("Unsold").slice(0, PER_TX) : [];
    const signed = live.live && (due.length || open.length || retrying.length)
      ? await retry(() => signedPrice(sym), 3, 1500).catch((e) => (log(sym, "no signed price:", e.message.split("\n")[0]), null)) : null;
    // A new price goes in with the first check, or alone when an answer or a sale is waiting for one.
    let bring = signed && signedAt(signed) > (await feedNow(feed)).at ? signed : null;
    if (bring && !due.length)
      await attempt(`${sym} price`, async () => { await send(w, feed, PRICE_ABI, "post", [bring]); bring = null; });

    for (const group of chunks(due, PER_TX))
      await attempt(`${sym} check`, async () => {
        const ids = group.map((o) => o.id);
        const r = bring ? await send(w, feed, PRICE_ABI, "postAndCheck", [bring, app, ids]) : await send(w, app, APP_ABI, "check", [ids]);
        bring = null;
        for (const e of events(APP_ABI, r, "Checked")) open.push({ id: e.id, request: e.request, price: e.price });
        log(sym, "checked", group.map((o) => o.id).join(","), r.transactionHash);
      });

    for (const group of chunks(open, PER_TX))
      await attempt(`${sym} answers`, async () => {
        const all = await answers(group.map((o) => o.request));
        const value = (o) => BigInt(all.clearValues[o.request]);
        const no = group.filter((o) => value(o) === 0n);
        const yes = group.filter((o) => value(o) !== 0n);
        for (const o of yes)
          await attempt(`${sym} order ${o.id}`, async () => {
            const { decryptionProof } = group.length === 1 ? all : await answers([o.request]);
            const r = await send(w, market, MARKET_ABI, "alignAndResolve", [app, o.id, value(o), decryptionProof]);
            log(sym, "order", String(o.id), events(APP_ABI, r, "Sold").length ? "SOLD" : "reached, sale refused", r.transactionHash);
          });
        if (no.length) {
          const { decryptionProof } = yes.length ? await answers(no.map((o) => o.request)) : all;
          const r = await send(w, app, APP_ABI, "resolveNotYet", [no.map((o) => o.id), decryptionProof]);
          for (const o of no) ranges[o.id] = widen(ranges[o.id], o.price);
          log(sym, "not yet", no.map((o) => o.id).join(","), r.transactionHash);
        }
      });

    for (const o of retrying)
      await attempt(`${sym} order ${o.id}`, async () => {
        const r = await send(w, market, MARKET_ABI, "alignAndSell", [app, o.id]);
        log(sym, "retried order", String(o.id), events(APP_ABI, r, "Sold").length ? "SOLD" : "still refused", r.transactionHash);
      });
    seen[app] = Object.fromEntries(Object.entries(ranges).map(([id, r]) => [id, [String(r.lo), String(r.hi)]]));
  }

  return {
    /** Every coin once. Returns how many coins could not be read at all. */
    async round() {
      let broken = 0;
      for (const sym of Object.keys(COINS)) // one wallet, so one coin after another
        if ((await attempt(sym, async () => (await coin(sym), true))) !== true) broken++;
      return broken;
    },
    skipped: () => failed,
  };
}
export const funds = (w) => retry(() => pub.getBalance({ address: w.address }));
