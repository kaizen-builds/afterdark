// The endpoint with Vercel's own parts: its small cache as memory, and work after the reply.
import { getCache, waitUntil } from "@vercel/functions";
import { endpoint } from "./endpoint.mjs";
import { wallet } from "./lib.mjs";
import { checker, funds, RESERVE } from "./round.mjs";

async function run(key, seen, log) {
  const w = wallet(undefined, key), before = await funds(w);
  if (before < RESERVE) return { error: "The checker needs more test BNB.", testBNB: Number(before) / 1e18 };
  const c = checker(w, { seen, log, patience: 75_000 }), broken = await c.round(), after = await funds(w);
  return { testBNB: Number(after) / 1e18, used: Number(before - after) / 1e18, skipped: c.skipped(), unreadable: broken };
}
export const check = (request) => endpoint({ env: process.env, cache: getCache({ namespace: "checker" }), later: waitUntil, run })(request);
