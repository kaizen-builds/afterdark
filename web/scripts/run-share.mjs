// One owner lets one viewer read their orders for one coin, then stops it. All on BSC testnet.
// The viewer never sends a transaction, so that wallet needs no BNB.
//   OWNER_KEY_FILE=… VIEWER_KEY_FILE=… node scripts/run-share.mjs BTC
import fs from "node:fs";
import path from "node:path";
import { parseAbi } from "viem";
import { CUSD, read, retry, ROOT, sleep, STATES, wallet } from "./lib.mjs";

const A = wallet(process.env.OWNER_KEY_FILE), V = wallet(process.env.VIEWER_KEY_FILE);
const d = JSON.parse(fs.readFileSync(path.join(ROOT, "contracts/deployments/bsc-testnet.json"), "utf8"));
const SYM = process.argv[2] ?? "BTC", OTHER = SYM === "ETH" ? "BNB" : "ETH";
const app = d.coins[SYM].contracts.afterdark.address, other = d.coins[OTHER].contracts.afterdark.address;
const ABI = parseAbi([
  "struct Order { address owner; uint8 state; uint80 roundId; uint64 price; uint64 size; uint256 proceeds; bytes32 amount; bytes32 low; bytes32 high; bytes32 request; }",
  "function order(uint256 id) view returns (Order)", "function ordersOf(address owner) view returns (uint256[])",
  "function confidentialBalanceOf(address) view returns (bytes32)",
]);
const out = { chainId: 97, coin: SYM, app, owner: A.address, viewer: V.address, steps: {} }, t0 = Date.now();
const note = (k, v) => { out.steps[k] = v; console.log(((Date.now() - t0) / 1000).toFixed(1) + "s", k, JSON.stringify(v)); };

const mine = async (at) => {
  const ids = (await read(at, ABI, "ordersOf", [A.address])).slice(-2);
  return Promise.all(ids.map(async (id) => ({ id: Number(id), at, ...(await read(at, ABI, "order", [id])) })));
};
/** What the viewer gets when it asks Zama for these numbers: the numbers, or a refusal. */
async function look(items) {
  try {
    await V.sdk.permits.grantDelegationPermit(A.address, [...new Set(items.map((i) => i.contractAddress))]);
    const got = await V.sdk.decryption.delegatedDecryptValues(items, A.address, { waitForPropagation: false });
    return items.map((i) => got[i.encryptedValue]);
  } catch (e) { return `refused: ${e.name}`; }
}
const three = (o) => [o.amount, o.low, o.high].map((encryptedValue) => ({ encryptedValue, contractAddress: o.at }));
const plain = (v) => (Array.isArray(v) ? { amount: Number(v[0]) / 1e6, stopLoss: Number(v[1]) / 1e8, takeProfit: Number(v[2]) / 1e8 } : v);

const orders = await mine(app), [foreign] = (await mine(other)).slice(-1), last = orders.at(-1);
if (!last) throw new Error(`the owner has no ${SYM} order`);
const cash = [{ encryptedValue: await read(CUSD, ABI, "confidentialBalanceOf", [A.address]), contractAddress: CUSD }];
note("before: the viewer tries to read", plain(await look(three(last))));

const until = new Date(Math.ceil(Date.now() / 1000) * 1000 + 24 * 3600_000);
const g = await A.sdk.delegations.delegateDecryption({ contractAddress: app, delegateAddress: V.address, expirationDate: until });
note("owner shares", { tx: g.txHash, until: until.toISOString() });
const t1 = Date.now();
let seen = "";
for (let i = 0; i < 40; i++) { seen = await look(three(last)); if (Array.isArray(seen)) break; await sleep(4000); }
note("Zama opened it after", { seconds: Math.round((Date.now() - t1) / 1000) });
for (const o of orders) note(`after: ${SYM} #${o.id}, ${STATES[o.state]}`, plain(await look(three(o))));
if (foreign) note(`after: ${OTHER} #${foreign.id}, never shared`, plain(await look(three(foreign))));
note("after: the owner's cUSDC balance, never shared", await look(cash));

const r = await retry(() => A.sdk.delegations.revokeDelegation({ contractAddress: app, delegateAddress: V.address }), 3, 3000);
note("owner stops sharing", { tx: r.txHash });
await sleep(3000);
note("stopped: the viewer tries again", plain(await look(three(last))));
out.at = new Date().toISOString();
fs.writeFileSync(process.env.OUT ?? path.join(ROOT, `contracts/deployments/share-run-${SYM.toLowerCase()}.json`), JSON.stringify(out, null, 2) + "\n");
process.exit(0);
