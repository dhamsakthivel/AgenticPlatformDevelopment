import assert from "node:assert/strict";
import { futuresSide, hourlyBars, markBestDays, monthStart, optionIdentifier, optionTrendReading, parabolicSar, startedTodayRows, yearRange } from "../../desk/generated/bot_lib_sar.mjs";

function climb() {
  const bars = [];
  for (let index = 0; index < 40; index += 1) {
    const close = 100 + index;
    bars.push({ high: close + 1, low: close - 1, close });
  }
  return bars;
}

const up = parabolicSar(climb());
assert.ok(up);
assert.equal(up.side, "up");
assert.ok(up.sar < 139);
assert.ok(up.barsInTrend > 5);

const reversed = climb();
reversed.push({ high: 120, low: 110, close: 112 });
const down = parabolicSar(reversed);
assert.ok(down);
assert.equal(down.side, "down");
assert.equal(down.barsInTrend, 1);
assert.ok(down.sar > 112);

assert.equal(parabolicSar(climb().slice(0, 3)), null);

assert.equal(optionIdentifier("INDHOTEL", "25-Jan-2027", "call", 920), "OPTSTKINDHOTEL25-01-2027CE920.00");
assert.equal(optionIdentifier("SWIGGY", "25-Jan-2027", "put", 185), "OPTSTKSWIGGY25-01-2027PE185.00");

const hourTicks = [];
for (let hour = 9; hour <= 15; hour += 1) {
  const price = 40 - hour;
  hourTicks.push({ time: Date.UTC(2027, 0, 1, hour, 20), price });
  hourTicks.push({ time: Date.UTC(2027, 0, 1, hour, 40), price: price - 0.5 });
}
const hours = hourlyBars(hourTicks);
assert.equal(hours.length, 7);
assert.equal(hours[0].high, 31);
assert.equal(hours[0].low, 30.5);
const hourDown = parabolicSar(hours);
assert.ok(hourDown);
assert.equal(hourDown.side, "down");

assert.equal(optionTrendReading("put", "up"), "Buy and hold the PE for target");
assert.equal(optionTrendReading("put", "down"), "Exit the PE");
assert.equal(optionTrendReading("call", "up"), "Buy and hold the CE for target");
assert.equal(optionTrendReading("call", "down"), "Exit the CE");

const started = startedTodayRows([
  { rank: 1, symbol: "AAA", sector: "Test", price: 100, sar: 90, gapPercent: 10, barsInTrend: 4, side: "up", strike: { side: "call", expiry: "25-Jan-2027", enterStrike: 100, enterPremium: 12, exitStrike: 90, exitPremium: 8, reason: "" }, strikeError: null, hour: { identifier: "x", side: "up", sar: 11, price: 14, bars: 7, barsInTrend: 3, downtrend: false, alert: true, startedToday: true, entryValue: 12.5, exitValue: 11, reading: "Buy and hold the CE for target", detail: "" } },
  { rank: 2, symbol: "BBB", sector: "Test", price: 80, sar: 90, gapPercent: -12, barsInTrend: 5, side: "down", strike: { side: "put", expiry: "25-Jan-2027", enterStrike: 80, enterPremium: 9, exitStrike: 90, exitPremium: 11, reason: "" }, strikeError: null, hour: { identifier: "y", side: "up", sar: 7, price: 9.5, bars: 7, barsInTrend: 2, downtrend: false, alert: true, startedToday: true, entryValue: 8.2, exitValue: 7, reading: "Buy and hold the PE for target", detail: "" } },
  { rank: 3, symbol: "CCC", sector: "Test", price: 70, sar: 80, gapPercent: -14, barsInTrend: 6, side: "down", strike: { side: "put", expiry: "25-Jan-2027", enterStrike: 70, enterPremium: 6, exitStrike: 80, exitPremium: 9, reason: "" }, strikeError: null, hour: { identifier: "z", side: "down", sar: 10, price: 8, bars: 7, barsInTrend: 7, downtrend: true, alert: false, startedToday: false, entryValue: null, exitValue: null, reading: "Exit the PE", detail: "" } },
]);
assert.equal(started.length, 2);
assert.equal(started[0].symbol, "AAA");
assert.equal(started[1].symbol, "BBB");
assert.equal(started[1].hour.price, 9.5);
assert.equal(started[1].hour.reading, "Buy and hold the PE for target");
assert.equal(started[0].hour.entryValue, 12.5);
assert.equal(started[0].hour.exitValue, 11);
assert.equal(monthStart("2027-01-01"), "2026-12-01");
const monthDays = [
  { session: "2026-12-10", downside: 80, downtrend: 40, picks: [], peFollowPercent: 4, best: false },
  { session: "2026-12-11", downside: 120, downtrend: 50, picks: [], peFollowPercent: 12, best: false },
  { session: "2026-12-12", downside: 90, downtrend: 44, picks: [], peFollowPercent: -3, best: false },
  { session: "2026-12-15", downside: 70, downtrend: 30, picks: [], peFollowPercent: 12, best: false },
];
assert.deepEqual(markBestDays(monthDays), ["2026-12-11", "2026-12-15"]);
assert.equal(monthDays[1].best, true);
assert.equal(monthDays[3].best, true);
assert.equal(monthDays[0].best, false);
const rangeBars = [];
for (let index = 0; index < 10; index += 1) rangeBars.push({ high: 100 + index, low: 90 - index, close: 95 });
assert.deepEqual(yearRange(rangeBars), { high: 109, low: 81 });
assert.equal(futuresSide(1.2), "Up");
assert.equal(futuresSide(-0.4), "Down");
assert.equal(futuresSide(0), "Flat");
console.log("sar ok");
