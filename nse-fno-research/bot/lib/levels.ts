// Buy and short levels from the nearest option chain.
// The buy level is the heaviest put open interest at or below the price.
// The short level is the heaviest call open interest at or above the price.
// When the price is sitting on the buy level, the trade is to sell that put.
// When it is sitting on the short level, the trade is to sell that call.
// These labels are a research brief, not an order.

import { loadFnoBooks, type BookStrike, type FnoBooks } from "./optionchain.ts";

export const LEVELS_RULE = 1;
export const NEAR_BAND = 2.5;
const WALL_WINDOW = 0.05;

export type LevelUse = "Sell the put" | "Sell the call" | "Between";

export type LevelRow = {
  symbol: string;
  spot: number;
  buy: number;
  buyOi: number;
  buyChange: number;
  buyPremium: number | null;
  buyBreakeven: number | null;
  buyGap: number;
  short: number;
  shortOi: number;
  shortChange: number;
  shortPremium: number | null;
  shortBreakeven: number | null;
  shortGap: number;
  use: LevelUse;
  check: string;
};

export type LevelsReport = {
  ok: true;
  ready: true;
  ruleVersion: number;
  expiry: string;
  asOf: string | null;
  builtAt: string;
  scanned: number;
  missed: number;
  sellPuts: LevelRow[];
  sellCalls: LevelRow[];
  between: LevelRow[];
  note: string;
};

export type LevelsFailure = { ok: false; error: string };

export type LevelSource = {
  symbol: string;
  spot: number;
  strikes: BookStrike[];
};

function round(value: number, digits = 2): number {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}

function rupee(value: number): string {
  return `₹${value.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function heaviest(rows: BookStrike[], oi: "putOi" | "callOi", spot: number): BookStrike {
  return rows.reduce((best, row) => {
    if (row[oi] > best[oi]) return row;
    if (row[oi] === best[oi] && Math.abs(row.strike - spot) < Math.abs(best.strike - spot)) return row;
    return best;
  });
}

function wall(rows: BookStrike[], oi: "putOi" | "callOi", spot: number): BookStrike {
  const near = rows.filter((row) => Math.abs(row.strike - spot) / spot <= WALL_WINDOW);
  if (near.length > 0) return heaviest(near, oi, spot);
  return rows.reduce((best, row) => (Math.abs(row.strike - spot) < Math.abs(best.strike - spot) ? row : best));
}

export function bookLevels(source: LevelSource): LevelRow | null {
  const spot = source.spot;
  if (!(spot > 0) || source.strikes.length === 0) return null;
  const puts = source.strikes.filter((row) => row.strike <= spot && row.putOi > 0);
  const calls = source.strikes.filter((row) => row.strike >= spot && row.callOi > 0);
  if (puts.length === 0 || calls.length === 0) return null;
  const buy = wall(puts, "putOi", spot);
  const short = wall(calls, "callOi", spot);
  const buyGap = round(((spot - buy.strike) / spot) * 100);
  const shortGap = round(((short.strike - spot) / spot) * 100);
  const buyBreakeven = buy.putLtp === null ? null : round(buy.strike - buy.putLtp);
  const shortBreakeven = short.callLtp === null ? null : round(short.strike + short.callLtp);
  let use: LevelUse = "Between";
  if (buyGap <= NEAR_BAND && buyGap <= shortGap) use = "Sell the put";
  else if (shortGap <= NEAR_BAND && shortGap < buyGap) use = "Sell the call";
  const buyWall = `Buy level ${rupee(buy.strike)} holds the heaviest put open interest at or below the price`;
  const shortWall = `short level ${rupee(short.strike)} holds the heaviest call open interest at or above it`;
  let check: string;
  if (use === "Sell the put") {
    const even = buyBreakeven === null ? "The put premium was not on the chain." : `A sold put breaks even at ${rupee(buyBreakeven)}.`;
    const added = buy.putChange > 0 ? " Put open interest was added there today." : buy.putChange < 0 ? " Put open interest there fell today." : "";
    check = `The price is ${buyGap.toFixed(2)}% above the buy level. ${buyWall}. ${even}${added} The ${shortWall}.`;
  } else if (use === "Sell the call") {
    const even = shortBreakeven === null ? "The call premium was not on the chain." : `A sold call breaks even at ${rupee(shortBreakeven)}.`;
    const added = short.callChange > 0 ? " Call open interest was added there today." : short.callChange < 0 ? " Call open interest there fell today." : "";
    check = `The price is ${shortGap.toFixed(2)}% under the short level. ${shortWall.charAt(0).toUpperCase()}${shortWall.slice(1)}. ${even}${added} The ${buyWall.charAt(0).toLowerCase()}${buyWall.slice(1)}.`;
  } else {
    check = `${buyWall}, ${buyGap.toFixed(2)}% under the price. The ${shortWall}, ${shortGap.toFixed(2)}% above it.`;
  }
  return {
    symbol: source.symbol,
    spot: round(spot),
    buy: buy.strike,
    buyOi: buy.putOi,
    buyChange: buy.putChange,
    buyPremium: buy.putLtp === null ? null : round(buy.putLtp),
    buyBreakeven,
    buyGap,
    short: short.strike,
    shortOi: short.callOi,
    shortChange: short.callChange,
    shortPremium: short.callLtp === null ? null : round(short.callLtp),
    shortBreakeven,
    shortGap,
    use,
    check,
  };
}

function byGap(left: LevelRow, right: LevelRow): number {
  const leftGap = left.use === "Sell the call" ? left.shortGap : left.buyGap;
  const rightGap = right.use === "Sell the call" ? right.shortGap : right.buyGap;
  return leftGap - rightGap || left.symbol.localeCompare(right.symbol);
}

export function levelsFromBooks(books: FnoBooks, builtAt = new Date().toISOString()): LevelsReport {
  const rows: LevelRow[] = [];
  for (const book of books.books) {
    if (book.underlying === null || !(book.underlying > 0)) continue;
    const row = bookLevels({ symbol: book.symbol, spot: book.underlying, strikes: book.strikes });
    if (row) rows.push(row);
  }
  return {
    ok: true,
    ready: true,
    ruleVersion: LEVELS_RULE,
    expiry: books.expiry,
    asOf: books.asOf,
    builtAt,
    scanned: books.scanned,
    missed: books.missed,
    sellPuts: rows.filter((row) => row.use === "Sell the put").sort(byGap),
    sellCalls: rows.filter((row) => row.use === "Sell the call").sort(byGap),
    between: rows.filter((row) => row.use === "Between").sort((left, right) => left.buyGap + left.shortGap - (right.buyGap + right.shortGap)),
    note: "Buy level is the heaviest put open interest within 5% under the price. Short level is the heaviest call open interest within 5% above the price. A farther pile of open interest is left out, and the next strike is used when nothing sits inside 5%. Sell the put when the price is within 2.5% of the buy level and that wall is the closer one. The breakeven is the strike minus the put premium. Sell the call is the mirror, and the breakeven is the strike plus the call premium. Between means both walls are farther than 2.5%. Nifty and Bank Nifty are included. Sensex options trade on the BSE, so this board does not price that chain. This is a research brief, not an order.",
  };
}

export async function levelsReport(): Promise<LevelsReport | LevelsFailure> {
  const books = await loadFnoBooks();
  if (!books.ok) return books;
  return levelsFromBooks(books);
}
