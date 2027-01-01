// Parabolic SAR scan across the NSE F&O book.
// Daily bars are split-adjusted Yahoo prints. Option strikes come from the NSE chain.
// The labels are a research brief, not an order.

import { fnoBook } from "./morning.js";
import { optionBookFor, optionIntraday } from "./optionchain.js";
import { suggestOptionBuy, type BuyQuote } from "./optionbuy.js";
import { historyStrike, loadBhavcopy, optionClose, type HistoryResult, type HistoryStrike } from "./sarhistory.js";
import { directionReport } from "./direction.js";
import { yearRangeReport } from "./range.js";
import { dailyBars } from "./stage2.js";

export const SAR_RULE = 8;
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

export type SarHour = {
  identifier: string;
  side: "up" | "down" | null;
  sar: number | null;
  price: number | null;
  bars: number;
  barsInTrend: number | null;
  downtrend: boolean;
  alert: boolean;
  startedToday: boolean;
  entryValue: number | null;
  exitValue: number | null;
  reading: string | null;
  detail: string;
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
  weekHigh: number | null;
  weekLow: number | null;
  futuresSide: "Up" | "Down" | "Flat" | null;
  futuresChange: number | null;
  strike: SarStrike | null;
  strikeError: string | null;
  hour: SarHour | null;
};

export type SarHistoryRow = {
  rank: number;
  symbol: string;
  sector: string;
  price: number;
  sar: number;
  gapPercent: number;
  barsInTrend: number;
  side: "up" | "down";
  strike: HistoryStrike;
  result: HistoryResult | null;
};

export type SarPrior = {
  session: string;
  uptrend: SarHistoryRow[];
  downtrend: SarHistoryRow[];
  summary: string;
};

export type SarMonthPick = {
  symbol: string;
  strike: number;
  premium: number;
  nextStockPercent: number | null;
  nextPePercent: number | null;
};

export type SarMonthDay = {
  session: string;
  downside: number;
  downtrend: number;
  picks: SarMonthPick[];
  peFollowPercent: number | null;
  best: boolean;
};

export type SarMonth = {
  from: string;
  to: string;
  days: SarMonthDay[];
  best: string[];
  summary: string;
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
  started: SarRow[];
  alerts: string[];
  prior: SarPrior[];
  month: SarMonth;
  note: string;
};

export type SarFailure = { ok: false; error: string };

export function yearRange(bars: SarBar[]): { high: number; low: number } | null {
  const window = bars.slice(-252);
  if (window.length === 0) return null;
  let high = window[0].high;
  let low = window[0].low;
  for (const bar of window) {
    if (bar.high > high) high = bar.high;
    if (bar.low < low) low = bar.low;
  }
  if (!(high > 0) || !(low > 0)) return null;
  return { high: round(high), low: round(low) };
}

export function futuresSide(priceChange: number | null): "Up" | "Down" | "Flat" | null {
  if (priceChange === null || !Number.isFinite(priceChange)) return null;
  if (priceChange > 0) return "Up";
  if (priceChange < 0) return "Down";
  return "Flat";
}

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

const MONTHS: Record<string, string> = {
  Jan: "01", Feb: "02", Mar: "03", Apr: "04", May: "05", Jun: "06",
  Jul: "07", Aug: "08", Sep: "09", Oct: "10", Nov: "11", Dec: "12",
};

export function optionIdentifier(symbol: string, expiry: string, side: "call" | "put", strike: number): string | null {
  const match = /^(\d{2})-([A-Za-z]{3})-(\d{4})$/.exec(expiry);
  const month = match ? MONTHS[match[2]] : null;
  if (!match || !month || !(strike > 0)) return null;
  const kind = side === "call" ? "CE" : "PE";
  return `OPTSTK${symbol.toUpperCase()}${match[1]}-${month}-${match[3]}${kind}${strike.toFixed(2)}`;
}

export function hourlyBars(ticks: { time: number; price: number }[]): SarBar[] {
  const buckets = new Map<string, SarBar>();
  for (const tick of ticks) {
    if (!(tick.price > 0) || !Number.isFinite(tick.time)) continue;
    const clock = new Date(tick.time);
    const hour = clock.getUTCHours();
    const minute = clock.getUTCMinutes();
    if (hour < 9 || (hour === 9 && minute < 15) || hour > 15 || (hour === 15 && minute > 45)) continue;
    const key = `${clock.getUTCFullYear()}-${clock.getUTCMonth()}-${clock.getUTCDate()}-${hour}`;
    const bar = buckets.get(key);
    if (!bar) buckets.set(key, { high: tick.price, low: tick.price, close: tick.price });
    else {
      bar.high = Math.max(bar.high, tick.price);
      bar.low = Math.min(bar.low, tick.price);
      bar.close = tick.price;
    }
  }
  return [...buckets.values()];
}

