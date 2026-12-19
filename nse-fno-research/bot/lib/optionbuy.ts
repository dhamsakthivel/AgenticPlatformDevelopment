// Option-buy strike read for one expiry.
// Greeks are estimated from the NSE implied volatility. They are not exchange prints.

export type BuyBias = "buy" | "sell" | "neutral";

export type BuyQuote = {
  strike: number;
  callIv: number | null;
  putIv: number | null;
  callLast: number | null;
  putLast: number | null;
  callBid: number | null;
  putBid: number | null;
  callAsk: number | null;
  putAsk: number | null;
  callOi: number | null;
  putOi: number | null;
};

export type GreekSet = {
  delta: number;
  gamma: number;
  theta: number;
  vega: number;
};

export type BuyStrike = {
  strike: number;
  premium: number;
  iv: number;
  openInterest: number;
  delta: number;
  gamma: number;
  theta: number;
  vega: number;
};

export type OptionBuyRead = {
  side: "call" | "put" | "none";
  expiry: string;
  daysToExpiry: number;
  switchedExpiry: boolean;
  strike: number | null;
  premium: number | null;
  delta: number | null;
  gamma: number | null;
  theta: number | null;
  vega: number | null;
  reason: string;
  principles: string[];
  nearby: BuyStrike[];
};

const RATE = 0.065;

function round(value: number, digits: number): number {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}

function normPdf(x: number): number {
  return Math.exp(-0.5 * x * x) / Math.sqrt(2 * Math.PI);
}

function normCdf(x: number): number {
  const sign = x < 0 ? -1 : 1;
  const z = Math.abs(x) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * z);
  const erf =
    1 -
    ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
      t *
      Math.exp(-z * z);
  return 0.5 * (1 + sign * erf);
}

export function expiryInstant(expiry: string): Date | null {
  const match = /^(\d{2})-([A-Za-z]{3})-(\d{4})$/.exec(expiry);
  if (!match) return null;
  const months: Record<string, number> = {
    Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5,
    Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11,
  };
  const month = months[match[2]];
  if (month === undefined) return null;
  return new Date(Date.UTC(Number(match[3]), month, Number(match[1]), 10, 0, 0));
}

