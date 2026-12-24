// One small scale for every screen. A value that is not on it is a one-off, and this names it.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const SPACE = [0, 1, 4, 8, 16, 24, 32, 48, 64, 96], TEXT = [12, 14, 16, 20, 24, 32];
const files = ["base.css", "app/app.css", "site/site.css"].map((f) => [f, readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "")] as const);
const flag = (prop: RegExp, allowed: number[]) => files.flatMap(([f, css]) => [...css.matchAll(/([a-z-]+)\s*:\s*([^;{}]+)/g)]
  .filter(([, p, v]) => prop.test(p!) && !(p!.startsWith("font") && v!.includes("clamp(")))
  .flatMap(([, p, v]) => [...v!.matchAll(/-?(\d*\.?\d+)px/g)].filter((m) => !allowed.includes(Number(m[1]))).map((m) => `${f}: ${p}: ${v!.trim()} (${m[0]})`)));

test("spacing stays on the scale", () => assert.deepEqual(flag(/^(padding|margin|gap|row-gap|column-gap)/, SPACE), []));
test("text sizes stay on the scale", () => assert.deepEqual(flag(/^font(-size)?$/, TEXT), []));
test("corners are all the same", () => assert.deepEqual(flag(/^border-radius$/, [4]), []));
test("no thick coloured left borders", () => assert.deepEqual(files.filter(([, css]) => /border-left(-width)?\s*:\s*([2-9]|\d\d)/.test(css)).map(([f]) => f), []));
