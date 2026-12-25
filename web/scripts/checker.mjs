// The automatic checker. One round by default. With CHECKER_MINUTES it keeps looking, a round
// every half minute, and then exits. What a round does is in round.mjs.
//   CHECKER_KEY=0x... node scripts/checker.mjs     (or CHECKER_KEY_FILE=/path/key)
import fs from "node:fs";
import { sleep, wallet } from "./lib.mjs";
import { checker, funds, RESERVE } from "./round.mjs";

const w = wallet(process.env.CHECKER_KEY_FILE, process.env.CHECKER_KEY);
const STATE_FILE = process.env.CHECKER_STATE; // prices already checked. Losing it only costs extra checks.
const UNTIL = Date.now() + Number(process.env.CHECKER_MINUTES ?? 0) * 60_000;
const EVERY = 30_000;
const t0 = Date.now();
const log = (...a) => console.log(`${((Date.now() - t0) / 1000).toFixed(1)}s`, ...a);
const loadState = () => {
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
  } catch {
    return {};
  }
};
const seen = loadState();
const c = checker(w, { seen, log });

const before = await funds(w);
log("checker", w.address, Number(before) / 1e18, "test BNB");
if (before < RESERVE) {
  console.error("The checker needs more test BNB.");
  process.exit(1);
}
let broken, rounds = 0, after;
for (;;) {
  const start = Date.now();
  broken = await c.round();
  if (STATE_FILE) fs.writeFileSync(STATE_FILE, JSON.stringify(seen));
  rounds++;
  after = await funds(w);
  if (after < RESERVE || start + EVERY >= UNTIL) break;
  await sleep(Math.max(0, start + EVERY - Date.now()));
}
log("done,", rounds, rounds === 1 ? "round, used" : "rounds, used", Number(before - after) / 1e18, "test BNB,", c.skipped(), "skipped");
process.exit(broken ? 1 : 0); // a coin that could not be read at all shows up as a failed run
