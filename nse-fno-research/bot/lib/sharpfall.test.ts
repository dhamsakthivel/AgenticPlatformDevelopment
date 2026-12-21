import assert from "node:assert/strict";
import { findSharpFall, type SharpBar } from "./sharpfall.ts";

function bars(closes: number[], start = 1_766_300_000): SharpBar[] {
  return closes.map((close, index) => ({
    time: start + index * 300,
    high: close + 20,
    low: close - 20,
    close,
  }));
}

const waterfall = findSharpFall([
  ...bars([10000, 10040, 10080, 10100, 10090, 10070, 10040]),
  { time: 1_766_300_000 + 7 * 300, high: 10020, low: 9900, close: 9920 },
  { time: 1_766_300_000 + 8 * 300, high: 9930, low: 9720, close: 9740 },
  { time: 1_766_300_000 + 9 * 300, high: 9750, low: 9680, close: 9690 },
]);
assert.ok(waterfall);
assert.ok(waterfall.dropPercent <= -2.5);
assert.ok(waterfall.bouncePercent <= 0.8);
assert.ok(waterfall.location <= 0.25);

const grind = findSharpFall(bars([10000, 9990, 9980, 9970, 9960, 9950, 9940, 9930, 9920]));
assert.equal(grind, null);

const recovered = findSharpFall([
  ...bars([10000, 10020, 10010, 9990, 9980, 9970]),
  { time: 1_766_300_000 + 6 * 300, high: 9960, low: 9600, close: 9620 },
  { time: 1_766_300_000 + 7 * 300, high: 9800, low: 9700, close: 9780 },
  { time: 1_766_300_000 + 8 * 300, high: 9900, low: 9760, close: 9880 },
]);
assert.equal(recovered, null);

const oneCandle = findSharpFall([
  ...bars([9900, 9910, 9920, 9900, 9890, 9880, 9870]),
  { time: 1_766_300_000 + 7 * 300, high: 9980, low: 9600, close: 9610 },
]);
assert.ok(oneCandle);
assert.equal(oneCandle.minutes, 5);

assert.equal(findSharpFall(bars([10000, 9900, 9800])), null);

console.log("sharp fall tests passed");
