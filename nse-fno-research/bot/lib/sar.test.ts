import assert from "node:assert/strict";
import { parabolicSar } from "../../desk/generated/bot_lib_sar.mjs";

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
assert.ok(down.sar > 112);

assert.equal(parabolicSar(climb().slice(0, 3)), null);
console.log("sar ok");
