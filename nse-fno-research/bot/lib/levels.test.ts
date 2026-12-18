import assert from "node:assert/strict";
import { bookLevels } from "./levels.ts";
import type { BookStrike } from "./optionchain.ts";

function strike(partial: Partial<BookStrike> & Pick<BookStrike, "strike">): BookStrike {
  return {
    callOi: 0,
    callChange: 0,
    callLtp: null,
    putOi: 0,
    putChange: 0,
    putLtp: null,
    ...partial,
  };
}

const sensex = bookLevels({
  symbol: "SENSEX",
  spot: 83086.4,
  strikes: [
    strike({ strike: 82000, putOi: 100, callOi: 10 }),
    strike({ strike: 82500, putOi: 200, callOi: 40 }),
    strike({ strike: 83000, putOi: 900, putChange: 40, putLtp: 193.6, callOi: 400, callLtp: 210 }),
    strike({ strike: 83500, callOi: 500, callLtp: 120, putOi: 80 }),
    strike({ strike: 84000, callOi: 800, callChange: 15, callLtp: 40, putOi: 30 }),
  ],
});

assert.ok(sensex);
assert.equal(sensex.use, "Sell the put");
assert.equal(sensex.buy, 83000);
assert.equal(sensex.short, 84000);
assert.equal(sensex.buyBreakeven, 82806.4);
assert.ok(sensex.buyGap < sensex.shortGap);
assert.match(sensex.check, /82,806\.40/);

const tied = bookLevels({
  symbol: "VMM",
  spot: 83.3,
  strikes: [
    strike({ strike: 75, putOi: 256, putLtp: 0.29 }),
    strike({ strike: 80, putOi: 769, putChange: 217, putLtp: 1.18, callOi: 305 }),
    strike({ strike: 82, putOi: 342, putLtp: 2.05, callOi: 270 }),
    strike({ strike: 85, callOi: 862, callChange: -1075, callLtp: 1.45, putOi: 165 }),
    strike({ strike: 90, callOi: 862, callChange: -495, callLtp: 0.57, putOi: 347 }),
  ],
});

assert.ok(tied);
assert.equal(tied.buy, 80);
assert.equal(tied.short, 85);
assert.equal(tied.use, "Sell the call");
assert.equal(tied.shortBreakeven, 86.45);
assert.match(tied.check, /fell today/);

const between = bookLevels({
  symbol: "FAR",
  spot: 100,
  strikes: [
    strike({ strike: 90, putOi: 10, putLtp: 1 }),
    strike({ strike: 110, callOi: 10, callLtp: 1 }),
  ],
});

assert.ok(between);
assert.equal(between.use, "Between");
assert.equal(between.buy, 90);
assert.equal(between.short, 110);

const empty = bookLevels({ symbol: "NONE", spot: 100, strikes: [strike({ strike: 90, putOi: 5 })] });
assert.equal(empty, null);

const farPile = bookLevels({
  symbol: "VMM",
  spot: 83,
  strikes: [
    strike({ strike: 80, putOi: 788, putLtp: 1.18, callOi: 300 }),
    strike({ strike: 85, callOi: 797, callLtp: 1.53, putOi: 165 }),
    strike({ strike: 100, callOi: 1051, callLtp: 0.15, putOi: 276 }),
  ],
});
assert.ok(farPile);
assert.equal(farPile.short, 85);
assert.equal(farPile.buy, 80);
assert.equal(farPile.use, "Sell the call");

console.log("levels tests passed");
