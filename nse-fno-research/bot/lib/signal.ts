// Buy, Sell, and Watch from the session profile, the latest futures open interest, and RSI(14).
// A Buy or a Sell needs all three on the same side. Anything less is a Watch with the same levels.
// Entry and book are prices on that profile. The week level is where that read changes.
// These labels are a research brief, not an order.

import type { DirectionReading, FuturesLatest } from "./direction.ts";
import type { ProfileReport, ProfileRow } from "./profile.ts";

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const POOL = 8;

export const SIGNAL_RULE = 1;

export type SignalName = "Buy" | "Sell" | "Watch";
type Side = "buy" | "sell";

export type SignalRow = {
  symbol: string;
  name: string;
  sector: string;
  signal: SignalName;
  last: number;
  rsi: number | null;
  oi: DirectionReading | "Missing";
  entry: number;
  book: number;
  week: number;
  sessionDate: string;
  check: string;
};

export type SignalReport = {
  ok: true;
  ready: true;
  ruleVersion: number;
  sessionDate: string;
  sessionLabel: string;
  builtAt: string;
  buys: SignalRow[];
  sells: SignalRow[];
  watches: SignalRow[];
  note: string;
};

export type SignalFailure = { ok: false; error: string };

export type SignalSource = {
  row: ProfileRow;
  oi: DirectionReading | "Missing";
  rsi: number | null;
};

function round(value: number, digits = 2): number {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}