export function optionTrendReading(optionSide: "call" | "put", trend: "up" | "down"): string {
  const name = optionSide === "call" ? "CE" : "PE";
  if (trend === "up") return `Buy and hold the ${name} for target`;
  return `Exit the ${name}`;
}

function hourBlank(identifier: string, detail: string, price: number | null = null, bars = 0): SarHour {
  return { identifier, side: null, sar: null, price, bars, barsInTrend: null, downtrend: false, alert: false, startedToday: false, entryValue: null, exitValue: null, reading: null, detail };
}

async function hourRead(symbol: string, strike: SarStrike): Promise<SarHour> {
  const label = `${strike.side === "call" ? "Call" : "Put"} ${strike.enterStrike}`;
  if (strike.enterStrike === null) {
    return hourBlank("", `${label} has no enter strike for the 1-hour check.`);
  }
  const identifier = optionIdentifier(symbol, strike.expiry, strike.side, strike.enterStrike);
  if (!identifier) {
    return hourBlank("", `${label} expiry could not be read for the 1-hour chart.`);
  }
  const chart = await optionIntraday(identifier);
  if ("error" in chart) {
    return hourBlank(identifier, chart.error);
  }
  const bars = hourlyBars(chart.ticks);
  const point = parabolicSar(bars);
  const last = bars[bars.length - 1];
  if (!point || !last) {
    return hourBlank(identifier, `${label} has ${bars.length} hourly bars. The 1-hour SAR needs 5.`, last ? round(last.close) : null, bars.length);
  }
  const downtrend = point.side === "down" && last.close < point.sar;
  const startedToday = point.barsInTrend < bars.length;
  const startBar = bars[bars.length - point.barsInTrend];
  const entryValue = startedToday && startBar ? round(startBar.close) : null;
  const reading = optionTrendReading(strike.side, point.side);
  return {
    identifier,
    side: point.side,
    sar: point.sar,
    price: round(last.close),
    bars: bars.length,
    barsInTrend: point.barsInTrend,
    downtrend,
    alert: startedToday,
    startedToday,
    entryValue,
    exitValue: startedToday ? point.sar : null,
    reading,
    detail: startedToday
      ? `${label} price ${round(last.close)} is in a 1-hour ${point.side === "up" ? "uptrend" : "downtrend"} that started today. ${reading}. Entry ${entryValue}. Exit ${point.sar} when the trend vanishes.`
      : `${label} price ${round(last.close)} is in a 1-hour ${point.side === "up" ? "uptrend" : "downtrend"} that was already in place at the open. ${reading}. SAR ${point.sar}.`,
  };
}

export function startedTodayRows(rows: SarRow[]): SarRow[] {
  return rows
    .filter((row) => row.hour?.startedToday && row.strike)
    .map((row, index) => ({ ...row, rank: index + 1 }));
}

export async function attachHourChecks(rows: SarRow[]): Promise<string[]> {
  const alerts: string[] = [];
  await pool(rows, 3, async (row) => {
    if (!row.strike) {
      row.hour = null;
      return;
    }
    row.hour = await hourRead(row.symbol, row.strike);
    if (row.hour.alert) {
      const option = row.strike.side === "call" ? "Call" : "Put";
      const trend = row.hour.side === "up" ? "uptrend" : "downtrend";
      alerts.push(`${row.symbol} ${option} ${row.strike.enterStrike} price ${row.hour.price} 1-hour ${trend} started today. ${row.hour.reading}. Entry ${row.hour.entryValue}. Exit ${row.hour.exitValue} when the trend vanishes.`);
    }
  });
  return alerts;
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

export function monthStart(latest: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(latest);
  if (!match) return latest;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 2, Number(match[3])));
  return date.toISOString().slice(0, 10);
}

export function markBestDays(days: SarMonthDay[]): string[] {
  const ranked = days
    .filter((day) => day.peFollowPercent !== null)
    .sort((left, right) => (right.peFollowPercent ?? 0) - (left.peFollowPercent ?? 0) || right.downside - left.downside);
  const best = ranked.slice(0, 2).map((day) => day.session);
  for (const day of days) day.best = best.includes(day.session);
  return best;
}

function barOn(chart: { bars: SarBar[]; dates: string[] }, session: string): { bar: SarBar; index: number } | null {
  const index = chart.dates.indexOf(session);
  if (index < 0) return null;
  return { bar: chart.bars[index], index };
}

