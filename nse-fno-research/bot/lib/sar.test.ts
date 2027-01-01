import assert from "node:assert/strict";
import { hourlyBars, optionIdentifier, parabolicSar } from "../../desk/generated/bot_lib_sar.mjs";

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
console.log("sar ok");
