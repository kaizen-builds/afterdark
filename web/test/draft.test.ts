import assert from "node:assert/strict";
import { test } from "node:test";
import { readDraft, saveDraft } from "../src/lib/draft.ts";

test("an order being written survives a reload, and broken storage is ignored", () => {
  const box = new Map<string, string>();
  (globalThis as { sessionStorage?: unknown }).sessionStorage = { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => box.set(k, v) };
  assert.equal(readDraft(), null);
  const d = { sym: "ETH" as const, at: { ETH: { size: "0.33", low: "1,450", highBy: 4 }, BTC: { low: "" } } };
  saveDraft(d);
  assert.deepEqual(readDraft(), d);
  assert.deepEqual(readDraft(), d, "reading it does not use it up");
  for (const bad of ["{", "7", '{"sym":"DOGE","at":{}}', '{"sym":"BTC","at":{"BTC":{"low":"<b>"}}}', '{"sym":"BTC","at":{"BTC":{"lowBy":"x"}}}', '{"sym":"BTC"}']) { box.set("afterdark-draft", bad); assert.equal(readDraft(), null, bad); }
});