async function monthReview(
  charts: { symbol: string; sector: string; bars: SarBar[]; dates: string[] }[],
): Promise<SarMonth> {
  const counts = new Map<string, number>();
  for (const chart of charts) {
    const last = chart.dates[chart.dates.length - 1];
    if (last) counts.set(last, (counts.get(last) ?? 0) + 1);
  }
  const latest = [...counts.entries()].sort((left, right) => right[1] - left[1])[0]?.[0] ?? "";
  const calendar = charts.find((chart) => chart.dates[chart.dates.length - 1] === latest)?.dates.filter(Boolean) ?? [];
  const from = monthStart(latest);
  const sessions = calendar.filter((session) => session >= from && session <= latest);
  const days: SarMonthDay[] = [];
  for (let index = 0; index < sessions.length; index += 1) {
    const session = sessions[index];
    const next = sessions[index + 1] ?? null;
    let downside = 0;
    const ranked: { symbol: string; sar: number; gapPercent: number }[] = [];
    for (const chart of charts) {
      const here = barOn(chart, session);
      if (!here || here.index < 1) continue;
      const prior = chart.bars[here.index - 1];
      if (prior && here.bar.close < prior.close) downside += 1;
      const bars = chart.bars.slice(0, here.index + 1);
      if (bars.length < 30) continue;
      const point = parabolicSar(bars);
      if (!point || point.side !== "down" || !(here.bar.close < point.sar)) continue;
      ranked.push({
        symbol: chart.symbol,
        sar: point.sar,
        gapPercent: round(((here.bar.close - point.sar) / here.bar.close) * 100),
      });
    }
    ranked.sort((left, right) => left.gapPercent - right.gapPercent);
    const book = await loadBhavcopy(session);
    const nextBook = next ? await loadBhavcopy(next) : null;
    const picks: SarMonthPick[] = [];
    for (const row of ranked) {
      if (picks.length >= 2) break;
      const strike = book ? historyStrike(book, row.symbol, "down", row.sar) : null;
      if (!strike) continue;
      const chart = charts.find((item) => item.symbol === row.symbol);
      const later = next && chart ? barOn(chart, next) : null;
      const here = chart ? barOn(chart, session) : null;
      const nextPe = nextBook ? optionClose(nextBook, row.symbol, strike) : null;
      picks.push({
        symbol: row.symbol,
        strike: strike.enterStrike,
        premium: strike.enterPremium,
        nextStockPercent: later && here && here.bar.close > 0 ? round(((later.bar.close - here.bar.close) / here.bar.close) * 100) : null,
        nextPePercent: nextPe !== null && strike.enterPremium > 0 ? round(((nextPe - strike.enterPremium) / strike.enterPremium) * 100) : null,
      });
    }
    const peMoves = picks.map((pick) => pick.nextPePercent).filter((value): value is number => value !== null);
    days.push({
      session,
      downside,
      downtrend: ranked.length,
      picks,
      peFollowPercent: peMoves.length ? round(peMoves.reduce((sum, value) => sum + value, 0) / peMoves.length) : null,
      best: false,
    });
  }
  const best = markBestDays(days);
  const bestDays = best.map((session) => days.find((day) => day.session === session)).filter((day): day is SarMonthDay => Boolean(day));
  return {
    from: sessions[0] ?? from,
    to: latest,
    days,
    best,
    summary: bestDays.length
      ? `Best PE days: ${bestDays.map((day) => `${day.session} (${day.downside} stocks moved down, next-session PE ${day.peFollowPercent !== null && day.peFollowPercent > 0 ? "+" : ""}${day.peFollowPercent}%)`).join("; ")}.`
      : "No later session is available yet to score the PE follow-through.",
  };
}

function sliceThrough(bars: SarBar[], dates: string[], session: string): SarBar[] {
  const kept: SarBar[] = [];
  for (let index = 0; index < bars.length; index += 1) {
    if (dates[index] && dates[index] <= session) kept.push(bars[index]);
  }
  return kept;
}

