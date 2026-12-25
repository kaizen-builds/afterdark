// What api/check.mjs does, apart from Vercel itself, so it can be tested.
import { createHash, timingSafeEqual } from "node:crypto";

const hash = (t) => createHash("sha256").update(t).digest();
const reply = (status, body) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
export const BUSY = 125_000; // Vercel stops a round at 120 seconds, so an older one is over
const KEEP = 7 * 24 * 3600;

/**
 * A timer calls this address. It answers at once and does one round after that.
 * The reply also says how the round before it went.
 * @param {{ env: Record<string, string | undefined>, cache: { get(k: string): Promise<any>, set(k: string, v: any, o?: any): Promise<void> },
 *   later: (p: Promise<unknown>) => void, run: (key: string, seen: any, log: (...a: unknown[]) => void) => Promise<object>, now?: () => number }} o
 */
export const endpoint = ({ env, cache, later, run, now = Date.now }) => async (request) => {
  const token = env.CHECK_TOKEN ?? "", key = env.CHECKER_KEY ?? "";
  if (token.length < 24 || !key) return reply(503, { error: "The checker is not set up here." });
  const given = request.headers.get("authorization") ?? "";
  if (!timingSafeEqual(hash(given), hash(`Bearer ${token}`))) return reply(401, { error: "Wrong or missing password." });
  if (request.method !== "GET" && request.method !== "POST") return reply(405, { error: "Use GET or POST." });

  const [busy, last, seen] = await Promise.all(["busy", "last", "seen"].map((k) => cache.get(k)));
  if (busy && now() - busy < BUSY) return reply(200, { started: false, why: "The round before this one is still running.", last });
  await cache.set("busy", now(), { ttl: 300 });
  const lines = [], t0 = now(), memory = seen ?? {};
  const log = (...a) => { const line = `${((now() - t0) / 1000).toFixed(1)}s ${a.join(" ")}`; lines.push(line); console.log(line); };
  later((async () => {
    let result;
    try {
      result = await run(key, memory, log);
    } catch (e) {
      result = { error: String(e?.shortMessage ?? e?.message ?? e).split("\n")[0].replaceAll(key, "[key]").slice(0, 200) };
      console.error("round failed:", result.error);
    }
    await cache.set("seen", memory, { ttl: KEEP });
    await cache.set("last", { at: new Date(t0).toISOString(), seconds: Math.round((now() - t0) / 1000), ...result, lines: lines.slice(-20) }, { ttl: KEEP });
    await cache.set("busy", 0, { ttl: 300 });
  })());
  return reply(202, { started: true, last });
};
