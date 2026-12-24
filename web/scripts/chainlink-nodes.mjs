// Who signs Chainlink's main BNB Chain prices? Read from the reports Chainlink's own contract
// accepted, and written down for the deploy. Also keeps one real report per coin for the tests.
//   node scripts/chainlink-nodes.mjs
import fs from "node:fs";
import path from "node:path";
import { concat, keccak256, recoverAddress, size } from "viem";
import { CHAINLINK, signedPrices } from "../src/lib/live.ts";
import { ROOT } from "./lib.mjs";

const out = {};
for (const sym of Object.keys(CHAINLINK)) {
  const list = await signedPrices(sym, Number(process.env.BLOCKS ?? 9000), 80);
  const signers = new Set(), digests = new Set(), counts = new Set();
  for (const s of list) {
    const hash = keccak256(concat([keccak256(s.report), ...s.context]));
    digests.add(s.context[0]); counts.add(s.rs.length);
    for (let i = 0; i < s.rs.length; i++)
      signers.add(await recoverAddress({ hash, signature: { r: s.rs[i], s: s.ss[i], v: BigInt(`0x${s.vs.slice(2 + 2 * i, 4 + 2 * i)}`) + 27n } }));
  }
  console.log(sym, list.length, "reports,", signers.size, "signers,", [...counts], "signatures each,", digests.size, "digest", size(list.at(-1).report), "bytes");
  if (digests.size !== 1 || counts.size !== 1) throw new Error(`${sym}: the node set changed inside this window, run again`);
  out[sym] = { feed: CHAINLINK[sym], digest: [...digests][0], needed: [...counts][0], signers: [...signers].sort(), sample: list.at(-1) };
}
fs.writeFileSync(path.join(ROOT, "contracts/deployments/chainlink-nodes.json"), JSON.stringify(out, null, 2) + "\n");
process.exit(0);
