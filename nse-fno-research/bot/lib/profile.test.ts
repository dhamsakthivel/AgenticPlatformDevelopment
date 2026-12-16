import assert from "node:assert/strict";
import { matchProfile, type ProfileBar } from "./profile.ts";

function day(date: string, spans: Array<[number, number, number, number]>): ProfileBar[] {
  return spans.map(([open, high, low, close], index) => ({
    date,
    minutes: 9 * 60 + 15 + index * 30,
    open,
    high,
    low,
    close,
    volume: 1000,
  }));
}

const prior = day("2026-12-15", Array.from({ length: 13 }, () => [104, 106, 102, 104] as [number, number, number, number]));

const accepted = day("2026-12-16", [
  ...Array.from({ length: 9 }, () => [99, 101, 98, 99] as [number, number, number, number]),
  [95, 96, 94, 94.5],
  [94, 95, 93, 93.2],
  [93, 94, 92, 92.1],
  [92, 93, 91, 91.2],
]);

const lower = matchProfile({
  symbol: "MAHABANK",
  name: "Bank of Maharashtra",
  sector: "Financial Svc",
  bars: [...prior, ...accepted],
});
assert.ok(lower);
assert.equal(lower.location, "Below value");
assert.equal(lower.auction, "Accepted lower");
assert.ok(lower.close < lower.val || lower.last < lower.val);
assert.ok(lower.val >= 98);
assert.ok(lower.poc >= 98 && lower.poc <= 101);
assert.equal(lower.singlePrints, true);
assert.equal(lower.ibBreak, true);
assert.match(lower.check, /Initiative down/);

const migratedDay = day("2026-12-16", Array.from({ length: 13 }, () => [96, 98, 94, 95] as [number, number, number, number]));
const migrated = matchProfile({
  symbol: "MAHABANK",
  name: "Bank of Maharashtra",
  sector: "Financial Svc",
  bars: [...prior, ...migratedDay],
});
assert.ok(migrated);
assert.equal(migrated.location, "Balance");
assert.equal(migrated.migration, "Lower");
assert.equal(migrated.auction, "Accepted lower");
assert.match(migrated.check, /Value moved lower/);

const balance = matchProfile({
  symbol: "RELIANCE",
  name: "Reliance",
  sector: "Oil & Gas",
  bars: prior,
});
assert.equal(balance, null);

const failedSpans = day("2026-12-16", [
  ...Array.from({ length: 9 }, () => [99, 100, 96, 97] as [number, number, number, number]),
  [104, 105, 103, 104.5],
  [104, 105, 103, 104.2],
  [104, 105, 103, 104.1],
  [104, 105, 103, 104],
]);
const failed = matchProfile({
  symbol: "SBIN",
  name: "State Bank",
  sector: "Financial Svc",
  bars: [...prior, ...failedSpans],
});
assert.ok(failed);
assert.equal(failed.auction, "Failed lower");
assert.match(failed.check, /rejected/);

console.log("profile tests passed");
