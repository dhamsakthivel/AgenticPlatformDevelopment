import assert from "node:assert/strict";
import { candleEntry, type FiveBar } from "./candleentry.ts";

const open = Date.UTC(2026, 11, 21, 3, 45, 0) / 1000;

function bar(offsetMin: number, openPrice: number, closePrice: number): FiveBar {
  return {
    time: open + offsetMin * 60,
    open: openPrice,
    high: Math.max(openPrice, closePrice) + 1,
    low: Math.min(openPrice, closePrice) - 1,
    close: closePrice,
  };
}

function quarter(start: number, openPrice: number, closePrice: number): FiveBar[] {
  const step = (closePrice - openPrice) / 3;
  return [0, 5, 10].map((minute, index) => bar(start + minute, openPrice + step * index, openPrice + step * (index + 1)));
}

const adani = [
  ...quarter(0, 2290, 2272.6),
  ...quarter(15, 2274, 2283.7),
  ...quarter(30, 2282.3, 2279.5),
  bar(45, 2278.3, 2275),
];

const sell = candleEntry(adani, "Sell");
assert.equal(sell.entryState, "ready");
assert.equal(sell.entry, 2279.5);
assert.equal(sell.entryCandle, "09:45 IST");

const firstOnly = candleEntry(quarter(0, 2290, 2255), "Sell");
assert.equal(firstOnly.entryState, "opening");
assert.equal(firstOnly.entry, null);

const earlyRed = [
  ...quarter(0, 2290, 2250),
  ...quarter(15, 2250, 2230),
  bar(30, 2230, 2220),
];
const skippedOpen = candleEntry(earlyRed, "Sell");
assert.equal(skippedOpen.entryCandle, "09:30 IST");
assert.equal(skippedOpen.entry, 2230);

const waiting = candleEntry([
  ...quarter(0, 2290, 2272),
  ...quarter(15, 2274, 2284),
  bar(30, 2282, 2280),
], "Sell");
assert.equal(waiting.entryState, "waiting");
assert.equal(waiting.entry, null);

const buy = candleEntry([
  ...quarter(0, 220, 216),
  ...quarter(15, 216.7, 216.83),
  bar(30, 216.6, 219),
], "Buy");
assert.equal(buy.entryState, "ready");
assert.equal(buy.entry, 216.83);
assert.equal(buy.entryCandle, "09:30 IST");

console.log("candle entry tests passed");