function rupee(value: number): string {
  return `₹${value.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function step(price: number): number {
  if (price < 50) return 0.25;
  if (price < 200) return 0.5;
  if (price < 1000) return 1;
  if (price < 3000) return 2;
  return 5;
}

function rsi(values: number[], period = 14): number | null {
  if (values.length < period + 1) return null;
  let gain = 0;
  let loss = 0;
  for (let index = 1; index <= period; index += 1) {
    const change = values[index] - values[index - 1];
    if (change >= 0) gain += change;
    else loss -= change;
  }
  let avgGain = gain / period;
  let avgLoss = loss / period;
  for (let index = period + 1; index < values.length; index += 1) {
    const change = values[index] - values[index - 1];
    const up = change > 0 ? change : 0;
    const down = change < 0 ? -change : 0;
    avgGain = (avgGain * (period - 1) + up) / period;
    avgLoss = (avgLoss * (period - 1) + down) / period;
  }
  if (avgLoss === 0) return avgGain === 0 ? 50 : 100;
  return round(100 - 100 / (1 + avgGain / avgLoss), 1);
}

function profileSide(row: ProfileRow): Side | null {
  if (row.location === "Below value") return "sell";
  if (row.location === "Above value") return "buy";
  if (row.migration === "Lower") return "sell";
  if (row.migration === "Higher") return "buy";
  return null;
}

function oiSide(oi: DirectionReading | "Missing"): Side | "soft-sell" | "soft-buy" | null {
  if (oi === "New shorts") return "sell";
  if (oi === "New longs") return "buy";
  if (oi === "Longs leaving") return "soft-sell";
  if (oi === "Shorts covering") return "soft-buy";
  return null;
}

function rsiSide(value: number | null): Side | "tired-sell" | "tired-buy" | null {
  if (value === null) return null;
  if (value < 30) return "tired-sell";
  if (value > 70) return "tired-buy";
  if (value < 48) return "sell";
  if (value > 52) return "buy";
  return null;
}

function levels(row: ProfileRow, side: Side): { entry: number; book: number; week: number } {
  const width = Math.max(round(row.vah - row.val), step(row.last));
  if (side === "sell") {
    const week = row.priorVal ?? row.poc;
    if (row.location === "Below value") {
      const entry = row.val;
      let book = round(Math.min(row.last, row.val) - width);
      if (book >= entry) book = round(entry - width);
      return { entry, book, week };
    }
    const entry = row.vah;
    let book = row.last <= row.val ? round(row.val - width) : row.val;
    if (book >= entry) book = round(entry - width);
    return { entry, book, week };
  }
  const week = row.priorVah ?? row.poc;
  if (row.location === "Above value") {
    const entry = row.vah;
    let book = round(row.vah + width);
    if (book <= entry) book = round(entry + width);
    return { entry, book, week };
  }
  const entry = row.val;
  let book = row.last >= row.vah ? round(row.vah + width) : row.vah;
  if (book <= entry) book = round(entry + width);
  return { entry, book, week };
}

function watchReason(side: Side, oi: DirectionReading | "Missing", rsiValue: number | null): string {
  const momentum = rsiSide(rsiValue);
  if (momentum === "tired-sell" || momentum === "tired-buy") {
    return `RSI is ${rsiValue}, washed out, so wait for the tag.`;
  }
  if (oi === "Missing") return "Futures open interest is missing, so this stays a watch.";
  if (oi === "Flat" || oi === "Longs leaving" || oi === "Shorts covering") {
    return `Futures are ${oi.toLowerCase()}, so open interest does not confirm the profile.`;
  }
  const agrees = side === "sell" ? oi === "New shorts" : oi === "New longs";
  if (!agrees) return "Open interest and the profile disagree, so this stays a watch.";
  if (momentum === "buy" || momentum === "sell") return `RSI is ${rsiValue} and points the other way, so this stays a watch.`;
  if (rsiValue === null) return "RSI is unavailable, so this stays a watch.";
  return `RSI is ${rsiValue}, in the middle, so this stays a watch.`;
}

function checkOf(signal: SignalName, side: Side, row: ProfileRow, oi: DirectionReading | "Missing", rsiValue: number | null, entry: number, book: number, week: number): string {
  const trade = side === "sell"
    ? `Sell a tag of ${rupee(entry)} and book ${rupee(book)}.`
    : `Buy a tag of ${rupee(entry)} and book ${rupee(book)}.`;
  const span = row.location === "Balance"
    ? "That is the intraday and 1–2 day trade inside value."
    : `That is the intraday retest. A 1–2 day hold needs the close to stay ${side === "sell" ? "under" : "over"} ${rupee(entry)}.`;
  const weekText = side === "sell"
    ? `The week stays a sell while price is under ${rupee(week)}.`
    : `The week stays a buy while price is over ${rupee(week)}.`;
  if (signal === "Watch") return `Watch. ${watchReason(side, oi, rsiValue)} ${trade} ${span} ${weekText}`;
  const rsiText = rsiValue === null ? "RSI is unavailable" : `RSI is ${rsiValue}`;
  const oiText = oi === "Missing" ? "futures open interest is missing" : `futures are ${oi.toLowerCase()}`;
  return `${signal}. ${rsiText}, and ${oiText}. ${trade} ${span} ${weekText}`;
}

export function decideSignal(source: SignalSource): SignalRow | null {
  const side = profileSide(source.row);
  if (!side) return null;
  const oi = oiSide(source.oi);
  const momentum = rsiSide(source.rsi);
  const confirmed = side === "sell"
    ? oi === "sell" && momentum === "sell"
    : oi === "buy" && momentum === "buy";
  const signal: SignalName = confirmed ? (side === "sell" ? "Sell" : "Buy") : "Watch";
  const { entry, book, week } = levels(source.row, side);
  return {
    symbol: source.row.symbol,
    name: source.row.name,
    sector: source.row.sector,
    signal,
    last: source.row.last,
    rsi: source.rsi,
    oi: source.oi,
    entry,
    book,
    week,
    sessionDate: source.row.sessionDate,
    check: checkOf(signal, side, source.row, source.oi, source.rsi, entry, book, week),
  };
}

function listed(report: ProfileReport): ProfileRow[] {
  return [...report.lower, ...report.below, ...report.higher, ...report.above];
}

export function signalRows(report: ProfileReport, futures: FuturesLatest[], rsiBySymbol: Map<string, number | null>): { buys: SignalRow[]; sells: SignalRow[]; watches: SignalRow[] } {
  const oi = new Map(futures.map((row) => [row.symbol, row.reading]));
  const ranked = listed(report).slice().sort((a, b) => b.extensionPercent - a.extensionPercent || a.symbol.localeCompare(b.symbol));
  const rows = ranked
    .map((row) => decideSignal({ row, oi: oi.get(row.symbol) ?? "Missing", rsi: rsiBySymbol.get(row.symbol) ?? null }))
    .filter((row): row is SignalRow => row !== null);
  return {
    buys: rows.filter((row) => row.signal === "Buy"),
    sells: rows.filter((row) => row.signal === "Sell"),
    watches: rows.filter((row) => row.signal === "Watch"),
  };
}

async function loadRsi(symbol: string): Promise<number | null> {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}.NS?interval=1d&range=6mo&includePrePost=false`;
  try {
    const response = await fetch(url, {
      headers: { "user-agent": USER_AGENT, accept: "application/json" },
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) return null;
    const body = await response.json() as { chart?: { result?: Array<{ indicators?: { quote?: Array<{ close?: Array<number | null> }> } }> } };
    const closes = body.chart?.result?.[0]?.indicators?.quote?.[0]?.close?.filter((value): value is number => typeof value === "number" && value > 0) ?? [];
    return rsi(closes, 14);
  } catch {
    return null;
  }
}

async function mapPool<T, R>(items: T[], limit: number, run: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let cursor = 0;
  async function worker(): Promise<void> {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      out[index] = await run(items[index]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()));
  return out;
}

export async function signalReport(profile: ProfileReport, futures: FuturesLatest[]): Promise<SignalReport | SignalFailure> {
  try {
    if (!profile.ready) return { ok: false, error: "The market profile is not ready, so the signal has no value area." };
    const symbols = [...new Set(listed(profile).map((row) => row.symbol))];
    const loaded = await mapPool(symbols, POOL, async (symbol) => [symbol, await loadRsi(symbol)] as const);
    const rsiBySymbol = new Map(loaded);
    const rows = signalRows(profile, futures, rsiBySymbol);
    return {
      ok: true,
      ready: true,
      ruleVersion: SIGNAL_RULE,
      sessionDate: profile.sessionDate,
      sessionLabel: profile.sessionLabel,
      builtAt: new Date().toISOString(),
      buys: rows.buys,
      sells: rows.sells,
      watches: rows.watches,
      note: "Buy or Sell needs the profile, the latest futures open interest, and RSI(14) on the same side. New shorts with RSI under 48, and not under 30, confirms a sell. New longs with RSI over 52, and not over 70, confirms a buy. A relocated value that closed inside it is sold at the value high and booked at the value low, or bought at the value low and booked at the value high. A close still outside value is acted on a retest of that edge, and booked one value-width past the close. RSI under 30 or over 70, or open interest that does not confirm, is a Watch at the same prices. The week level is yesterday's value: under it the sell remains, over it the buy remains. These labels are a research brief, not an order.",
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "The signal did not load.";
    return { ok: false, error: message };
  }
}
