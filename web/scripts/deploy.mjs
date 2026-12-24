// Deploy Afterdark for BTC, BNB and ETH on BSC testnet. Resumes if it stops.
//   DEPLOYER_KEY_FILE=/path/key node scripts/deploy.mjs
import fs from "node:fs";
import path from "node:path";
import { parseAbi } from "viem";
import { art, COINS, confirm, CUSD, feedNow, MAX_PRICE_AGE, read, ROOT, ROUTER, send, sleep, USD, wallet } from "./lib.mjs";

const w = wallet(process.env.DEPLOYER_KEY_FILE);
const FILE = path.join(ROOT, "contracts/deployments/bsc-testnet.json");
const d = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, "utf8"))
  : { chainId: 97, router: ROUTER, usd: USD, cUSD: CUSD, maxPriceAge: Number(MAX_PRICE_AGE), coins: {} };
const NODES = JSON.parse(fs.readFileSync(path.join(ROOT, "contracts/deployments/chainlink-nodes.json"), "utf8")); // from chainlink-nodes.mjs
const save = () => fs.writeFileSync(FILE, JSON.stringify(d, null, 2) + "\n");
const FACTORY = parseAbi(["function factory() view returns (address)", "function getPair(address,address) view returns (address)", "function createPair(address,address) returns (address)"]);
const PAIR = parseAbi(["function mint(address) returns (uint256)", "function getReserves() view returns (uint112,uint112,uint32)", "function token0() view returns (address)"]);
const MINT = parseAbi(["function mint(address,uint256)"]);
const factory = await read(ROUTER, FACTORY, "factory");

for (const [sym, { name, backup }] of Object.entries(COINS)) {
  const c = (d.coins[sym] ??= { name, backup, contracts: {}, txs: {} });
  const deploy = async (key, file, contract, args) => {
    if (c.contracts[key]) return c.contracts[key].address;
    const a = art(file, contract);
    const r = await confirm(await w.walletClient.deployContract({ abi: a.abi, bytecode: a.bytecode, args }));
    c.contracts[key] = { name: contract, address: r.contractAddress, tx: r.transactionHash, block: Number(r.blockNumber), args: args.map(String) };
    save(); await sleep(1200);
    return r.contractAddress;
  };
  const coin = await deploy("coin", "test/Testnet", "TestCoin", [`${name} (Mock)`, `${sym}Mock`]);
  const shielded = await deploy("shielded", "ShieldedToken", "ShieldedToken", [coin, `Confidential ${name} (Mock)`, `c${sym}Mock`]);
  const { digest, needed, signers } = NODES[sym];
  const feed = await deploy("price", "SignedPrice", "SignedPrice", [backup, digest, BigInt(needed), signers]);
  await deploy("afterdark", "Afterdark", "Afterdark", [shielded, CUSD, feed, ROUTER, MAX_PRICE_AGE]);
  let pair = await read(factory, FACTORY, "getPair", [coin, USD]);
  if (BigInt(pair) === 0n) {
    c.txs.createPair = (await send(w, factory, FACTORY, "createPair", [coin, USD])).transactionHash;
    for (let i = 0; i < 20 && BigInt(pair) === 0n; i++) { await sleep(1000); pair = await read(factory, FACTORY, "getPair", [coin, USD]); }
    if (BigInt(pair) === 0n) throw new Error("pool not visible yet, run again");
  }
  c.pair = pair; save();
  const market = await deploy("market", "test/Testnet", "TestMarket", [pair, shielded, USD, feed]);
  if (!c.txs.firstLiquidity) {
    // About 1,000,000 test dollars a side. The LP tokens go to the test
    // market, which cannot move them: the pool stays put.
    const { price } = await feedNow(feed);
    await send(w, coin, MINT, "mint", [pair, (1_000_000n * 10n ** 26n) / price]);
    await send(w, USD, MINT, "mint", [pair, 1_000_000n * 10n ** 6n]);
    await sleep(1200);
    c.txs.firstLiquidity = (await send(w, pair, PAIR, "mint", [market])).transactionHash; save();
    await sleep(1200);
  }
  c.txs.align = (await send(w, market, art("test/Testnet", "TestMarket").abi, "align")).transactionHash; save();
  await sleep(1200);
  const [r0, r1] = await read(pair, PAIR, "getReserves");
  const [q, u] = (await read(pair, PAIR, "token0")).toLowerCase() === coin.toLowerCase() ? [r0, r1] : [r1, r0];
  console.log(sym, c.contracts.afterdark.address, "pool", (Number(u) * 1e12 / Number(q)).toFixed(2), "feed", Number((await feedNow(feed)).price) / 1e8);
}
process.exit(0);
