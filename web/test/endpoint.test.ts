import assert from "node:assert/strict";
import { test } from "node:test";
// @ts-ignore plain JavaScript
import { BUSY, endpoint } from "../scripts/endpoint.mjs";

const TOKEN = "a-long-enough-password-for-tests", KEY = "0xnot-a-real-key";
const ask = (auth?: string, method = "GET") => new Request("https://x.test/api/check", { method, headers: auth ? { authorization: auth } : {} });
function setup(env: Record<string, string> = { CHECK_TOKEN: TOKEN, CHECKER_KEY: KEY }, run: any = async (_: string, seen: any) => { seen.n = (seen.n ?? 0) + 1; return { used: 0 }; }) {
  const box = new Map<string, any>(), jobs: Promise<unknown>[] = [], clock = { t: 1_000_000 }; let runs = 0;
  const go = endpoint({
    env, cache: { get: async (k: string) => box.get(k) ?? null, set: async (k: string, v: any) => void box.set(k, structuredClone(v)) },
    later: (p: Promise<unknown>) => void jobs.push(p), run: (...a: any[]) => { runs++; return run(...a); }, now: () => clock.t,
  });
  return { go, box, jobs, clock, runs: () => runs };
}

test("the endpoint does nothing until both settings are there, and the password is long", async () => {
  for (const env of [{}, { CHECK_TOKEN: TOKEN }, { CHECKER_KEY: KEY }, { CHECK_TOKEN: "short", CHECKER_KEY: KEY }] as Record<string, string>[]) {
    const s = setup(env);
    assert.equal((await s.go(ask(`Bearer ${env.CHECK_TOKEN ?? ""}`))).status, 503);
    assert.equal(s.runs(), 0);
  }
});

test("a wrong or missing password starts nothing", async () => {
  const s = setup();
  for (const a of [undefined, "Bearer ", TOKEN, `Bearer ${TOKEN}x`]) assert.equal((await s.go(ask(a))).status, 401);
  assert.equal(s.runs(), 0);
  assert.equal((await s.go(ask(`Bearer ${TOKEN}`, "DELETE"))).status, 405);
});

test("one round per call, and what was checked is remembered", async () => {
  const s = setup();
  assert.equal((await s.go(ask(`Bearer ${TOKEN}`))).status, 202);
  await Promise.all(s.jobs);
  const r = await s.go(ask(`Bearer ${TOKEN}`, "POST"));
  assert.equal((await r.json()).last.used, 0);
  await Promise.all(s.jobs);
  assert.deepEqual([s.runs(), s.box.get("seen")], [2, { n: 2 }]);
});

test("a second call does not start a round while one is running, unless that one is long over", async () => {
  const s = setup(undefined, () => new Promise(() => {}));
  await s.go(ask(`Bearer ${TOKEN}`));
  assert.equal((await (await s.go(ask(`Bearer ${TOKEN}`))).json()).started, false);
  assert.equal(s.runs(), 1);
  s.clock.t += BUSY + 1;
  assert.equal((await s.go(ask(`Bearer ${TOKEN}`))).status, 202);
});

test("a failed round is reported without the key, and the next one can start", async () => {
  const s = setup(undefined, async (key: string) => { throw new Error(`bad key ${key}`); });
  await s.go(ask(`Bearer ${TOKEN}`)); await Promise.all(s.jobs);
  const r = await s.go(ask(`Bearer ${TOKEN}`));
  assert.equal(r.status, 202);
  const said = JSON.stringify(await r.json());
  assert.ok(said.includes("bad key [key]") && !said.includes(KEY));
});
