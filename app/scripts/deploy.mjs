// Deploy Afterdark and its test market on BSC testnet. Resumes if it stops.
//   DEPLOYER_KEY_FILE=/path/key node scripts/deploy.mjs
import fs from "node:fs";
import path from "node:path";
import { parseAbi } from "viem";
import { art, confirm, CUSD, FEED, feedNow, MAX_PRICE_AGE, read, ROOT, ROUTER, send, sleep, USD, wallet } from "./lib.mjs";

const w = wallet(process.env.DEPLOYER_KEY_FILE);
const FILE = path.join(ROOT, "contracts/deployments/bsc-testnet.json");
const d = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, "utf8"))
  : { chainId: 97, feed: FEED, router: ROUTER, usd: USD, cUSD: CUSD, maxPriceAge: Number(MAX_PRICE_AGE), contracts: {}, txs: {} };
const save = () => fs.writeFileSync(FILE, JSON.stringify(d, null, 2) + "\n");
async function deploy(key, file, name, args) {
  if (d.contracts[key]) return d.contracts[key].address;
  const a = art(file, name);
  const r = await confirm(await w.walletClient.deployContract({ abi: a.abi, bytecode: a.bytecode, args }));
  d.contracts[key] = { name, address: r.contractAddress, tx: r.transactionHash, block: Number(r.blockNumber), gas: Number(r.gasUsed), args: args.map(String) };
  save(); console.log(key, r.contractAddress);
  return r.contractAddress;
}
const btc = await deploy("tBTC", "test/Testnet", "TestBTC", []);
const cBTC = await deploy("cBTC", "ShieldedToken", "ShieldedToken", [btc, "Shielded Test Bitcoin", "ctBTC"]);
await deploy("afterdark", "Afterdark", "Afterdark", [cBTC, CUSD, FEED, ROUTER, MAX_PRICE_AGE]);
const FACTORY = parseAbi(["function factory() view returns (address)", "function getPair(address,address) view returns (address)", "function createPair(address,address) returns (address)"]);
const PAIR = parseAbi(["function mint(address) returns (uint256)", "function getReserves() view returns (uint112,uint112,uint32)", "function token0() view returns (address)"]);
const factory = await read(ROUTER, FACTORY, "factory");
let pair = await read(factory, FACTORY, "getPair", [btc, USD]);
if (BigInt(pair) === 0n) {
  d.txs.createPair = (await send(w, factory, FACTORY, "createPair", [btc, USD])).transactionHash;
  for (let i = 0; i < 20 && BigInt(pair) === 0n; i++) { await sleep(1000); pair = await read(factory, FACTORY, "getPair", [btc, USD]); }
  if (BigInt(pair) === 0n) throw new Error("pool not visible yet, run again");
}
d.pair = pair; save(); console.log("pair", pair);
const market = await deploy("testMarket", "test/Testnet", "TestMarket", [pair, btc, USD, FEED]);
if (!d.txs.firstLiquidity) {
  // First liquidity: 100 tBTC and 1,000,000 test dollars. The LP tokens are
  // sent to the test market, which cannot move them: the pool stays put.
  const MINT = parseAbi(["function mint(address,uint256)"]);
  await send(w, btc, MINT, "mint", [pair, 100n * 10n ** 8n]);
  await send(w, USD, MINT, "mint", [pair, 1_000_000n * 10n ** 6n]);
  d.txs.firstLiquidity = (await send(w, pair, PAIR, "mint", [market])).transactionHash; save();
}
d.txs.align = (await send(w, market, art("test/Testnet", "TestMarket").abi, "align")).transactionHash; save();
const [r0, r1] = await read(pair, PAIR, "getReserves");
const first = (await read(pair, PAIR, "token0")).toLowerCase() === btc.toLowerCase();
const [b, u] = first ? [r0, r1] : [r1, r0];
console.log("pool", Number(b) / 1e8, "tBTC", Number(u) / 1e6, "USD, price", Number(u) * 100 / Number(b), "feed", Number((await feedNow()).price) / 1e8);
process.exit(0);
