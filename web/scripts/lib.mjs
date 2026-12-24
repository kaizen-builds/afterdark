// Shared by the testnet scripts. Keys are read from files outside the repo and never printed.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createPublicClient, createWalletClient, http, parseAbi, parseEventLogs } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { bscTestnet } from "viem/chains";
import { ZamaSDK } from "@zama-fhe/sdk";
import { bscTestnet as fheBscTestnet } from "@zama-fhe/sdk/chains";
import { node } from "@zama-fhe/sdk/node";
import { createConfig } from "@zama-fhe/sdk/viem";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const RPC = process.env.RPC_BSC_TESTNET ?? "https://bsc-testnet.bnbchain.org";
export const COINS = {
  // Chainlink's own price feeds on BSC testnet. They are only the backup now: see SignedPrice.sol.
  BTC: { name: "Bitcoin", backup: "0x5741306c21795FdCBb9b265Ea0255F499DFe515C" },
  BNB: { name: "BNB", backup: "0x2514895c72f50D8bd4B4F9b1110F0D6bD2c97526" },
  ETH: { name: "Ether", backup: "0x143db3CEEfbdfe5631aDD3E50f7614B6ba708BA7" },
};
export const ROUTER = "0xD99D1c33F9fC3444f8101754aBC46c52416550D1"; // PancakeSwap v2, BSC testnet
export const USD = "0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC"; // Zama's USDCMock
export const CUSD = "0xbD875FBC6048461f703691793049Da082CeF9e78"; // Zama's cUSDCMock
export const MAX_PRICE_AGE = 10800n;
export const STATES = ["None", "Waiting", "Checking", "Unsold", "Sold", "Closed"];
export const art = (file, name) => JSON.parse(fs.readFileSync(path.join(ROOT, `contracts/artifacts/contracts/${file}.sol/${name}.json`), "utf8"));
export const FEED_ABI = parseAbi(["function latestRoundData() view returns (uint80,int256,uint256,uint256,uint80)"]);
/** Just what the checker needs, so it can run without compiling the contracts. */
export const APP_ABI = parseAbi([
  "struct Order { address owner; uint8 state; uint80 roundId; uint64 price; uint64 size; uint256 proceeds; bytes32 amount; bytes32 low; bytes32 high; bytes32 request; }",
  "function order(uint256 id) view returns (Order)",
  "function count() view returns (uint256)",
  "function check(uint256[] ids)",
  "function resolveNotYet(uint256[] ids, bytes proof)",
  "event Checked(uint256 indexed id, uint80 roundId, uint64 price, bytes32 request)",
  "event Sold(uint256 indexed id, uint256 proceeds)",
  "error AlreadyChecked(uint256 id, uint80 roundId)",
  "error StalePrice(uint256 updatedAt)",
  "error WrongState(uint256 id)",
]);
export const PRICE_ABI = parseAbi([
  "struct Signed { bytes32[3] context; bytes report; bytes32[] rs; bytes32[] ss; bytes32 vs; }",
  "function post(Signed s)",
  "function postAndCheck(Signed s, address app, uint256[] ids)",
  "error WrongFeed(bytes32 digest)",
  "error WrongSignatures()",
]);
export const MARKET_ABI = parseAbi([
  "function alignAndResolve(address app, uint256 id, uint64 answer, bytes proof)",
  "function alignAndSell(address app, uint256 id)",
]);
export const pub = createPublicClient({ chain: bscTestnet, transport: http(RPC, { retryCount: 5 }), pollingInterval: 300 });
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export async function retry(fn, tries = 8, ms = 1500) {
  for (let t = 1; ; t++) try { return await fn(); } catch (e) { if (t >= tries) throw e; await sleep(ms); }
}
export function wallet(file, value) {
  const key = (value || fs.readFileSync(file, "utf8")).trim();
  const account = privateKeyToAccount(key.startsWith("0x") ? key : `0x${key}`);
  const walletClient = createWalletClient({ account, chain: bscTestnet, transport: http(RPC, { retryCount: 5 }) });
  const chain = { ...fheBscTestnet, network: RPC };
  const sdk = new ZamaSDK(createConfig({ chains: [chain], publicClient: pub, walletClient, relayers: { [chain.id]: node() } }));
  return { account, address: account.address, walletClient, sdk };
}
export async function confirm(hash) {
  const r = await pub.waitForTransactionReceipt({ hash, timeout: 90_000 });
  if (r.status !== "success") throw new Error(`reverted: ${hash}`);
  return r;
}
export async function send(w, address, abi, functionName, args = []) {
  const gas = await retry(() => pub.estimateContractGas({ address, abi, functionName, args, account: w.account }), 6, 1000);
  return confirm(await w.walletClient.writeContract({ address, abi, functionName, args, gas: (gas * 3n) / 2n }));
}
export const read = (address, abi, functionName, args = []) => retry(() => pub.readContract({ address, abi, functionName, args }));
export async function decryptAs(w, contract, handle) {
  return retry(async () => {
    await w.sdk.permits.grantPermit([contract]);
    const out = await w.sdk.decryption.decryptValues([{ encryptedValue: handle, contractAddress: contract }]);
    return out[handle];
  }, 6, 3000);
}
export const events = (abi, r, eventName) => parseEventLogs({ abi, logs: r.logs, eventName }).map((l) => l.args);
export const feedNow = async (feed) => {
  const r = await read(feed, FEED_ABI, "latestRoundData");
  return { roundId: r[0], price: r[1], at: Number(r[3]) };
};
