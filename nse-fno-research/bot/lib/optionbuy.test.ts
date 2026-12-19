import assert from "node:assert/strict";
import { daysToExpiry, estimateGreeks, suggestOptionBuy, type BuyQuote } from "./optionbuy.ts";

const now = new Date("2026-12-19T06:00:00Z");

assert.equal(daysToExpiry("29-Dec-2026", now), 10);
assert.equal(daysToExpiry("22-Dec-2026", now), 3);

const atm = estimateGreeks(100, 100, 20, "29-Dec-2026", "call", now);
assert.ok(atm);
assert.ok(atm.delta > 0.45 && atm.delta < 0.6);
assert.ok(atm.theta < 0);
assert.ok(atm.vega > 0);
assert.ok(atm.gamma > 0);

function row(strike: number, callDeltaHint: number): BuyQuote {
  return {
    strike,
    callIv: 20,
    putIv: 20,
    callLast: Math.max(1, 100 - strike + 4),
    putLast: Math.max(1, strike - 100 + 4),
    callBid: null,
    putBid: null,
    callAsk: null,
    putAsk: null,
    callOi: 500 + callDeltaHint,
    putOi: 400,
  };
}

const rows = [90, 95, 100, 105, 110].map((strike) => row(strike, strike));

const bought = suggestOptionBuy({
  bias: "buy",
  spot: 100,
  expiry: "29-Dec-2026",
  nextExpiry: "25-Jan-2027",
  rows,
  nextRows: null,
  now,
});
assert.equal(bought.side, "call");
assert.equal(bought.expiry, "29-Dec-2026");
assert.ok(bought.strike !== null && bought.strike <= 100);
assert.ok(bought.delta !== null && Math.abs(bought.delta) >= 0.48);

const sold = suggestOptionBuy({
  bias: "sell",
  spot: 100,
  expiry: "29-Dec-2026",
  nextExpiry: "25-Jan-2027",
  rows,
  nextRows: null,
  now,
});
assert.equal(sold.side, "put");
assert.ok(sold.strike !== null && sold.strike >= 100);

const neutral = suggestOptionBuy({
  bias: "neutral",
  spot: 100,
  expiry: "29-Dec-2026",
  nextExpiry: "25-Jan-2027",
  rows,
  nextRows: null,
  now,
});
assert.equal(neutral.side, "none");
assert.equal(neutral.strike, null);

const rolled = suggestOptionBuy({
  bias: "buy",
  spot: 100,
  expiry: "22-Dec-2026",
  nextExpiry: "29-Dec-2026",
  rows,
  nextRows: rows,
  now,
});
assert.equal(rolled.switchedExpiry, true);
assert.equal(rolled.expiry, "29-Dec-2026");
assert.equal(rolled.side, "call");

console.log("option buy tests passed");
