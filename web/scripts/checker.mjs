// The automatic checker. It runs once and exits; a schedule starts it again.
// It does only what anyone may do on the contract: check waiting orders, bring back
// Zama's answer, sell the ones that were reached. It cannot read a price, and it
// cannot send coins or dollars anywhere but to the order's owner.
//   CHECKER_KEY=0x... node scripts/checker.mjs     (or CHECKER_KEY_FILE=/path/key)
import fs from "node:fs";
import path from "node:path";
import { chunks, needsCheck, widen } from "./checker-rules.mjs";
import { APP_ABI, COINS, events, feedNow, MARKET_ABI, MAX_PRICE_AGE, pub, read, retry, ROOT, send, STATES, wallet } from "./lib.mjs";

const w = wallet(process.env.CHECKER_KEY_FILE, process.env.CHECKER_KEY);
const d = JSON.parse(fs.readFileSync(path.join(ROOT, "contracts/deployments/bsc-testnet.json"), "utf8"));
const STATE_FILE = process.env.CHECKER_STATE; // prices already checked. Losing it only costs extra checks.
const RESERVE = 1_000_000_000_000_000n; // stop at 0.001 test BNB
const PER_TX = 6; // orders in one transaction
const PER_RUN = 18; // orders per coin in one run
const t0 = Date.now();
const log = (...a) => console.log(`${((Date.now() - t0) / 1000).toFixed(1)}s`, ...a);
let failed = 0;

/** One order that fails must not stop the others. Someone else may simply have been faster. */
async function attempt(what, fn) {
  try {
    return await fn();
  } catch (e) {
    failed++;
    log(what, "skipped:", (e.shortMessage ?? e.message).split("\n")[0]);
  }
}
const loadState = () => {
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
  } catch {
    return {};
  }
};
const seen = loadState();
const answers = (requests) => retry(() => w.sdk.decryption.decryptPublicValues(requests), 25, 1200);

async function coin(sym) {
  const { contracts } = d.coins[sym];
  const app = contracts.afterdark.address;
  const market = contracts.market.address;
  const [{ roundId, price, at }, count] = await Promise.all([feedNow(COINS[sym].feed), read(app, APP_ABI, "count")]);
  const orders = [];
  for (const ids of chunks(Array.from({ length: Number(count) }, (_, i) => BigInt(i)), 20))
    orders.push(...(await Promise.all(ids.map(async (id) => ({ ...(await read(app, APP_ABI, "order", [id])), id })))));
  const inState = (s) => orders.filter((o) => STATES[o.state] === s);
  const fresh = BigInt(Math.floor(Date.now() / 1000) - at) < MAX_PRICE_AGE - 60n;

  // Remember what every waiting order has already been compared with.
  const ranges = {};
  for (const o of inState("Waiting")) {
    const was = seen[app]?.[o.id];
    const r = widen(was && { lo: BigInt(was[0]), hi: BigInt(was[1]) }, o.price);
    if (r) ranges[o.id] = r;
  }
  const due = fresh ? inState("Waiting").filter((o) => o.roundId !== roundId && needsCheck(ranges[o.id], price)).slice(0, PER_RUN) : [];
  const open = inState("Checking").map((o) => ({ id: o.id, request: o.request, price: o.price }));
  log(sym, `$${Number(price) / 1e8}${fresh ? "" : " (too old)"}: ${inState("Waiting").length} waiting, ${due.length} to check, ${open.length} to finish`);

  for (const group of chunks(due, PER_TX))
    await attempt(`${sym} check`, async () => {
      const r = await send(w, app, APP_ABI, "check", [group.map((o) => o.id)]);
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

  if (fresh)
    for (const o of inState("Unsold").slice(0, PER_TX))
      await attempt(`${sym} order ${o.id}`, async () => {
        const r = await send(w, market, MARKET_ABI, "alignAndSell", [app, o.id]);
        log(sym, "retried order", String(o.id), events(APP_ABI, r, "Sold").length ? "SOLD" : "still refused", r.transactionHash);
      });
  seen[app] = Object.fromEntries(Object.entries(ranges).map(([id, r]) => [id, [String(r.lo), String(r.hi)]]));
}

const before = await pub.getBalance({ address: w.address });
log("checker", w.address, Number(before) / 1e18, "test BNB");
if (before < RESERVE) {
  console.error("The checker needs more test BNB.");
  process.exit(1);
}
let broken = 0;
for (const sym of Object.keys(COINS)) // one wallet, so one coin after another
  if ((await attempt(sym, async () => (await coin(sym), true))) !== true) broken++;
if (STATE_FILE) fs.writeFileSync(STATE_FILE, JSON.stringify(seen));
const after = await pub.getBalance({ address: w.address });
log("done, used", Number(before - after) / 1e18, "test BNB,", failed, "skipped");
process.exit(broken ? 1 : 0); // a coin that could not be read at all shows up as a failed run
