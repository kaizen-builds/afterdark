// Addresses, ABIs and plain reads shared by the website and the app.
import { createPublicClient, fallback, http, parseAbi, type Address, type Hex } from "viem";
import { bscTestnet } from "viem/chains";

import { liveHistory, livePrice } from "./live.ts";
import deployed from "../../../contracts/deployments/bsc-testnet.json" with { type: "json" };

export const CHAIN = bscTestnet;
export const EXPLORER = "https://testnet.bscscan.com";
export const RPC = "https://bsc-testnet.bnbchain.org";
export const SYMBOLS = ["BTC", "BNB", "ETH"] as const;
export type Sym = (typeof SYMBOLS)[number];

export interface Coin { sym: Sym; name: string; price: Address; shielded: Address; afterdark: Address; market: Address }
export const COINS = Object.fromEntries(
  SYMBOLS.map((sym) => {
    const c = deployed.coins[sym];
    return [sym, {
      sym, name: c.name, price: c.contracts.price.address, shielded: c.contracts.shielded.address,
      afterdark: c.contracts.afterdark.address, market: c.contracts.market.address,
    }];
  }),
) as Record<Sym, Coin>;
export const CUSD = deployed.cUSD as Address;
export const MAX_PRICE_AGE = deployed.maxPriceAge;

export const APP_ABI = parseAbi([
  "struct Order { address owner; uint8 state; uint80 roundId; uint64 price; uint64 size; uint256 proceeds; bytes32 amount; bytes32 low; bytes32 high; bytes32 request; }",
  "function place(bytes32 amount, bytes32 low, bytes32 high, bytes proof) returns (uint256)",
  "function close(uint256 id)",
  "function check(uint256[] ids)",
  "function resolve(uint256 id, uint64 answer, bytes proof)",
  "function sell(uint256 id)",
  "function order(uint256 id) view returns (Order)",
  "function ordersOf(address owner) view returns (uint256[])",
  "function count() view returns (uint256)",
  "event Placed(uint256 indexed id, address indexed owner)",
  "event Checked(uint256 indexed id, uint80 roundId, uint64 price, bytes32 request)",
  "event NotYet(uint256 indexed id)",
  "event Fired(uint256 indexed id, uint64 size, uint64 price)",
  "event Sold(uint256 indexed id, uint256 proceeds)",
  "event SaleRefused(uint256 indexed id)",
  "error BadPrice()",
  "error StalePrice(uint256 updatedAt)",
  "error AlreadyChecked(uint256 id, uint80 roundId)",
  "error WrongState(uint256 id)",
  "error NotOwner()",
]);
export const TOKEN_ABI = parseAbi([
  "function confidentialBalanceOf(address) view returns (bytes32)",
  "function isOperator(address holder, address spender) view returns (bool)",
  "function setOperator(address operator, uint48 until)",
]);
export const MARKET_ABI = parseAbi([
  "function faucet(uint256 amount)",
  "function alignAndResolve(address app, uint256 id, uint64 answer, bytes proof)",
  "function alignAndSell(address app, uint256 id)",
]);
export const PRICE_ABI = parseAbi([
  "struct Signed { bytes32[3] context; bytes report; bytes32[] rs; bytes32[] ss; bytes32 vs; }",
  "function postAndCheck(Signed s, address app, uint256[] ids)",
  "error WrongFeed(bytes32 digest)",
  "error WrongSignatures()",
]);
export const FEED_ABI = parseAbi([
  "function latestRoundData() view returns (uint80,int256,uint256,uint256,uint80)",
]);

export const STATE = ["None", "Waiting", "Checking", "Unsold", "Sold", "Closed"] as const;
export type StateName = (typeof STATE)[number];

export const client = createPublicClient({ chain: CHAIN, transport: fallback([http(RPC, { batch: true }), http()]) });

export interface Price { raw: bigint; usd: number; at: number }
/** Chainlink's live price. If that cannot be read, the last price our contract was given. */
export async function readPrice(coin: Coin): Promise<Price> {
  try {
    const { raw, usd, at } = await livePrice(coin.sym);
    return { raw, usd, at };
  } catch {
    const r = await client.readContract({ address: coin.price, abi: FEED_ABI, functionName: "latestRoundData" });
    return { raw: r[1], usd: Number(r[1]) / 1e8, at: Number(r[3]) };
  }
}
export const readHistory = (coin: Coin, every?: number) => liveHistory(coin.sym, every);

export interface Order {
  coin: Sym; id: number; owner: Address; state: StateName; roundId: bigint; price: number;
  size: bigint; proceeds: bigint; amount: Hex; low: Hex; high: Hex; request: Hex;
}
export async function readOrder(coin: Coin, id: number): Promise<Order> {
  const o = await client.readContract({ address: coin.afterdark, abi: APP_ABI, functionName: "order", args: [BigInt(id)] });
  return { ...o, coin: coin.sym, id, state: STATE[o.state] ?? "None", price: Number(o.price) / 1e8 };
}
export const readCount = async (coin: Coin) =>
  Number(await client.readContract({ address: coin.afterdark, abi: APP_ABI, functionName: "count" }));

export const usd = (n: number, digits = n < 10_000 ? 2 : 0) =>
  `$${n.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
export const ago = (at: number, now = Date.now() / 1000) => {
  const s = Math.max(0, Math.round(now - at)), m = Math.round(s / 60);
  return s < 90 ? `${s} s ago` : m < 60 ? `${m} min ago` : `${Math.floor(m / 60)} h ${m % 60} min ago`;
};
export const short = (h: string, a = 6, b = 4) => `${h.slice(0, a)}…${h.slice(-b)}`;
