import assert from "node:assert/strict";
import { planStops, runStopCycle, type OrderView, type PositionView, type StopBroker, type StopRule } from "./stoploss.ts";

const rule: StopRule = { mode: "trail", distance: 1, unit: "percent", step: 0.5, products: [] };

function position(patch: Partial<PositionView> = {}): PositionView {
  return {
    instrumentId: "22",
    tradingSymbol: "SAIL-EQ",
    exchange: "NSE",
    product: "INTRADAY",
    netQuantity: 150,
    netAveragePrice: 160,
    tickSize: 0.05,
    last: 154,
    ...patch,
  };
}

function order(patch: Partial<OrderView> = {}): OrderView {
  return {
    brokerOrderId: "1",
    instrumentId: "22",
    tradingSymbol: "SAIL-EQ",
    exchange: "NSE",
    product: "INTRADAY",
    transactionType: "SELL",
    quantity: 150,
    trigger: 150,
    orderTag: "desk-sl",
    orderType: "SLM",
    status: "OPEN",
    ...patch,
  };
}

const open = planStops([position()], [], rule);
assert.equal(open.actions.length, 1);
assert.equal(open.actions[0].kind, "place");
if (open.actions[0].kind === "place") {
  assert.equal(open.actions[0].transactionType, "SELL");
  assert.equal(open.actions[0].quantity, 150);
  assert.equal(open.actions[0].trigger, 152.45);
}

const tighten = planStops([position({ last: 158 })], [order({ trigger: 150 })], rule);
assert.equal(tighten.actions[0]?.kind, "modify");
if (tighten.actions[0]?.kind === "modify") assert.equal(tighten.actions[0].trigger, 156.4);

const loosen = planStops([position({ last: 152 })], [order({ trigger: 151 })], rule);
assert.equal(loosen.actions.length, 0);
assert.equal(loosen.rows[0].action, "hold");
assert.equal(loosen.rows[0].trigger, 151);

const short = planStops([position({ netQuantity: -150, last: 100, netAveragePrice: 110 })], [order({ transactionType: "BUY", trigger: 100.5, quantity: 150 })], rule);
assert.equal(short.actions.length, 0, "a short stop does not move up");
assert.equal(short.rows[0].trigger, 100.5);

const shortTrail = planStops(
  [position({ netQuantity: -150, last: 90, netAveragePrice: 110 })],
  [order({ transactionType: "BUY", trigger: 110, quantity: 150 })],
  rule,
);
assert.equal(shortTrail.actions[0]?.kind, "modify");
if (shortTrail.actions[0]?.kind === "modify") assert.ok(shortTrail.actions[0].trigger < 110);

const foreign = planStops([position()], [order({ orderTag: "manual", trigger: 149 })], rule);
assert.equal(foreign.actions.length, 0);
assert.match(foreign.rows[0].reason, /leaves orders it did not place/);

const leftover = planStops([], [order()], rule);
assert.equal(leftover.actions[0]?.kind, "cancel");

const extra = planStops([position({ last: 154 })], [order({ brokerOrderId: "a", trigger: 152 }), order({ brokerOrderId: "b", trigger: 140 })], { ...rule, step: 5 });
assert.equal(extra.actions.filter((action) => action.kind === "cancel").length, 1);
assert.equal(extra.actions.some((action) => action.kind === "modify"), false);

const fixed = planStops([position({ last: 170, netAveragePrice: 160 })], [], { mode: "fixed", distance: 5, unit: "points", step: 0.05, products: [] });
assert.equal(fixed.actions[0]?.kind, "place");
if (fixed.actions[0]?.kind === "place") assert.equal(fixed.actions[0].trigger, 155);

const calls: string[] = [];
const broker: StopBroker = {
  async positions() {
    return [{ instrumentId: "22", tradingSymbol: "SAIL-EQ", exchange: "NSE", product: "INTRADAY", netQuantity: 150, netAveragePrice: 160, ticksize: 0.05 }];
  },
  async orders() {
    return [];
  },
  async quotes() {
    return { "NSE|22": 154 };
  },
  async place() {
    calls.push("place");
    return "ord-1";
  },
  async modify() {
    calls.push("modify");
  },
  async cancel() {
    calls.push("cancel");
  },
};

const recent = new Map<string, number>();
const preview = await runStopCycle(broker, rule, false, recent, 1_000);
assert.equal(preview.results[0]?.sent, false);
assert.deepEqual(calls, []);
const sent = await runStopCycle(broker, rule, true, recent, 2_000);
assert.equal(sent.results[0]?.sent, true);
assert.deepEqual(calls, ["place"]);
const again = await runStopCycle(broker, rule, true, recent, 3_000);
assert.equal(again.results[0]?.action, "hold");
assert.deepEqual(calls, ["place"]);

console.log("stoploss tests passed");