async function priorSessions(
  charts: { symbol: string; sector: string; bars: SarBar[]; dates: string[] }[],
): Promise<SarPrior[]> {
  const counts = new Map<string, number>();
  for (const chart of charts) {
    const last = chart.dates[chart.dates.length - 1];
    if (last) counts.set(last, (counts.get(last) ?? 0) + 1);
  }
  const latest = [...counts.entries()].sort((left, right) => right[1] - left[1])[0]?.[0];
  const calendar = charts.find((chart) => chart.dates[chart.dates.length - 1] === latest)?.dates.filter(Boolean) ?? [];
  const sessions = calendar.slice(-3, -1);
  if (!latest || sessions.length === 0) return [];
  const latestBook = await loadBhavcopy(latest);
  const prior: SarPrior[] = [];
  for (const session of sessions) {
    const day = await loadBhavcopy(session);
    if (!day) continue;
    const ranked: Omit<SarHistoryRow, "rank" | "strike" | "result">[] = [];
    for (const chart of charts) {
      const bars = sliceThrough(chart.bars, chart.dates, session);
      if (bars.length < 30) continue;
      const point = parabolicSar(bars);
      const last = bars[bars.length - 1];
      if (!point || !last || !(last.close > 0)) continue;
      if (point.side === "up" && !(last.close > point.sar)) continue;
      if (point.side === "down" && !(last.close < point.sar)) continue;
      ranked.push({
        symbol: chart.symbol,
        sector: chart.sector,
        price: round(last.close),
        sar: point.sar,
        gapPercent: round(((last.close - point.sar) / last.close) * 100),
        barsInTrend: point.barsInTrend,
        side: point.side,
      });
    }
    const pick = (side: "up" | "down") => {
      const rows = ranked
        .filter((row) => row.side === side)
        .sort((left, right) => (side === "up" ? right.gapPercent - left.gapPercent : left.gapPercent - right.gapPercent));
      const picked: SarHistoryRow[] = [];
      for (const row of rows) {
        if (picked.length >= TOP) break;
        const strike = historyStrike(day, row.symbol, row.side, row.sar);
        if (!strike) continue;
        picked.push({ ...row, rank: picked.length + 1, strike, result: scoreHistory(charts, row, strike, session, latest, latestBook) });
      }
      return picked;
    };
    const uptrend = pick("up");
    const downtrend = pick("down");
    const scored = [...uptrend, ...downtrend].filter((row) => row.result);
    const withTrend = scored.filter((row) => (row.result?.directionMovePercent ?? 0) > 0).length;
    const optionMoves = scored.map((row) => row.result?.optionMovePercent).filter((value): value is number => value !== null && value !== undefined);
    const avgOption = optionMoves.length ? round(optionMoves.reduce((sum, value) => sum + value, 0) / optionMoves.length) : null;
    prior.push({
      session,
      uptrend,
      downtrend,
      summary: scored.length
        ? `Through ${latest}: ${withTrend} of ${scored.length} moved with the SAR side.${avgOption === null ? "" : ` Average enter-option change ${avgOption > 0 ? "+" : ""}${avgOption}%.`}`
        : `No later session is available to score ${session}.`,
    });
  }
  return prior;
}

function scoreHistory(
  charts: { symbol: string; bars: SarBar[]; dates: string[] }[],
  row: { symbol: string; price: number; side: "up" | "down" },
  strike: HistoryStrike,
  session: string,
  latest: string,
  latestBook: Awaited<ReturnType<typeof loadBhavcopy>>,
): HistoryResult | null {
  const chart = charts.find((item) => item.symbol === row.symbol);
  if (!chart) return null;
  const later: SarBar[] = [];
  for (let index = 0; index < chart.bars.length; index += 1) {
    if (chart.dates[index] > session) later.push(chart.bars[index]);
  }
  const last = later[later.length - 1];
  if (!last) return null;
  const stockMovePercent = round(((last.close - row.price) / row.price) * 100);
  const directionMovePercent = row.side === "up" ? stockMovePercent : round(-stockMovePercent);
  const now = parabolicSar(chart.bars);
  const hitExit = row.side === "up" ? later.some((bar) => bar.low <= strike.exitStrike) : later.some((bar) => bar.high >= strike.exitStrike);
  const enterNow = latestBook ? optionClose(latestBook, row.symbol, strike) : null;
  return {
    through: latest,
    sessions: later.length,
    stockClose: round(last.close),
    stockMovePercent,
    directionMovePercent,
    reversed: Boolean(now && now.side !== row.side),
    hitExit,
    enterPremiumNow: enterNow,
    optionMovePercent: enterNow !== null && strike.enterPremium > 0 ? round(((enterNow - strike.enterPremium) / strike.enterPremium) * 100) : null,
  };
}

