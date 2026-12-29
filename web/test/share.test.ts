import assert from "node:assert/strict";
import { test } from "node:test";
import { parseViewer, sharedFrom, sharedLink } from "../src/lib/share.ts";

const ME = "0x19775E9C6BBA6C1CdE7f7E3A9F0c1e2D3b4a94eE".toLowerCase(), V = "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045";
test("a shared link opens the same owner and coin, and anything else opens nothing", () => {
  const link = sharedLink("https://x.test/app/", { owner: V, coin: "BTC" });
  assert.deepEqual(sharedFrom(new URL(link).hash), { owner: V, coin: "BTC" });
  for (const h of ["", "#/shared", `#/shared/${V}`, `#/shared/${V}/DOGE`, "#/shared/0x12/BTC", `#/shared/${V}/BTC/x`]) assert.equal(sharedFrom(h), null, h);
});
test("a viewer has to be a real address, and not yourself", () => {
  assert.deepEqual(parseViewer(` ${V} `, ME), { ok: true, address: V });
  assert.equal(parseViewer(V.toLowerCase(), ME).ok, true);
  for (const t of ["", "0x123", "vitalik.eth", ME, V.replace("d8dA", "d8da")]) assert.equal(parseViewer(t, ME).ok, false, t);
});
