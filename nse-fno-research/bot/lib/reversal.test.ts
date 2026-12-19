import assert from "node:assert/strict";
import { detectReversal, type ReversalBar } from "./reversal.ts";

function bar(time: number, open: number, high: number, low: number, close: number): ReversalBar {
  return { time, open, high, low, close };
}

const up = detectReversal([
  bar(1, 100, 100.2, 99.8, 100),
  bar(2, 100, 100, 99.4, 99.5),
  bar(3, 99.5, 99.6, 99.2, 99.3),
  bar(4, 99.3, 99.8, 99.3, 99.7),
]);
assert.equal(up.side, "up");

const down = detectReversal([
  bar(1, 100, 100.2, 99.9, 100.1),
  bar(2, 100.1, 100.6, 100.1, 100.5),
  bar(3, 100.5, 100.8, 100.4, 100.7),
  bar(4, 100.7, 100.7, 100.2, 100.3),
]);
assert.equal(down.side, "down");

const quiet = detectReversal([
  bar(1, 100, 100.1, 99.95, 100.05),
  bar(2, 100.05, 100.1, 99.98, 100.02),
  bar(3, 100.02, 100.08, 99.97, 100.04),
]);
assert.equal(quiet.side, "none");

console.log("reversal tests passed");
