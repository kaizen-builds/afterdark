import assert from "node:assert/strict";
import fs from "node:fs";
import { describe, it } from "node:test";
import { network } from "hardhat";
import { concat, encodeAbiParameters, hexToNumber, keccak256, type Address, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";

interface Signed { context: [Hex, Hex, Hex]; report: Hex; rs: Hex[]; ss: Hex[]; vs: Hex }
interface Nodes { feed: Address; digest: Hex; needed: number; signers: Address[]; sample: Signed }
const REAL = JSON.parse(fs.readFileSync(new URL("../deployments/chainlink-nodes.json", import.meta.url), "utf8")) as Record<"BTC" | "BNB" | "ETH", Nodes>;
const ZERO = `0x${"00".repeat(32)}` as Hex, DIGEST = `0x${"ab".repeat(32)}` as Hex;

void describe("SignedPrice", async function () {
  const { viem } = await network.create() as any;
  const keys = Array.from({ length: 16 }, () => privateKeyToAccount(generatePrivateKey()));

  /** A report like Chainlink's, signed by our own test nodes. */
  async function sign(at: number, prices: bigint[], by = keys.slice(0, 6), digest = DIGEST): Promise<Signed> {
    const report = encodeAbiParameters([{ type: "uint32" }, { type: "bytes32" }, { type: "int192[]" }, { type: "int192" }], [at, ZERO, prices, 1n]);
    const context: Signed["context"] = [digest, ZERO, ZERO], hash = keccak256(concat([keccak256(report), ...context]));
    const sigs = await Promise.all(by.map((k) => k.sign({ hash })));
    const vs = `0x${sigs.map((x) => (parseInt(x.slice(130), 16) - 27).toString(16).padStart(2, "0")).join("").padEnd(64, "0")}` as Hex;
    return { context, report, rs: sigs.map((x) => x.slice(0, 66) as Hex), ss: sigs.map((x) => `0x${x.slice(66, 130)}` as Hex), vs };
  }
  async function kit(n: Pick<Nodes, "digest" | "needed" | "signers"> = { digest: DIGEST, needed: 6, signers: keys.map((k) => k.address) }) {
    const backup = await viem.deployContract("MockFeed");
    await backup.write.set([100n, 1_000n]);
    return { backup, feed: await viem.deployContract("SignedPrice", [backup.address, n.digest, BigInt(n.needed), n.signers]) };
  }
  const latest = async (feed: any) => { const r = await feed.read.latestRoundData(); return { round: r[0], price: r[1], at: r[3] }; };
  const refused = (p: Promise<unknown>, name: string) => assert.rejects(p, (e: Error) => e.message.includes(name));

  for (const sym of ["BTC", "BNB", "ETH"] as const)
    void it(`takes a real ${sym} price signed by Chainlink's own nodes`, async () => {
      const n = REAL[sym], { feed } = await kit(n);
      await feed.write.post([n.sample]);
      const at = hexToNumber(n.sample.report.slice(0, 66) as Hex), got = await latest(feed);
      assert.equal(got.at, BigInt(at));
      assert.equal(got.round, BigInt(at));
      assert.ok(got.price > 10n * 10n ** 8n, String(got.price));
      const gas = await feed.estimateGas.post([n.sample]);
      assert.ok(gas < 200_000n, `gas ${gas}`);
    });

  void it("refuses a real price changed by one digit, or sent to another coin's feed", async () => {
    const { feed } = await kit(REAL.BTC), s = REAL.BTC.sample;
    const flip = (h: Hex, i: number) => `${h.slice(0, i)}${h[i] === "1" ? "2" : "1"}${h.slice(i + 1)}` as Hex;
    await refused(feed.write.post([{ ...s, report: flip(s.report, 65) }]), "WrongSignatures"); // the time
    await refused(feed.write.post([{ ...s, report: flip(s.report, 2 + 64 * 14 - 1) }]), "WrongSignatures"); // a price
    await refused(feed.write.post([{ ...s, context: [s.context[0], flip(s.context[1], 65), s.context[2]] }]), "WrongSignatures");
    await refused(feed.write.post([REAL.ETH.sample]), "WrongFeed");
    assert.equal((await latest(feed)).price, 100n, "still the backup price");
  });

  void it("needs enough different known nodes", async () => {
    const { feed } = await kit(), stranger = privateKeyToAccount(generatePrivateKey());
    await refused(feed.write.post([await sign(2_000, [5n], keys.slice(0, 5))]), "WrongSignatures");
    await refused(feed.write.post([await sign(2_000, [5n], [...keys.slice(0, 5), keys[0]!])]), "WrongSignatures");
    await refused(feed.write.post([await sign(2_000, [5n], [...keys.slice(0, 5), stranger])]), "WrongSignatures");
    const s = await sign(2_000, [5n]);
    await refused(feed.write.post([{ ...s, vs: `0x09${s.vs.slice(4)}` }]), "WrongSignatures"); // recovers nobody
    await feed.write.post([await sign(2_000, [5n], keys.slice(10))]);
    assert.equal((await latest(feed)).price, 5n);
  });

  void it("uses the middle price and never goes back in time", async () => {
    const { feed } = await kit();
    await feed.write.post([await sign(3_000, [10n, 20n, 30n])]);
    assert.deepEqual(await latest(feed), { round: 3_000n, price: 20n, at: 3_000n });
    await feed.write.post([await sign(2_999, [99n])]);
    await feed.write.post([await sign(3_000, [99n])]);
    assert.deepEqual(await latest(feed), { round: 3_000n, price: 20n, at: 3_000n });
  });

  void it("falls back to the testnet feed when that one is newer", async () => {
    const { feed, backup } = await kit();
    assert.deepEqual(await latest(feed), { round: 1_000n, price: 100n, at: 1_000n });
    await feed.write.post([await sign(3_000, [20n])]);
    await backup.write.set([111n, 4_000n]);
    assert.deepEqual(await latest(feed), { round: 4_000n, price: 111n, at: 4_000n });
    await feed.write.post([await sign(4_001, [30n])]);
    assert.equal((await latest(feed)).price, 30n);
  });

  void it("cannot be set up with too few signatures or the same node twice", async () => {
    const s = keys.map((k) => k.address);
    await refused(kit({ digest: DIGEST, needed: 5, signers: s }), "WrongSignatures");
    await refused(kit({ digest: DIGEST, needed: 6, signers: [...s.slice(0, 15), s[0]!] }), "WrongSignatures");
  });
});
