// One full order on BSC testnet: shield, place, wait, fire, sell, get shielded dollars.
//   OWNER_KEY_FILE=… STRANGER_KEY_FILE=… node scripts/run-order.mjs BTC
import fs from "node:fs";
import path from "node:path";
import { art, decryptAs, events, feedNow, read, retry, ROOT, send, STATES, wallet } from "./lib.mjs";

const A = wallet(process.env.OWNER_KEY_FILE), B = wallet(process.env.STRANGER_KEY_FILE);
const d = JSON.parse(fs.readFileSync(path.join(ROOT, "contracts/deployments/bsc-testnet.json"), "utf8"));
const SYM = process.argv[2] ?? "BTC", c = d.coins[SYM];
const FILE = path.join(ROOT, `contracts/deployments/order-run-${SYM.toLowerCase()}.json`);
const app = c.contracts.afterdark.address, shielded = c.contracts.shielded.address, market = c.contracts.market.address;
const APP = art("Afterdark", "Afterdark").abi, TOKEN = art("ShieldedToken", "ShieldedToken").abi, MARKET = art("test/Testnet", "TestMarket").abi;
const out = { chainId: 97, coin: SYM, app, owner: A.address, stranger: B.address, steps: {} };
const t0 = Date.now();
const note = (k, v) => { out.steps[k] = v; console.log(((Date.now() - t0) / 1000).toFixed(1) + "s", k, JSON.stringify(v)); };
const M = 1_000_000n;
const order = (id) => read(app, APP, "order", [id]);
const balance = async (token) => { const h = await read(token, TOKEN, "confidentialBalanceOf", [A.address]); return BigInt(h) === 0n ? 0n : BigInt(await decryptAs(A, token, h)); };

const { price } = await feedNow(c.feed);
note("price", { usd: Number(price) / 1e8 });
note("faucet", { tx: (await send(A, market, MARKET, "faucet", [3n * 10n ** 18n])).transactionHash, amount: `3 ${SYM}, already shielded` });
const coinBefore = await balance(shielded);
note("allow", { tx: (await send(A, shielded, TOKEN, "setOperator", [app, 281474976710655n])).transactionHash });
const usdBefore = await balance(d.cUSD);

async function place(units, pct, below) {
  const e = await retry(() => A.sdk.encrypt({ values: [{ value: units, type: "euint64" }, { value: (price * pct) / 100n, type: "euint64" }, { value: below, type: "ebool" }], contractAddress: app, userAddress: A.address }), 4, 3000);
  const r = await send(A, app, APP, "place", [...e.encryptedValues, e.inputProof]);
  return { tx: r.transactionHash, id: events(APP, r, "Placed")[0].id, gas: Number(r.gasUsed) };
}
async function round(id) {
  const t = Date.now();
  const c = await send(B, app, APP, "check", [[id]]); // a stranger can run every step
  const { request } = await order(id);
  const h = events(APP, c, "Checked")[0].request;
  if (h !== request) console.log("node lagged, using the event");
  const ans = await retry(() => B.sdk.decryption.decryptPublicValues([h]), 30, 700);
  const v = BigInt(ans.clearValues[h]);
  const r = v === 0n ? await send(B, app, APP, "resolve", [id, v, ans.decryptionProof]) : await send(B, market, MARKET, "alignAndResolve", [app, id, v, ans.decryptionProof]);
  return { checkTx: c.transactionHash, resolveTx: r.transactionHash, answer: String(v), seconds: +((Date.now() - t) / 1000).toFixed(1), checkGas: Number(c.gasUsed), resolveGas: Number(r.gasUsed), events: ["NotYet", "Fired", "Sold", "SaleRefused"].filter((n) => events(APP, r, n).length), sold: events(APP, r, "Sold").map((e) => Number(e.proceeds) / 1e6)[0] };
}
const wait = await place(M, 90n, true);
note("place, stop 10% under the price", { ...wait, id: Number(wait.id) });
const fire = await place(M / 2n, 104n, true);
note("place, stop above the price", { ...fire, id: Number(fire.id) });
note("round, should wait", await round(wait.id));
note("round, should sell", await round(fire.id));
const o = await order(fire.id);
note("order", { state: STATES[o.state], size: Number(o.size) / 1e6, proceedsUSD: Number(o.proceeds) / 1e6 });
await new Promise((r) => setTimeout(r, 2500));
note("owner's shielded dollars went up by", { usd: Number((await balance(d.cUSD)) - usdBefore) / 1e6 });
const spy = {};
for (const [n, h] of [["trigger of the waiting order", (await order(wait.id)).trigger], ["trigger of the sold order", o.trigger]])
  try { await B.sdk.permits.grantPermit([app]); await B.sdk.decryption.decryptValues([{ encryptedValue: h, contractAddress: app }]); spy[n] = "READ"; } catch (e) { spy[n] = `refused: ${e.name}`; }
note("stranger tries to read", spy);
note("close the waiting order", { tx: (await send(A, app, APP, "close", [wait.id])).transactionHash });
await new Promise((r) => setTimeout(r, 1500));
note("owner's shielded coins went down by", { coins: Number(coinBefore - (await balance(shielded))) / 1e6 });
out.at = new Date().toISOString();
fs.writeFileSync(FILE, JSON.stringify(out, (_, v) => typeof v === "bigint" ? String(v) : v, 2) + "\n");
process.exit(0);
