import assert from "node:assert/strict";
import { pickResearchSymbol, researchNote } from "../../desk/generated/bot_lib_note.mjs";

assert.equal(pickResearchSymbol("", "Write a research note for SWIGGY."), "SWIGGY");
assert.equal(pickResearchSymbol("", "Write a research note for swiggy."), "SWIGGY");
assert.equal(pickResearchSymbol("reliance", "ignored"), "RELIANCE");
assert.equal(pickResearchSymbol("", "Write an NSE F&O research note for the selected underlying."), "");
assert.equal(pickResearchSymbol("", "Cover published results, technical analysis, and the overall trend."), "");
assert.equal(pickResearchSymbol("the selected underlying", "Trend in BANKNIFTY?"), "BANKNIFTY");

const note = researchNote({
  market: {
    result: {
      ok: true,
      symbol: "SWIGGY",
      name: "SWIGGY LIMITED",
      currency: "INR",
      asOf: "2027-01-01 15:39 IST",
      price: 188.13,
      dayChangePercent: -6.87,
      dayHigh: 202.95,
      dayLow: 185.2,
      fiftyTwoWeekHigh: 540,
      fiftyTwoWeekLow: 185.2,
      sma20: 210.5,
      sma50: 230.1,
      rsi14: 32.4,
      return5d: -8.1,
      return21d: -12.2,
      return63d: -20.4,
      realizedVol20d: 41.2,
      range20: { high: 250, low: 185.2 },
      trend: "down",
      trendDetail: "down: close below SMA20 below SMA50, and the 21-session return is negative",
      dayLevels: {
        sessionDate: "31 Dec 2026",
        pivot: 200.13,
        support1: 195.37,
        resistance1: 206.77,
        nearestSupport: null,
        nearestResistance: { name: "Support 2", price: 188.73 },
      },
      coverage: { priceDelay: "Quotes can be delayed. They are not the NSE live feed." },
    },
  },
  results: {
    result: {
      ok: true,
      applicable: true,
      history: [{ quarter: "2026-03-31", epsActual: -3.34, epsEstimate: -3.45, surprisePercent: 3.12 }],
      nextEarnings: { date: null, isEstimate: false },
    },
  },
  brief: {
    ok: true,
    applicable: true,
    bulkWindow: "2026-12-29 to 2027-01-02 (Asia/Kolkata)",
    news: [{ date: "January 02, 2027", headline: "Swiggy shares tumble" }],
    bulkDeals: [],
    largeDeals: [{ time: "15:14", exchange: "NSE", quantity: 191140, price: 189.76, valueCrore: 3 }],
  },
  screen: {
    ok: true,
    applicable: true,
    verdict: "out",
    verdictDetail: "Out. One Stage 2 rule failed, so the stock is not a candidate.",
    template: { pass: false, rules: [{ label: "Price above the 150-day average", pass: false, detail: "Price 202.00 versus 150-day average 240.17." }] },
    fundamentals: { pass: false, rules: [] },
  },
  optionChain: {
    ok: true,
    applicable: true,
    bias: "sell",
    biasDetail: "Sell. Calls were added and puts were unwound.",
    expiry: "25-Jan-2027",
    asOf: "15:40 IST",
    callOi: 100,
    putOi: 80,
    pcr: 0.8,
    strikes: [{ strike: 185, atTheMoney: true, callOi: 10, putOi: 20 }],
    optionBuy: { side: "put", expiry: "25-Jan-2027", daysToExpiry: 23, strike: 185, premium: 9.09, delta: -0.414, theta: -0.215, vega: 0.185, gamma: 0.0143, reason: "Near the money." },
  },
}, "Write a research note for SWIGGY.");

assert.match(note, /SWIGGY LIMITED \(SWIGGY\)/);
assert.match(note, /Last: 188.13 INR/);
assert.match(note, /Bias: down: close below SMA20/);
assert.match(note, /EPS actual -3.34/);
assert.match(note, /Swiggy shares tumble/);
assert.match(note, /Price above the 150-day average/);
assert.match(note, /strike 185/);
assert.match(note, /This is research context, not investment advice or a trade recommendation\./);
assert.doesNotMatch(note, /invent/i);

const missing = researchNote({ market: { result: { ok: false, error: "Yahoo chart failed." } } });
assert.match(missing, /Yahoo chart failed/);
assert.doesNotMatch(missing, /Last: 188/);

console.log("note tests passed");
