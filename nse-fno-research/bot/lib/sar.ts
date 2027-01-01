// Parabolic SAR scan across the NSE F&O book.
// Daily bars are split-adjusted Yahoo prints. Option strikes come from the NSE chain.
// The labels are a research brief, not an order.

import { fnoBook } from "./morning.js";
import { optionBookFor } from "./optionchain.js";
import { suggestOptionBuy, type BuyQuote } from "./optionbuy.js";
import { dailyBars } from "./stage2.js";

export const SAR_RULE = 1;
const STEP = 0.02;
const MAX_AF = 0.2;
const TOP = 3;

export type SarBar = { high: number; low: number; close: number };

export type SarPoint = {
  sar: number;
  side: "up" | "down";
  barsInTrend: number;
  extreme: number;
  acceleration: number;
};

export type SarStrike = {
  side: "call" | "put";
  expiry: string;
  enterStrike: number | null;
  enterPremium: number | null;
  exitStrike: number | null;
  exitPremium: number | null;
  reason: string;
};

export type SarRow = {
  rank: number;
  symbol: string;
  sector: string;
  price: number;
  sar: number;
  gapPercent: number;
  barsInTrend: number;
  side: "up" | "down";
  strike: SarStrike | null;
  strikeError: string | null;
};

export type SarReport = {
  ok: true;
  ruleVersion: number;
  builtAt: string;
  asOf: string | null;
  scanned: number;
  missed: number;
  uptrend: SarRow[];
  downtrend: SarRow[];
  note: string;
};

export type SarFailure = { ok: false; error: string };

function round(value: number, digits = 2): number {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}

export function parabolicSar(bars: SarBar[]): SarPoint | null {
  if (bars.length < 5) return null;
  let up = bars[1].close >= bars[0].close;
  let sar = up ? Math.min(bars[0].low, bars[1].low) : Math.max(bars[0].high, bars[1].high);
  let extreme = up ? Math.max(bars[0].high, bars[1].high) : Math.min(bars[0].low, bars[1].low);
  let acceleration = STEP;
  let barsInTrend = 1;

  for (let index = 2; index < bars.length; index += 1) {
    const bar = bars[index];
    const prior = bars[index - 1];
    const before = bars[index - 2];
    sar = sar + acceleration * (extreme - sar);
    if (up) {
      sar = Math.min(sar, prior.low, before.low);
      if (bar.low < sar) {
        up = false;
        sar = extreme;
        extreme = bar.low;
        acceleration = STEP;
        barsInTrend = 1;
      } else {
        barsInTrend += 1;
        if (bar.high > extreme) {
          extreme = bar.high;
          acceleration = Math.min(MAX_AF, acceleration + STEP);
        }
      }
    } else {
      sar = Math.max(sar, prior.high, before.high);
      if (bar.high > sar) {
        up = true;
        sar = extreme;
        extreme = bar.high;
        acceleration = STEP;
        barsInTrend = 1;
      } else {
        barsInTrend += 1;
        if (bar.low < extreme) {
          extreme = bar.low;
          acceleration = Math.min(MAX_AF, acceleration + STEP);
        }
      }
    }
  }

  return {
    sar: round(sar),
    side: up ? "up" : "down",
    barsInTrend,
    extreme: round(extreme),
    acceleration: round(acceleration, 2),
  };
}

function mid(bid: number | null, ask: number | null, last: number | null): number | null {
  if (bid !== null && ask !== null && bid > 0 && ask > 0) return round((bid + ask) / 2);
  if (last !== null && last > 0) return round(last);
  return null;
}

function nearestStrike(rows: BuyQuote[], level: number): BuyQuote | null {
  if (rows.length === 0) return null;
  return rows.reduce((best, row) => (Math.abs(row.strike - level) < Math.abs(best.strike - level) ? row : best), rows[0]);
}

