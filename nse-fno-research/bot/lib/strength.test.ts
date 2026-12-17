import assert from "node:assert/strict";
import { indexStrength } from "./strength.ts";

function bar(minutes: number, open: number, high: number, low: number, close: number) {
  return { date: "2026-12-17", minutes, open, high, low, close };
}

const nifty = indexStrength("NIFTY", "Nifty 50", 26000, [
  bar(9 * 60 + 15, 26000, 26000, 25810, 25840),
  bar(9 * 60 + 45, 25840, 25910, 25830, 25910),
]);
assert.ok(nifty);
assert.equal(nifty.down, 190);
assert.equal(nifty.regained, 100);
assert.equal(nifty.net, -90);
assert.equal(nifty.intervals.length, 2);
assert.equal(nifty.intervals[0].points, -160);
assert.equal(nifty.intervals[0].side, "Down");
assert.equal(nifty.intervals[1].points, 70);
assert.equal(nifty.intervals[1].side, "Up");
assert.equal(nifty.downPoints, 160);
assert.equal(nifty.upPoints, 70);
assert.match(nifty.check, /Fell 190 pts/);
assert.match(nifty.check, /taken back 100 pts/);

const repaired = indexStrength("BANKNIFTY", "Nifty Bank", 63000, [
  bar(9 * 60 + 15, 63000, 63020, 62600, 62700),
  bar(9 * 60 + 45, 62700, 63150, 62680, 63120),
]);
assert.ok(repaired);
assert.equal(repaired.down, 400);
assert.equal(repaired.regained, 520);
assert.equal(repaired.net, 120);
assert.match(repaired.check, /took it back/);

const held = indexStrength("NIFTY", "Nifty 50", 100, [
  bar(9 * 60 + 15, 110, 120, 108, 118),
]);
assert.ok(held);
assert.equal(held.down, 0);
assert.equal(held.regained, 10);
assert.equal(held.net, 18);
assert.match(held.check, /No trade under yesterday/);

console.log("strength tests passed");
