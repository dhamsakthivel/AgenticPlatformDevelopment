import assert from "node:assert/strict";
import { premarketThin } from "./preopen.ts";

assert.equal(premarketThin({ ready: true, buys: [], sells: [] }), true);
assert.equal(premarketThin({ ready: true, buys: [{ symbol: "INFY" }], sells: [] }), false);
assert.equal(premarketThin({ ready: true, buys: [], sells: [{ symbol: "CUB" }] }), false);
assert.equal(premarketThin({ ready: false, buys: [], sells: [] }), false);
assert.equal(premarketThin(null), false);

console.log("premarket thin tests passed");