export async function sarReport(): Promise<SarReport | SarFailure> {
  try {
    const book = fnoBook();
    const found: Omit<SarRow, "rank" | "strike" | "strikeError" | "hour" | "futuresSide" | "futuresChange">[] = [];
    const charts: { symbol: string; sector: string; bars: SarBar[]; dates: string[] }[] = [];
    let missed = 0;
    let asOf: string | null = null;
    await pool(book, 6, async (name) => {
      const chart = await dailyBars(`${name.symbol}.NS`);
      if ("error" in chart || chart.bars.length < 30) {
        missed += 1;
        return;
      }
      if (chart.dates.length === chart.bars.length) {
        charts.push({ symbol: name.symbol, sector: name.sector, bars: chart.bars, dates: chart.dates });
      }
      const point = parabolicSar(chart.bars);
      const last = chart.bars[chart.bars.length - 1];
      if (!point || !last || !(last.close > 0)) {
        missed += 1;
        return;
      }
      if (chart.asOf) asOf = chart.asOf;
      const gapPercent = round(((last.close - point.sar) / last.close) * 100);
      const range = yearRange(chart.bars);
      found.push({
        symbol: name.symbol,
        sector: name.sector,
        price: round(last.close),
        sar: point.sar,
        gapPercent,
        barsInTrend: point.barsInTrend,
        side: point.side,
        weekHigh: range?.high ?? null,
        weekLow: range?.low ?? null,
      });
    });
    if (found.length === 0) return { ok: false, error: "No F&O chart returned enough daily bars for Parabolic SAR." };

    const uptrend = found
      .filter((row) => row.side === "up" && row.price > row.sar)
      .sort((left, right) => right.gapPercent - left.gapPercent || right.barsInTrend - left.barsInTrend);
    const downtrend = found
      .filter((row) => row.side === "down" && row.price < row.sar)
      .sort((left, right) => left.gapPercent - right.gapPercent || right.barsInTrend - left.barsInTrend);

    const finish = async (rows: typeof downtrend): Promise<SarRow[]> => {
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
          hour: null,
          futuresSide: null,
          futuresChange: null,
        });
      }
      return picked;
    };

    const [futures, ranges] = await Promise.all([directionReport(), yearRangeReport()]);
    const rangeBySymbol = new Map((ranges.ok ? ranges.rows : []).map((row) => [row.symbol, row]));
    const futuresBySymbol = new Map((futures.ok ? futures.book : []).map((row) => [row.symbol, row.priceChange]));
    const withFutures = (rows: SarRow[]): SarRow[] => rows.map((row) => {
      const change = futuresBySymbol.has(row.symbol) ? futuresBySymbol.get(row.symbol) ?? null : null;
      const quote = rangeBySymbol.get(row.symbol);
      return {
        ...row,
        weekHigh: quote?.high ?? row.weekHigh,
        weekLow: quote?.low ?? row.weekLow,
        futuresChange: change,
        futuresSide: futuresSide(change),
      };
    });
    const upRows = withFutures(await finish(uptrend));
    const downRows = withFutures(await finish(downtrend));
    await attachHourChecks([...upRows, ...downRows]);
    const started = startedTodayRows([...upRows, ...downRows]);
    const alerts = started.map((row) => {
      const option = row.strike?.side === "call" ? "Call" : "Put";
      const trend = row.hour?.side === "up" ? "uptrend" : "downtrend";
      return `${row.symbol} ${option} ${row.strike?.enterStrike} price ${row.hour?.price} 1-hour ${trend} started today. ${row.hour?.reading}. Entry ${row.hour?.entryValue}. Exit ${row.hour?.exitValue} when the trend vanishes.`;
    });
    return {
      ok: true,
      ruleVersion: SAR_RULE,
      builtAt: new Date().toISOString(),
      asOf,
      scanned: found.length,
      missed,
      uptrend: upRows,
      downtrend: downRows,
      started,
      alerts,
      prior: await priorSessions(charts),
      month: await monthReview(charts),
      note: "The watchlist is the top 3 Parabolic SAR uptrend stocks and the top 3 downtrend stocks, ranked by how far the last close is from the SAR. Each stock shows the cash 52-week high and 52-week low, and whether the last futures session closed up or down versus the prior session. The second section keeps a watchlist option only when its own NSE 1-hour premium trend started today, and it shows that option price and trend. A PE or CE uptrend means buy and hold that option for the target. A PE or CE downtrend means exit that option. Entry value is the option premium on the hourly bar where the trend started. Exit value is the option's 1-hour SAR, the premium level where the trend vanishes. The month review counts F&O stocks that closed lower than the prior session, and it scores the next session of the top 2 SAR downtrend PE picks. The two best trading days are the sessions whose PE picks gained the most on the next session. The prior two sessions replay the same top 3 watchlist. This is research context, not an order.",
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "The Parabolic SAR scan failed.";
    return { ok: false, error: message };
  }
}
