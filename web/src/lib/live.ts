// Chainlink's main BNB Chain price, about one a minute, and the signed report behind it.
// Only reading: nothing here sends a transaction on the main network. No imports from the
// rest of the app, so the scripts can use it too.
import { createPublicClient, decodeFunctionData, fallback, hexToBigInt, http, parseAbi, type Address, type Hex } from "viem";
import { bsc } from "viem/chains";

/** Chainlink's own price feeds on BNB Chain, the main network. */
export const CHAINLINK = {
  BTC: "0x264990fbd0A4796A3E3d8E37C4d5F87a3aCa5Ebf",
  BNB: "0x0567F2323251f0Aab15c8dFb1967E4e8A7D42aeE",
  ETH: "0x9ef1B8c0E4F7dc8bF5719Ea496883DC6401d5b2e",
} as const satisfies Record<string, Address>;
export type LiveSym = keyof typeof CHAINLINK;

export const mainnet = createPublicClient({
  chain: bsc, transport: fallback([http("https://bsc-rpc.publicnode.com", { batch: true }), http("https://bsc-dataseed.bnbchain.org")]),
});
const ABI = parseAbi([
  "function aggregator() view returns (address)",
  "function latestRoundData() view returns (uint80,int256,uint256,uint256,uint80)",
  "function getRoundData(uint80) view returns (uint80,int256,uint256,uint256,uint80)",
  "function forward(address to, bytes data)",
  "function transmit(bytes32[3] context, bytes report, bytes32[] rs, bytes32[] ss, bytes32 rawVs)",
  "event NewTransmission(uint32 indexed aggregatorRoundId, int192 answer, address transmitter, uint32 observationsTimestamp, int192[] observations, bytes observers, int192 juelsPerFeeCoin, bytes32 configDigest, uint40 epochAndRound)",
]);
const TRANSMITTED = ABI.find((x) => x.type === "event")!;

export interface LivePrice { round: bigint; raw: bigint; usd: number; at: number }
/** `at` is when Chainlink's nodes agreed on the price. It is also the number our contract keeps. */
export async function livePrice(sym: LiveSym): Promise<LivePrice> {
  const r = await mainnet.readContract({ address: CHAINLINK[sym], abi: ABI, functionName: "latestRoundData" });
  return { round: r[0], raw: r[1], usd: Number(r[1]) / 1e8, at: Number(r[2]) };
}

/** Past prices, `every` rounds apart. A round is about 66 seconds, so 4 apart reaches a little over a day back. */
const ROUNDS = 340;
export async function liveHistory(sym: LiveSym, every = 4): Promise<{ at: number; usd: number }[]> {
  const { round } = await livePrice(sym);
  const got = await mainnet.multicall({
    batchSize: 8_192,
    contracts: Array.from({ length: ROUNDS }, (_, i) => ({ address: CHAINLINK[sym], abi: ABI, functionName: "getRoundData", args: [round - BigInt(i * every)] }) as const),
  });
  const out = got.flatMap((r) => (r.status === "success" && r.result[1] > 0n ? [{ at: Number(r.result[2]), usd: Number(r.result[1]) / 1e8 }] : []));
  if (!out.length) throw new Error("No past prices came back");
  return out;
}

/** What Chainlink's nodes signed, exactly as they sent it. */
export interface Signed { context: readonly [Hex, Hex, Hex]; report: Hex; rs: readonly Hex[]; ss: readonly Hex[]; vs: Hex }
export const signedAt = (s: Signed) => Number(hexToBigInt(s.report.slice(0, 66) as Hex));

/** The signed reports of the last `blocks` blocks, oldest first. A block takes about half a second. */
export async function signedPrices(sym: LiveSym, blocks = 600, most = 1): Promise<Signed[]> {
  const [address, head] = await Promise.all([
    mainnet.readContract({ address: CHAINLINK[sym], abi: ABI, functionName: "aggregator" }), mainnet.getBlockNumber(),
  ]);
  const logs = await mainnet.getLogs({ address, event: TRANSMITTED, fromBlock: head - BigInt(blocks) });
  return Promise.all(logs.slice(-most).map(async (l) => {
    const tx = await mainnet.getTransaction({ hash: l.transactionHash });
    let call = decodeFunctionData({ abi: ABI, data: tx.input });
    if (call.functionName === "forward") call = decodeFunctionData({ abi: ABI, data: call.args[1] });
    if (call.functionName !== "transmit") throw new Error("Chainlink sent this price in a way we do not know");
    const [context, report, rs, ss, vs] = call.args;
    return { context, report, rs, ss, vs };
  }));
}
export async function signedPrice(sym: LiveSym): Promise<Signed> {
  const [s] = await signedPrices(sym);
  if (!s) throw new Error("No signed Chainlink price in the last minutes");
  return s;
}