export function daysToExpiry(expiry: string, now = new Date()): number | null {
  const instant = expiryInstant(expiry);
  if (!instant) return null;
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  const expiryDay = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(instant);
  const start = Date.parse(`${today}T00:00:00Z`);
  const end = Date.parse(`${expiryDay}T00:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  return Math.round((end - start) / 86_400_000);
}

function yearFraction(expiry: string, now: Date): number | null {
  const instant = expiryInstant(expiry);
  if (!instant) return null;
  const ms = instant.getTime() - now.getTime();
  return Math.max(ms, 30 * 60 * 1000) / (365 * 86_400_000);
}

export function estimateGreeks(
  spot: number,
  strike: number,
  ivPercent: number,
  expiry: string,
  side: "call" | "put",
  now = new Date(),
): GreekSet | null {
  const years = yearFraction(expiry, now);
  const vol = ivPercent / 100;
  if (years === null || !(spot > 0) || !(strike > 0) || !(vol > 0)) return null;
  const sqrtT = Math.sqrt(years);
  const d1 = (Math.log(spot / strike) + (RATE + (vol * vol) / 2) * years) / (vol * sqrtT);
  const d2 = d1 - vol * sqrtT;
  const delta = side === "call" ? normCdf(d1) : normCdf(d1) - 1;
  const gamma = normPdf(d1) / (spot * vol * sqrtT);
  const vega = (spot * normPdf(d1) * sqrtT) / 100;
  const thetaYear =
    side === "call"
      ? -(spot * normPdf(d1) * vol) / (2 * sqrtT) - RATE * strike * Math.exp(-RATE * years) * normCdf(d2)
      : -(spot * normPdf(d1) * vol) / (2 * sqrtT) + RATE * strike * Math.exp(-RATE * years) * normCdf(-d2);
  return {
    delta: round(delta, 3),
    gamma: round(gamma, 4),
    theta: round(thetaYear / 365, 3),
    vega: round(vega, 3),
  };
}

function band(days: number): { target: number; low: number; high: number; label: string } {
  if (days >= 21) {
    return { target: 0.45, low: 0.35, high: 0.55, label: "near the money, delta about 0.35 to 0.55" };
  }
  if (days >= 8) {
    return { target: 0.55, low: 0.48, high: 0.68, label: "at the money or one strike in the money, delta about 0.48 to 0.68" };
  }
  return { target: 0.65, low: 0.55, high: 0.8, label: "in the money, delta about 0.55 to 0.80" };
}

function mid(bid: number | null, ask: number | null, last: number | null): number | null {
  if (bid !== null && ask !== null && bid > 0 && ask >= bid) return (bid + ask) / 2;
  return last !== null && last > 0 ? last : null;
}

function spreadWide(bid: number | null, ask: number | null): boolean {
  if (bid === null || ask === null || bid <= 0 || ask < bid) return false;
  const middle = (bid + ask) / 2;
  return middle > 0 && (ask - bid) / middle > 0.15;
}

function sideQuote(row: BuyQuote, side: "call" | "put") {
  return side === "call"
    ? { iv: row.callIv, last: row.callLast, bid: row.callBid, ask: row.callAsk, oi: row.callOi }
    : { iv: row.putIv, last: row.putLast, bid: row.putBid, ask: row.putAsk, oi: row.putOi };
}

function priced(
  rows: BuyQuote[],
  side: "call" | "put",
  spot: number,
  expiry: string,
  now: Date,
): BuyStrike[] {
  const atm = rows.reduce((best, row) => (Math.abs(row.strike - spot) < Math.abs(best.strike - spot) ? row : best), rows[0]);
  const atmIv = atm ? sideQuote(atm, side).iv : null;
  const out: BuyStrike[] = [];
  for (const row of rows) {
    const quote = sideQuote(row, side);
    const premium = mid(quote.bid, quote.ask, quote.last);
    if (quote.iv === null || quote.iv <= 0 || premium === null || (quote.oi ?? 0) < 1) continue;
    if (atmIv !== null && atmIv > 0 && quote.iv > atmIv * 1.5) continue;
    if (spreadWide(quote.bid, quote.ask)) continue;
    const greeks = estimateGreeks(spot, row.strike, quote.iv, expiry, side, now);
    if (!greeks) continue;
    out.push({
      strike: row.strike,
      premium: round(premium, 2),
      iv: round(quote.iv, 2),
      openInterest: quote.oi ?? 0,
      ...greeks,
    });
  }
  return out;
}

function nearest(candidates: BuyStrike[], strike: number): BuyStrike[] {
  return [...candidates]
    .sort((left, right) => Math.abs(left.strike - strike) - Math.abs(right.strike - strike))
    .slice(0, 7)
    .sort((left, right) => left.strike - right.strike);
}

function pick(candidates: BuyStrike[], days: number): BuyStrike | null {
  const rule = band(days);
  const inside = candidates.filter((row) => {
    const delta = Math.abs(row.delta);
    return delta >= rule.low && delta <= rule.high;
  });
  const pool = inside.length > 0 ? inside : candidates;
  if (pool.length === 0) return null;
  return [...pool].sort((left, right) => {
    const gap = Math.abs(Math.abs(left.delta) - rule.target) - Math.abs(Math.abs(right.delta) - rule.target);
    if (gap !== 0) return gap;
    return right.openInterest - left.openInterest;
  })[0];
}

const PRINCIPLES = [
  "Buy a call only when the open-interest read is Buy, and buy a put only when that read is Sell.",
  "Delta is the option move for a 1-point move in the underlying. A bought option needs enough delta for a correct direction to pay.",
  "Theta is the premium lost in one day. Inside 7 days, a new buy uses the next expiry.",
  "Vega is the premium change for a 1-point change in implied volatility. A rich implied volatility can erase a correct direction.",
  "Gamma is how fast delta changes. It is largest near the money and near expiry.",
  "Use a strike with a price, an implied volatility, and open interest. Skip a wide bid and offer.",
];

export function suggestOptionBuy(input: {
  bias: BuyBias;
  spot: number | null;
  expiry: string;
  nextExpiry: string | null;
  rows: BuyQuote[];
  nextRows: BuyQuote[] | null;
  now?: Date;
}): OptionBuyRead {
  const now = input.now ?? new Date();
  const nearDays = daysToExpiry(input.expiry, now);
  const useNext = nearDays !== null && nearDays <= 7 && input.nextExpiry !== null && (input.nextRows?.length ?? 0) > 0;
  const expiry = useNext && input.nextExpiry ? input.nextExpiry : input.expiry;
  const rows = useNext && input.nextRows ? input.nextRows : input.rows;
  const days = daysToExpiry(expiry, now) ?? nearDays ?? 0;
  const empty = (reason: string): OptionBuyRead => ({
    side: "none",
    expiry,
    daysToExpiry: days,
    switchedExpiry: useNext,
    strike: null,
    premium: null,
    delta: null,
    gamma: null,
    theta: null,
    vega: null,
    reason,
    principles: PRINCIPLES,
    nearby: [],
  });
  if (input.spot === null || !(input.spot > 0) || rows.length === 0 || nearDays === null) {
    return empty("The option chain has no underlying price or expiry to size a strike.");
  }
  const spot = input.spot;
  const side = input.bias === "buy" ? "call" : input.bias === "sell" ? "put" : null;
  if (!side) {
    const calls = priced(rows, "call", spot, expiry, now);
    const call = pick(calls, days);
    const put = pick(priced(rows, "put", spot, expiry, now), days);
    const callText = call ? `${call.strike} call, delta ${call.delta}` : "no call strike";
    const putText = put ? `${put.strike} put, delta ${put.delta}` : "no put strike";
    const read = empty(
      `The open-interest read is Neutral, so no option buy is suggested. For expiry ${expiry}, ${days} days left, the same strike rule would use the ${callText} and the ${putText}. The table is the call side.`,
    );
    read.nearby = call ? nearest(calls, call.strike) : [];
    return read;
  }
  const candidates = priced(rows, side, spot, expiry, now);
  const chosen = pick(candidates, days);
  if (!chosen) {
    return empty(`No ${side} strike on expiry ${expiry} has a price, an implied volatility, and open interest.`);
  }
  const rule = band(days);
  const switchText = useNext
    ? `The nearest expiry has ${nearDays} days left, so this buy uses ${expiry}. `
    : `Expiry ${expiry} has ${days} days left. `;
  const nearby = nearest(candidates, chosen.strike);
  return {
    side,
    expiry,
    daysToExpiry: days,
    switchedExpiry: useNext,
    strike: chosen.strike,
    premium: chosen.premium,
    delta: chosen.delta,
    gamma: chosen.gamma,
    theta: chosen.theta,
    vega: chosen.vega,
    reason: `${switchText}The ${side} strike is ${chosen.strike}, ${rule.label}. Delta ${chosen.delta}, theta ${chosen.theta} a day, vega ${chosen.vega}, gamma ${chosen.gamma}. Premium ${chosen.premium}.`,
    principles: PRINCIPLES,
    nearby: nearby.length > 0 ? nearby : [chosen],
  };
}