async function strikeFor(symbol: string, side: "up" | "down", sar: number): Promise<{ strike: SarStrike | null; error: string | null }> {
  const book = await optionBookFor(symbol);
  if (!book.ok) return { strike: null, error: book.error };
  const optionSide = side === "up" ? "call" : "put";
  const read = suggestOptionBuy({
    bias: side === "up" ? "buy" : "sell",
    spot: book.underlying,
    expiry: book.expiry,
    nextExpiry: book.nextExpiry,
    rows: book.rows,
    nextRows: book.nextRows,
  });
  const rows = read.switchedExpiry && book.nextRows ? book.nextRows : book.rows;
  const exit = nearestStrike(rows, sar);
  const exitQuote = exit
    ? optionSide === "call"
      ? mid(exit.callBid, exit.callAsk, exit.callLast)
      : mid(exit.putBid, exit.putAsk, exit.putLast)
    : null;
  if (read.strike === null && !exit) {
    return { strike: null, error: read.reason };
  }
  return {
    strike: {
      side: optionSide,
      expiry: read.expiry || book.expiry,
      enterStrike: read.strike,
      enterPremium: read.premium,
      exitStrike: exit?.strike ?? null,
      exitPremium: exitQuote,
      reason: read.reason,
    },
    error: read.strike === null ? read.reason : null,
  };
}

async function pool<T>(items: T[], limit: number, task: (item: T) => Promise<void>): Promise<void> {
  let cursor = 0;
  async function worker(): Promise<void> {
    while (cursor < items.length) {
      const item = items[cursor];
      cursor += 1;
      await task(item);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()));
}

export async function sarReport(): Promise<SarReport | SarFailure> {
  try {
    const book = fnoBook();
    const found: Omit<SarRow, "rank" | "strike" | "strikeError">[] = [];
    let missed = 0;
    let asOf: string | null = null;
    await pool(book, 6, async (name) => {
      const chart = await dailyBars(`${name.symbol}.NS`);
      if ("error" in chart || chart.bars.length < 30) {
        missed += 1;
        return;
      }
      const point = parabolicSar(chart.bars);
      const last = chart.bars[chart.bars.length - 1];
      if (!point || !last || !(last.close > 0)) {
        missed += 1;
        return;
      }
      if (chart.asOf) asOf = chart.asOf;
      const gapPercent = round(((last.close - point.sar) / last.close) * 100);
      found.push({
        symbol: name.symbol,
        sector: name.sector,
        price: round(last.close),
        sar: point.sar,
        gapPercent,
        barsInTrend: point.barsInTrend,
        side: point.side,
      });
    });
    if (found.length === 0) return { ok: false, error: "No F&O chart returned enough daily bars for Parabolic SAR." };

    const uptrend = found
      .filter((row) => row.side === "up" && row.price > row.sar)
      .sort((left, right) => right.gapPercent - left.gapPercent || right.barsInTrend - left.barsInTrend);
    const downtrend = found
      .filter((row) => row.side === "down" && row.price < row.sar)
      .sort((left, right) => left.gapPercent - right.gapPercent || right.barsInTrend - left.barsInTrend);

    const finish = async (rows: typeof uptrend): Promise<SarRow[]> => {
      const picked: SarRow[] = [];
      for (const row of rows) {
        if (picked.length >= TOP) break;
        const read = await strikeFor(row.symbol, row.side, row.sar);
        if (!read.strike || read.strike.enterStrike === null || read.strike.exitStrike === null) continue;
        picked.push({
          ...row,
          rank: picked.length + 1,
          strike: read.strike,
          strikeError: null,
        });
      }
      return picked;
    };

    return {
      ok: true,
      ruleVersion: SAR_RULE,
      builtAt: new Date().toISOString(),
      asOf,
      scanned: found.length,
      missed,
      uptrend: await finish(uptrend),
      downtrend: await finish(downtrend),
      note: "Parabolic SAR uses a 0.02 step and a 0.20 cap on daily bars. An uptrend has the last close above the SAR. A downtrend has the last close below it. The three names on each side are the furthest from their SAR that also have an NSE option chain. The enter strike is the option-buy strike for that SAR side. The exit strike is the listed strike nearest the current SAR, the level where the trend would reverse. This is research context, not an order.",
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "The Parabolic SAR scan failed.";
    return { ok: false, error: message };
  }
}
