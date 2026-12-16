import assert from "node:assert/strict";
import type { ProfileRow } from "./profile.ts";
import { decideSignal } from "./signal.ts";

function row(patch: Partial<ProfileRow>): ProfileRow {
  return {
    symbol: "MAHABANK",
    name: "Bank of Maharashtra",
    sector: "PSU Banks",
    last: 94.8,
    open: 101.33,
    poc: 93.5,
    vah: 96,
    val: 92,
    priorPoc: 104,
    priorVah: 104.5,
    priorVal: 103.5,
    ibHigh: 102,
    ibLow: 98,
    location: "Balance",
    migration: "Lower",
    auction: "Accepted lower",
    extensionPercent: 10.1,
    ibBreak: false,
    singlePrints: false,
    sessionDate: "2026-12-16",
    check: "",
    ...patch,
  };
}

const sell = decideSignal({ row: row({}), oi: "New shorts", rsi: 42 });
assert.ok(sell);
assert.equal(sell.signal, "Sell");
assert.equal(sell.entry, 96);
assert.equal(sell.book, 92);
assert.equal(sell.week, 103.5);
assert.match(sell.check, /1–2 day/);

const tired = decideSignal({ row: row({}), oi: "New shorts", rsi: 24 });
assert.ok(tired);
assert.equal(tired.signal, "Watch");
assert.equal(tired.entry, 96);
assert.equal(tired.book, 92);
assert.match(tired.check, /washed out/);

const otherWay = decideSignal({ row: row({}), oi: "New shorts", rsi: 65 });
assert.ok(otherWay);
assert.equal(otherWay.signal, "Watch");
assert.equal(otherWay.entry, 96);
assert.equal(otherWay.book, 92);
assert.match(otherWay.check, /other way/);

const conflict = decideSignal({ row: row({}), oi: "New longs", rsi: 42 });
assert.ok(conflict);
assert.equal(conflict.signal, "Watch");
assert.match(conflict.check, /disagree/);

const buy = decideSignal({
  row: row({
    symbol: "GLENMARK",
    last: 3126,
    poc: 3120,
    val: 3105,
    vah: 3130,
    priorVal: 2950,
    priorVah: 3050,
    location: "Balance",
    migration: "Higher",
    auction: "Accepted higher",
  }),
  oi: "New longs",
  rsi: 58,
});
assert.ok(buy);
assert.equal(buy.signal, "Buy");
assert.equal(buy.entry, 3105);
assert.equal(buy.book, 3130);
assert.equal(buy.week, 3050);

const above = decideSignal({
  row: row({
    symbol: "SWIGGY",
    last: 106,
    poc: 102,
    val: 100,
    vah: 104,
    priorVal: 90,
    priorVah: 98,
    location: "Above value",
    migration: "Higher",
    auction: "Accepted higher",
  }),
  oi: "New longs",
  rsi: 60,
});
assert.ok(above);
assert.equal(above.signal, "Buy");
assert.equal(above.entry, 104);
assert.equal(above.book, 108);
assert.equal(above.week, 98);

const unfinished = decideSignal({
  row: row({
    symbol: "ONGC",
    last: 214.6,
    poc: 218,
    val: 217,
    vah: 218,
    priorVal: 218,
    priorVah: 219,
    location: "Below value",
    migration: "Overlap",
    auction: "Inside prior value",
  }),
  oi: "New shorts",
  rsi: 40,
});
assert.ok(unfinished);
assert.equal(unfinished.signal, "Sell");
assert.equal(unfinished.entry, 217);
assert.ok(unfinished.book < 214.6);

console.log("signal tests passed");
