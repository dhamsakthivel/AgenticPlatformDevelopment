import assert from "node:assert/strict";
import { ORB_VOLUME, matchOpeningRange, type OrbBar } from "./orb.ts";

function bar(date: string, minutes: number, open: number, high: number, low: number, close: number, volume: number): OrbBar {
  return { date, minutes, open, high, low, close, volume };
}

function session(date: string, openHigh: number, openLow: number, breakClose: number, volume: number, dayHigh = openHigh + 5, dayLow = openLow - 5): OrbBar[] {
  return [
    bar(date, 9 * 60 + 15, openLow + 1, openHigh, openLow, openHigh - 1, 1000),
    bar(date, 9 * 60 + 20, openHigh, Math.max(openHigh, breakClose), Math.min(openLow, breakClose), breakClose, volume),
    bar(date, 10 * 60, dayHigh, dayHigh, dayLow, (dayHigh + dayLow) / 2, 500),
  ];
}

const prior = ["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11"];
const history = prior.flatMap((date) => session(date, 100, 98, 99, 1000, 104, 96));

const breakout = matchOpeningRange({
  symbol: "RELIANCE",
  name: "Reliance",
  sector: "Oil & Gas",
  bars: [...history, ...session("2026-12-14", 100, 98, 101.5, 2500, 102, 97)],
});
assert.ok(breakout);
assert.equal(breakout.side, "Breakout");
assert.equal(breakout.orbHigh, 100);
assert.equal(breakout.orbLow, 98);
assert.equal(breakout.volumeMultiple, 2.5);
assert.equal(breakout.priorBreak, false);
assert.ok(breakout.score < 80);

const throughHigh = matchOpeningRange({
  symbol: "RELIANCE",
  name: "Reliance",
  sector: "Oil & Gas",
  bars: [...history, ...session("2026-12-14", 100, 98, 106, 2500, 106, 97)],
});
assert.ok(throughHigh);
assert.equal(throughHigh.priorBreak, true);
assert.ok(throughHigh.score >= (breakout?.score ?? 0) + 30);

const thin = matchOpeningRange({
  symbol: "RELIANCE",
  name: "Reliance",
  sector: "Oil & Gas",
  bars: [...history, ...session("2026-12-14", 100, 98, 101.5, ORB_VOLUME * 1000 - 1, 102, 97)],
});
assert.equal(thin, null);

const inside = matchOpeningRange({
  symbol: "RELIANCE",
  name: "Reliance",
  sector: "Oil & Gas",
  bars: [...history, ...session("2026-12-14", 100, 98, 99, 4000, 102, 97)],
});
assert.equal(inside, null);

const breakdown = matchOpeningRange({
  symbol: "PIIND",
  name: "PI Industries",
  sector: "Chemicals",
  bars: [...history, ...session("2026-12-14", 100, 98, 94, 3000, 101, 94)],
});
assert.ok(breakdown);
assert.equal(breakdown.side, "Breakdown");
assert.equal(breakdown.priorBreak, true);
assert.match(breakdown.check, /yesterday's low/);

const shortHistory = matchOpeningRange({
  symbol: "SAIL",
  name: "SAIL",
  sector: "Metals",
  bars: [...prior.slice(0, 3).flatMap((date) => session(date, 100, 98, 99, 1000)), ...session("2026-12-14", 100, 98, 102, 4000)],
});
assert.equal(shortHistory, null);

console.log("orb tests passed");
