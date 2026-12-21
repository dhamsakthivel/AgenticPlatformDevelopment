import assert from "node:assert/strict";
import { profileBreak, volumeShelf, type ProfileBar } from "./profilesignal.ts";

function shelfBars(): ProfileBar[] {
  const bars: ProfileBar[] = [];
  for (let index = 0; index < 24; index += 1) {
    bars.push({
      time: 1_766_200_000 + index * 300,
      high: 58450,
      low: 58250,
      close: 58350,
      volume: 1000,
    });
  }
  bars.push({ time: 1_766_200_000 + 24 * 300, high: 59000, low: 58400, close: 58600, volume: 200 });
  bars.push({ time: 1_766_200_000 + 25 * 300, high: 58200, low: 57600, close: 57800, volume: 200 });
  return bars;
}

const shelf = volumeShelf(shelfBars());
assert.ok(shelf);
assert.ok(shelf.val >= 58200 && shelf.val <= 58350);
assert.ok(shelf.vah >= shelf.poc && shelf.poc >= shelf.val);

const sell = profileBreak(shelfBars(), [
  { time: 1_766_300_000, high: 58400, low: 58000, close: 58100, volume: 800 },
  { time: 1_766_300_300, high: 57950, low: 57400, close: 57500, volume: 900 },
  { time: 1_766_300_600, high: 57550, low: 57000, close: 57100, volume: 900 },
  { time: 1_766_300_900, high: 57150, low: 56600, close: 56700, volume: 1200 },
]);
assert.ok(sell);
assert.equal(sell.signal, "Sell");
assert.equal(sell.entry, sell.val);
assert.ok(sell.book < sell.entry);
assert.ok(sell.last < sell.val);

const gap = profileBreak(shelfBars(), [
  { time: 1_766_300_000, high: 57600, low: 57200, close: 57300, volume: 800 },
  { time: 1_766_300_300, high: 57400, low: 57000, close: 57100, volume: 800 },
  { time: 1_766_300_600, high: 57200, low: 56800, close: 56900, volume: 800 },
  { time: 1_766_300_900, high: 57000, low: 56600, close: 56700, volume: 800 },
]);
assert.equal(gap, null);

const inside = profileBreak(shelfBars(), [
  { time: 1_766_300_000, high: 58400, low: 58280, close: 58320, volume: 400 },
  { time: 1_766_300_300, high: 58420, low: 58290, close: 58340, volume: 400 },
  { time: 1_766_300_600, high: 58410, low: 58300, close: 58310, volume: 400 },
  { time: 1_766_300_900, high: 58400, low: 58270, close: 58300, volume: 400 },
]);
assert.equal(inside, null);

const buy = profileBreak(shelfBars(), [
  { time: 1_766_300_000, high: 58500, low: 58300, close: 58450, volume: 500 },
  { time: 1_766_300_300, high: 59300, low: 58400, close: 59200, volume: 500 },
  { time: 1_766_300_600, high: 59500, low: 59150, close: 59400, volume: 500 },
  { time: 1_766_300_900, high: 59700, low: 59350, close: 59600, volume: 500 },
]);
assert.ok(buy);
assert.equal(buy.signal, "Buy");
assert.equal(buy.entry, buy.vah);
assert.ok(buy.book > buy.entry);

console.log("profile signal tests passed");
