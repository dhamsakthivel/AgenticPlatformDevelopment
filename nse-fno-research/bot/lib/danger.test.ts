import assert from "node:assert/strict";
import { CEILING_POSITION, barsFromChart, dangerRows, type CashBar } from "./danger.ts";

function bar(date: string, open: number, high: number, low: number, close: number): CashBar {
  return { date, open, high, low, close };
}

function quiet(date: string, close: number): CashBar {
  return bar(date, close, close + 1, close - 1, close);
}

const base = [
  quiet("2026-07-14", 407.5),
  bar("2026-07-15", 407.5, 408.8, 328.2, 347.9),
  quiet("2026-12-10", 394.5),
];

const atCeiling = dangerRows([{
  name: { symbol: "PATANJALI", name: "PATANJALI FOODS", sector: "FMCG" },
  bars: base,
}]);
assert.equal(atCeiling.length, 1);
assert.equal(atCeiling[0].state, "At the ceiling");
assert.equal(atCeiling[0].ceiling, 408.8);
assert.equal(atCeiling[0].floor, 328.2);
assert.equal(atCeiling[0].halfway, 368.5);
assert.equal(atCeiling[0].fallKey, "2026-07-15");
assert.ok(atCeiling[0].positionPercent >= CEILING_POSITION * 100);
assert.match(atCeiling[0].check, /408\.80/);
assert.match(atCeiling[0].check, /328\.20/);

const replayed = dangerRows([{
  name: { symbol: "PATANJALI", name: "PATANJALI FOODS", sector: "FMCG" },
  bars: [...base, bar("2026-12-11", 394.4, 397.4, 322.75, 333.5)],
}]);
assert.equal(replayed.length, 1);
assert.equal(replayed[0].state, "Replayed");
assert.equal(replayed[0].sessionLow, 322.75);
assert.match(replayed[0].check, /through the floor/);

const small = dangerRows([{
  name: { symbol: "SAIL", name: "SAIL", sector: "Metals" },
  bars: [quiet("2026-12-09", 160), bar("2026-12-10", 158, 159, 154, 155), quiet("2026-12-11", 156)],
}]);
assert.equal(small.length, 0);

const above = dangerRows([{
  name: { symbol: "PATANJALI", name: "PATANJALI FOODS", sector: "FMCG" },
  bars: [quiet("2026-07-14", 407.5), bar("2026-07-15", 407.5, 408.8, 328.2, 347.9), quiet("2026-12-10", 430)],
}]);
assert.equal(above.length, 0);

const lowerHalf = dangerRows([{
  name: { symbol: "PATANJALI", name: "PATANJALI FOODS", sector: "FMCG" },
  bars: [quiet("2026-07-14", 407.5), bar("2026-07-15", 407.5, 408.8, 328.2, 347.9), quiet("2026-12-10", 350)],
}]);
assert.equal(lowerHalf.length, 0);

const market = [];
for (let index = 0; index < 12; index += 1) {
  market.push({
    name: { symbol: `N${index}`, name: `Name ${index}`, sector: "Banking" },
    bars: [quiet("2024-06-03", 100), bar("2024-06-04", 100, 101, 80, 84), quiet("2026-12-10", 98)],
  });
}
const shared = dangerRows(market);
assert.equal(shared.length, 12);
assert.equal(shared.every((row) => row.marketWide), true);

const alone = dangerRows(market.slice(0, 3));
assert.equal(alone.every((row) => row.marketWide), false);

const parsed = barsFromChart({
  chart: {
    result: [{
      timestamp: [1796874300, 1796960700],
      meta: { regularMarketPrice: 333.5 },
      indicators: {
        quote: [{
          open: [399.45, 394.4],
          high: [400.25, 397.4],
          low: [393.55, 322.75],
          close: [394.55, null],
        }],
      },
    }],
  },
});
assert.ok(parsed);
assert.equal(parsed.length, 2);
assert.equal(parsed[1].date, "2026-12-11");
assert.equal(parsed[1].close, 333.5);
assert.equal(parsed[1].low, 322.75);

console.log("danger tests passed");
