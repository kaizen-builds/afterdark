// Re-reads everything the README claims from public servers. No key, nothing to sign.
//   npm run verify
import fs from "node:fs";
import path from "node:path";
import { parseAbi } from "viem";
import { livePrice, signedAt, signedPrice } from "../src/lib/live.ts";
import { APP_ABI, COINS, events, feedNow, MAX_PRICE_AGE, pub, read, retry, ROOT } from "./lib.mjs";

const load = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, "contracts/deployments", f), "utf8"));
const d = load("bsc-testnet.json"), nodes = load("chainlink-nodes.json");
const VIEW = parseAbi([
  "function coin() view returns (address)", "function dollar() view returns (address)", "function feed() view returns (address)", "function maxPriceAge() view returns (uint256)",
  "function backup() view returns (address)", "function digest() view returns (bytes32)", "function needed() view returns (uint256)",
  "event NotYet(uint256 indexed id)", "event Fired(uint256 indexed id, uint64 size, uint64 price)",
]);
let passed = 0;
const failed = [];
const check = (what, ok) => { if (ok) passed++; else { failed.push(what); console.log("FAILED", what); } };
const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
const receipt = (hash) => retry(() => pub.getTransactionReceipt({ hash }));

async function coin(sym) {
  const c = d.coins[sym], n = nodes[sym], app = c.contracts.afterdark.address, price = c.contracts.price.address;
  // The contracts are there and point at each other.
  await Promise.all(Object.entries(c.contracts).map(async ([k, x]) => {
    check(`${sym} ${k} has code`, ((await retry(() => pub.getCode({ address: x.address }))) ?? "0x").length > 100);
    check(`${sym} ${k} was created in the listed transaction`, same((await receipt(x.tx)).contractAddress, x.address));
    const s = await retry(async () => { const r = await fetch(`https://sourcify.dev/server/v2/contract/97/${x.address}`); if (!r.ok && r.status !== 404) throw new Error(String(r.status)); return r.json(); });
    check(`${sym} ${k} is verified on Sourcify`, Boolean(s.match));
  }));
  for (const [what, address, name, want] of [
    ["sells the listed coin", app, "coin", c.contracts.shielded.address], ["pays private dollars", app, "dollar", d.cUSD], ["reads SignedPrice", app, "feed", price], ["refuses old prices", app, "maxPriceAge", MAX_PRICE_AGE],
    ["falls back to Chainlink's testnet feed", price, "backup", COINS[sym].backup], ["takes only this coin's feed", price, "digest", n.digest], ["needs enough signatures", price, "needed", n.needed],
  ]) check(`${sym} ${what}`, same(await read(address, VIEW, name), want));

  // Chainlink's node set has not changed, and the newest signed price is recent.
  const [live, signed, held] = await Promise.all([livePrice(sym), retry(() => signedPrice(sym), 3), feedNow(price)]);
  check(`${sym} Chainlink's node set is the one we deployed`, same(signed.context[0], n.digest));
  check(`${sym} the signed price is under 5 minutes old`, Date.now() / 1000 - signedAt(signed) < 300);
  check(`${sym} the contract's price is within 10% of the live one`, Math.abs(Number(held.price) / Number(live.raw) - 1) < 0.1);

  // Every transaction of the test orders did what the README says.
  const run = load(`order-run-${sym.toLowerCase()}.json`).steps;
  for (const [k, v] of Object.entries(run)) for (const hash of [v.tx, v.checkTx, v.resolveTx].filter(Boolean)) check(`${sym} ${k} succeeded`, (await receipt(hash)).status === "success");
  const at = async (k) => receipt(run[k].resolveTx);
  check(`${sym} the first order kept waiting`, events(VIEW, await at("round, should wait"), "NotYet").length === 1);
  for (const [k, id] of [["round, stop-loss should sell", run["place, stop-loss already reached"].id], ["round, take-profit should sell", run["place, take-profit already reached"].id]]) {
    const [sold] = events(APP_ABI, await at(k), "Sold"), o = await read(app, APP_ABI, "order", [BigInt(id)]);
    check(`${sym} ${k}, for the listed amount`, sold && Number(sold.proceeds) / 1e6 === run[k].sold);
    check(`${sym} order ${id} is sold on chain`, o.state === 4 && o.proceeds === sold.proceeds);
    const [fired] = events(VIEW, await at(k), "Fired");
    check(`${sym} order ${id} was paid within 4% of the price at its check`, Number(sold.proceeds) / 1e6 >= 0.96 * (Number(fired.size) / 1e6) * (Number(fired.price) / 1e8));
  }
}
/** The owner shared the BTC orders with one viewer, then stopped. */
async function share() {
  for (const [k, v] of Object.entries(load("share-run-btc.json").steps)) if (v.tx) check(`BTC ${k} succeeded`, (await receipt(v.tx)).status === "success");
}
const t0 = Date.now();
/** Who holds the key to the hidden numbers, and what a sale pays. */
async function zama() {
  const KMS = "0x1F7CAD0c05fDED5F988683AdfDB4F242b310cdcB"; // in Zama's own ZamaConfig.sol, for BNB Chain testnet
  const abi = parseAbi(["function getKmsSigners() view returns (address[])", "function getThreshold() view returns (uint256)", "function underlying() view returns (address)"]);
  check("the key is split between 13 operators", (await read(KMS, abi, "getKmsSigners")).length === 13);
  check("an answer needs 7 of their signatures", (await read(KMS, abi, "getThreshold")) === 7n);
  check("cUSDC can be turned back into Zama's test USDC", same(await read(d.cUSD, abi, "underlying"), d.usd));
}
await Promise.all([zama(), share(), ...Object.keys(COINS).map(coin)]);
console.log(`${passed} passed, ${failed.length} failed, in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
process.exit(failed.length ? 1 : 0);
