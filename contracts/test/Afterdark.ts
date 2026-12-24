import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { network } from "hardhat";
import { getAddress, toHex, type Address, type Hex } from "viem";

const P = 10n ** 8n; // price decimals
const M = 10n ** 6n; // shielded units
const State = { Waiting: 1, Checking: 2, Unsold: 3, Sold: 4, Closed: 5 } as const;
const AGE = 7200n;

void describe("Afterdark", async function () {
  const { fhevm, viem, networkHelpers } = await network.create() as any;
  const [alice, bob, carol] = await viem.getWalletClients();
  const pub = await viem.getPublicClient();
  const now = async () => (await pub.getBlock()).timestamp as bigint;
  const hex = (x: unknown) => (typeof x === "string" ? x : toHex(x as Uint8Array)) as Hex;

  async function kit(price = 47_000n) {
    const btc = await viem.deployContract("TestCoin", ["Bitcoin (Mock)", "BTCMock"]);
    const usd = await viem.deployContract("MockUSD");
    const cBTC = await viem.deployContract("ShieldedToken", [btc.address, "Shielded BTC", "cBTC"]);
    const cUSD = await viem.deployContract("ShieldedToken", [usd.address, "Shielded USD", "cUSD"]);
    const feed = await viem.deployContract("MockFeed");
    const router = await viem.deployContract("MockRouter");
    const app = await viem.deployContract("Afterdark", [cBTC.address, cUSD.address, feed.address, router.address, AGE]);
    const k = { btc, usd, cBTC, cUSD, feed, router, app };
    await setPrice(k, price);
    return k;
  }
  type Kit = any;
  type Wallet = typeof alice;
  const as = (name: string, c: { address: Address }, wallet: Wallet) => viem.getContractAt(name, c.address, { client: { wallet } });
  async function setPrice(k: Kit, price: bigint, pool = price) {
    await k.feed.write.set([price * P, await now()]);
    await k.router.write.set([pool * P]);
  }
  async function shield(k: Kit, w: Wallet, units: bigint) {
    await (await as("TestCoin", k.btc, w)).write.mint([w.account.address, units * 10n ** 12n]);
    await (await as("TestCoin", k.btc, w)).write.approve([k.cBTC.address, units * 10n ** 12n]);
    const c = await as("ShieldedToken", k.cBTC, w);
    await c.write.wrap([w.account.address, units * 10n ** 12n]);
    await c.write.setOperator([k.app.address, 281474976710655]);
  }
  async function seal(k: Kit, user: Address, amount: bigint, trigger: bigint, below: boolean) {
    const e = await fhevm.client.encryptValues({
      values: [{ type: "uint64", value: amount }, { type: "uint64", value: trigger * P }, { type: "bool", value: below }],
      contractAddress: k.app.address, userAddress: user,
    });
    return [...e.encryptedValues.map(hex), hex(e.inputProof)] as [Hex, Hex, Hex, Hex];
  }
  async function place(k: Kit, w: Wallet, amount: bigint, trigger: bigint, below: boolean) {
    const args = await seal(k, w.account.address, amount, trigger, below);
    await (await as("Afterdark", k.app, w)).write.place(args);
    return (await k.app.read.count()) - 1n as bigint;
  }
  const order = (k: Kit, id: bigint) => k.app.read.order([id]);
  async function answer(k: Kit, id: bigint) {
    const r = await fhevm.helpers.decryptPublicUint64WithSignatures({ euint64: (await order(k, id)).request });
    return { v: BigInt(r.clearValue), proof: r.checkSignaturesArgs.decryptionProof as Hex };
  }
  async function run(k: Kit, id: bigint) {
    await k.app.write.check([[id]]);
    const a = await answer(k, id);
    await k.app.write.resolve([id, a.v, a.proof]);
    return order(k, id);
  }
  async function balance(k: Kit, token: any, w: Wallet) {
    const euint64 = await token.read.confidentialBalanceOf([w.account.address]);
    if (BigInt(euint64) === 0n) return 0n;
    return BigInt(await fhevm.helpers.decryptUint64({ euint64, contractAddress: token.address, userAddress: w.account.address }));
  }

  for (const [name, trigger, below, fires] of [
    ["stop-loss, price above it", 45_000n, true, false],
    ["stop-loss, price exactly on it", 47_000n, true, true],
    ["stop-loss, price under it", 48_000n, true, true],
    ["take-profit, price under it", 50_000n, false, false],
    ["take-profit, price exactly on it", 47_000n, false, true],
    ["take-profit, price above it", 46_000n, false, true],
  ] as [string, bigint, boolean, boolean][])
    void it(`${name}: ${fires ? "sells" : "waits"}`, async () => {
      const k = await kit();
      await shield(k, alice, 2n * M);
      const id = await place(k, alice, M, trigger, below);
      const o = await run(k, id);
      assert.equal(o.state, fires ? State.Sold : State.Waiting);
      assert.equal(o.size, fires ? M : 0n);
      assert.equal(await balance(k, k.cBTC, alice), M, "the rest stays with the owner");
      assert.equal(await balance(k, k.cUSD, alice), fires ? 47_000n * M : 0n);
    });

  void it("waits, then sells after the price falls, and an old answer cannot be reused", async () => {
    const k = await kit();
    await shield(k, alice, M);
    const id = await place(k, alice, M, 45_000n, true);
    await k.app.write.check([[id]]);
    const first = await answer(k, id);
    await k.app.write.resolve([id, first.v, first.proof]);
    await assert.rejects(k.app.write.check([[id]]), /AlreadyChecked/);
    await setPrice(k, 44_900n);
    await k.app.write.check([[id]]);
    await assert.rejects(k.app.write.resolve([id, first.v, first.proof]));
    const a = await answer(k, id);
    await k.app.write.resolve([id, a.v, a.proof]);
    assert.equal((await order(k, id)).state, State.Sold);
    assert.equal(await balance(k, k.cUSD, alice), 44_900n * M);
  });

  void it("refuses a false answer in both directions", async () => {
    const k = await kit();
    await shield(k, alice, 2n * M);
    const waits = await place(k, alice, M, 45_000n, true);
    const fires = await place(k, alice, M, 48_000n, true);
    await k.app.write.check([[waits, fires]]);
    const a = await answer(k, waits), b = await answer(k, fires);
    await assert.rejects(k.app.write.resolve([waits, M, a.proof]), "cannot force a sale");
    await assert.rejects(k.app.write.resolve([fires, 0n, b.proof]), "cannot hide a hit");
    await assert.rejects(k.app.write.resolveNotYet([[fires], b.proof]), "cannot hide a hit in a group");
    await assert.rejects(k.app.write.resolve([waits, b.v, b.proof]), "cannot swap answers");
    await k.app.write.resolve([fires, b.v, b.proof]);
    await assert.rejects(k.app.write.resolve([fires, b.v, b.proof]), /WrongState/);
  });

  void it("settles many not-yet answers under one signature", async () => {
    const k = await kit();
    await shield(k, alice, 3n * M);
    const ids = [];
    for (const t of [40_000n, 41_000n, 42_000n]) ids.push(await place(k, alice, M, t, true));
    await k.app.write.check([ids]);
    const handles = await Promise.all(ids.map(async (i) => (await order(k, i)).request));
    const r = await fhevm.client.decryptPublicValuesWithSignatures?.({ encryptedValues: handles })
      ?? await fhevm.client.decryptPublicValues({ encryptedValues: handles });
    const proof = r.checkSignaturesArgs?.decryptionProof ?? r.decryptionProof;
    await assert.rejects(k.app.write.resolveNotYet([[ids[0], ids[0], ids[1]], proof]));
    await k.app.write.resolveNotYet([ids, proof]);
    for (const i of ids) assert.equal((await order(k, i)).state, State.Waiting);
  });

  void it("still settles when a stranger finishes the unwrap on the token first", async () => {
    const k = await kit();
    await shield(k, alice, M);
    const id = await place(k, alice, M, 48_000n, true);
    await k.app.write.check([[id]]);
    const a = await answer(k, id);
    await (await as("ShieldedToken", k.cBTC, bob)).write.finalizeUnwrap([(await order(k, id)).request, a.v, a.proof]);
    await assert.rejects(k.app.write.resolve([id, a.v - 1n, a.proof]));
    await k.app.write.resolve([id, a.v, a.proof]);
    assert.equal((await order(k, id)).state, State.Sold);
  });

  void it("does not sell under the floor, then sells when the market recovers", async () => {
    const k = await kit();
    await shield(k, alice, M);
    const id = await place(k, alice, M, 48_000n, true);
    await setPrice(k, 47_000n, 45_000n); // pool 4% under the feed
    assert.equal((await run(k, id)).state, State.Unsold);
    await k.app.write.sell([id]);
    assert.equal((await order(k, id)).state, State.Unsold);
    await setPrice(k, 47_000n, 46_000n);
    await k.app.write.sell([id]);
    assert.equal((await order(k, id)).state, State.Sold);
    assert.equal(await balance(k, k.cUSD, alice), 46_000n * M);
    await assert.rejects(k.app.write.sell([id]), /WrongState/);
  });

  void it("never traps coins: the feed goes silent after a hit and the owner takes them back", async () => {
    const k = await kit();
    await shield(k, alice, M);
    const id = await place(k, alice, M, 48_000n, true);
    await k.app.write.check([[id]]);
    const a = await answer(k, id);
    await networkHelpers.time.increase(Number(AGE) + 60);
    await k.app.write.resolve([id, a.v, a.proof]);
    assert.equal((await order(k, id)).state, State.Unsold);
    await assert.rejects((await as("Afterdark", k.app, bob)).write.close([id]), /NotOwner/);
    await k.app.write.close([id]);
    assert.equal(await balance(k, k.cBTC, alice), M);
    await assert.rejects(k.app.write.close([id]), /WrongState/);
  });

  void it("refuses to check against a stale or broken price", async () => {
    const k = await kit();
    await shield(k, alice, M);
    const id = await place(k, alice, M, 45_000n, true);
    await k.feed.write.set([47_000n * P, (await now()) - AGE - 5n]);
    await assert.rejects(k.app.write.check([[id]]), /StalePrice/);
    await k.feed.write.set([0n, await now()]);
    await assert.rejects(k.app.write.check([[id]]), /BadPrice/);
    await k.feed.write.set([-1n, await now()]);
    await assert.rejects(k.app.write.check([[id]]), /BadPrice/);
  });

  void it("gives the coins back when the owner closes, but not in the middle of a check", async () => {
    const k = await kit();
    await shield(k, alice, M);
    const id = await place(k, alice, M, 45_000n, true);
    assert.equal(await balance(k, k.cBTC, alice), 0n);
    await k.app.write.check([[id]]);
    await assert.rejects(k.app.write.close([id]), /WrongState/);
    const a = await answer(k, id);
    await k.app.write.resolve([id, a.v, a.proof]);
    await k.app.write.close([id]);
    assert.equal(await balance(k, k.cBTC, alice), M);
    await setPrice(k, 40_000n);
    await assert.rejects(k.app.write.check([[id]]), /WrongState/);
  });

  void it("keeps trigger, size and side unreadable, even after the order sells", async () => {
    const k = await kit();
    await shield(k, alice, 2n * M);
    const id = await place(k, alice, M, 48_000n, true);
    const o = await order(k, id);
    const read = (w: Wallet, euint64: Hex) => fhevm.helpers.decryptUint64({ euint64, contractAddress: k.app.address, userAddress: w.account.address });
    const shut = async () => {
      for (const h of [o.trigger, o.amount]) {
        await assert.rejects(read(bob, h));
        await assert.rejects(fhevm.helpers.decryptPublicUint64WithSignatures({ euint64: h }));
      }
      await assert.rejects(fhevm.helpers.decryptBool({ ebool: o.below, contractAddress: k.app.address, userAddress: bob.account.address }));
      await assert.rejects(fhevm.helpers.decryptPublicBoolWithSignatures({ ebool: o.below }));
    };
    await shut();
    assert.equal(BigInt(await read(alice, o.trigger)), 48_000n * P);
    assert.equal((await run(k, id)).state, State.Sold);
    await shut();
  });

  void it("does not let a stranger reuse someone's encrypted trigger", async () => {
    const k = await kit();
    await shield(k, alice, M);
    await shield(k, bob, M);
    const sealed = await seal(k, alice.account.address, M, 45_000n, true);
    await assert.rejects((await as("Afterdark", k.app, bob)).write.place(sealed));
  });

  void it("locks nothing when the owner has less than they asked for", async () => {
    const k = await kit();
    await shield(k, alice, M);
    const id = await place(k, alice, 5n * M, 48_000n, true);
    assert.equal((await run(k, id)).state, State.Waiting);
    assert.equal(await balance(k, k.cBTC, alice), M);
  });

  void it("keeps two owners' coins apart", async () => {
    const k = await kit();
    await shield(k, alice, 3n * M);
    await shield(k, bob, 5n * M);
    const a = await place(k, alice, 3n * M, 48_000n, true);
    const b = await place(k, bob, 5n * M, 40_000n, true);
    await run(k, a);
    await run(k, b);
    await (await as("Afterdark", k.app, bob)).write.close([b]);
    assert.equal(await balance(k, k.cUSD, alice), 3n * 47_000n * M);
    assert.equal(await balance(k, k.cUSD, bob), 0n);
    assert.equal(await balance(k, k.cBTC, bob), 5n * M);
    assert.equal(await balance(k, k.cBTC, carol), 0n);
    assert.deepEqual(await k.app.read.ordersOf([getAddress(bob.account.address)]), [b]);
  });

  for (const coinFirst of [true, false])
    void it(`test market: lines up the pool both ways and hands out shielded coins (coin ${coinFirst ? "first" : "second"})`, async () => {
      const k = await kit(1_500n);
      const pair = await viem.deployContract("MockPair", coinFirst ? [k.btc.address, k.usd.address] : [k.usd.address, k.btc.address]);
      const market = await viem.deployContract("TestMarket", [pair.address, k.cBTC.address, k.usd.address, k.feed.address]);
      await k.btc.write.mint([pair.address, 1000n * 10n ** 18n]);
      await pair.write.sync();
      const pool = async () => {
        const [a, b] = await pair.read.getReserves();
        const [c, u] = coinFirst ? [a, b] : [b, a];
        return Number(u) * 1e12 / Number(c);
      };
      for (const price of [1_500n, 1_712n, 1_290n]) {
        await setPrice(k, price);
        await market.write.align();
        assert.ok(Math.abs(await pool() - Number(price)) < 0.001);
      }
      await (await as("TestMarket", market, bob)).write.faucet([2n * 10n ** 18n]);
      assert.equal(await balance(k, k.cBTC, bob), 2n * M);
    });
});
