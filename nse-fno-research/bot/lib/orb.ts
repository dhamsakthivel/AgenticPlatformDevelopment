// Opening-range break for the NSE F&O book.
// The range is the 09:15 IST five-minute bar. The 09:20 bar is the break, and it is complete at 09:25.
// The desk reads it at 09:26 IST. A match needs that break on at least twice the usual 09:20 volume.
// Clearing yesterday's high or low adds score. The labels are a research brief, not an order.

import { fnoBook } from "./morning.ts";

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const IST_MS = (5 * 60 + 30) * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const OPEN_BAR = 9 * 60 + 15;
const BREAK_BAR = 9 * 60 + 20;
const POOL = 10;

export const ORB_RULE = 1;
export const ORB_VOLUME = 2;
export const ORB_PRIOR_DAYS = 5;

export type OrbSide = "Breakout" | "Breakdown";

export type OrbBar = {
  date: string;
  minutes: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
};

export type OrbRow = {
  symbol: string;
  name: string;
  sector: string;
  side: OrbSide;
  last: number;
  orbHigh: number;
  orbLow: number;
  priorHigh: number;
  priorLow: number;
  volumeMultiple: number;
  extensionPercent: number;
  priorBreak: boolean;
  score: number;
  sessionDate: string;
  check: string;
};

export type OrbReport = {
  ok: true;
  ready: true;
  ruleVersion: number;
  sessionDate: string;
  sessionLabel: string;
  builtAt: string;
  scanned: number;
  missed: number;
  breakouts: OrbRow[];
  breakdowns: OrbRow[];
  note: string;
};

export type OrbFailure = { ok: false; error: string };

type DayBars = {
  date: string;
  openBar: OrbBar | null;
  breakBar: OrbBar | null;
  high: number;
  low: number;
};

type NamedBars = { symbol: string; name: string; sector: string; bars: OrbBar[] };

function round(value: number, digits = 2): number {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}

function rupee(value: number): string {
  return `₹${value.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function daysOf(bars: OrbBar[]): DayBars[] {
  const grouped = new Map<string, DayBars>();
  for (const bar of bars) {
    let day = grouped.get(bar.date);
    if (!day) {
      day = { date: bar.date, openBar: null, breakBar: null, high: bar.high, low: bar.low };
      grouped.set(bar.date, day);
    }
    day.high = Math.max(day.high, bar.high);
    day.low = Math.min(day.low, bar.low);
    if (bar.minutes === OPEN_BAR) day.openBar = bar;
    if (bar.minutes === BREAK_BAR) day.breakBar = bar;
  }
  return [...grouped.values()].sort((a, b) => a.date.localeCompare(b.date));
}

function scoreRow(side: OrbSide, volumeMultiple: number, extensionPercent: number, closeThrough: boolean, wickThrough: boolean): number {
  const volumePoints = Math.min(volumeMultiple, 5) * 20;
  const extensionPoints = Math.min(Math.max(extensionPercent, 0), 3) * 10;
  const priorPoints = closeThrough ? 30 : wickThrough ? 20 : 0;
  return round(volumePoints + extensionPoints + priorPoints, 1);
}

export function matchOpeningRange(input: NamedBars): OrbRow | null {
  const days = daysOf(input.bars).filter((day) => day.openBar && day.breakBar);
  if (days.length < ORB_PRIOR_DAYS + 1) return null;
  const today = days[days.length - 1];
  const priorDays = days.slice(0, -1);
  const openBar = today.openBar;
  const breakBar = today.breakBar;
  if (!openBar || !breakBar) return null;
  const range = openBar.high - openBar.low;
  if (!(range > 0) || !(openBar.high > 0) || !(openBar.low > 0)) return null;
  const volumes = priorDays
    .map((day) => day.breakBar?.volume ?? 0)
    .filter((volume) => volume > 0);
  if (volumes.length < ORB_PRIOR_DAYS || !(breakBar.volume > 0)) return null;
  const volumeMultiple = breakBar.volume / median(volumes);
  if (volumeMultiple < ORB_VOLUME) return null;
  const yesterday = priorDays[priorDays.length - 1];
  let side: OrbSide | null = null;
  if (breakBar.close > openBar.high) side = "Breakout";
  else if (breakBar.close < openBar.low) side = "Breakdown";
  if (!side) return null;
  const extensionPercent = side === "Breakout"
    ? (breakBar.close / openBar.high - 1) * 100
    : (openBar.low / breakBar.close - 1) * 100;
  const closeThrough = side === "Breakout" ? breakBar.close > yesterday.high : breakBar.close < yesterday.low;
  const wickThrough = side === "Breakout" ? breakBar.high >= yesterday.high : breakBar.low <= yesterday.low;
  const priorBreak = closeThrough || wickThrough;
  const level = side === "Breakout" ? yesterday.high : yesterday.low;
  const priorText = closeThrough
    ? `The close is through yesterday's ${side === "Breakout" ? "high" : "low"} at ${rupee(round(level))}.`
    : wickThrough
      ? `The bar reached yesterday's ${side === "Breakout" ? "high" : "low"} at ${rupee(round(level))}, and the close is back inside it.`
      : `Yesterday's ${side === "Breakout" ? "high" : "low"} at ${rupee(round(level))} is still beyond this bar.`;
  return {
    symbol: input.symbol,
    name: input.name,
    sector: input.sector,
    side,
    last: round(breakBar.close),
    orbHigh: round(openBar.high),
    orbLow: round(openBar.low),
    priorHigh: round(yesterday.high),
    priorLow: round(yesterday.low),
    volumeMultiple: round(volumeMultiple),
    extensionPercent: round(extensionPercent),
    priorBreak,
    score: scoreRow(side, volumeMultiple, extensionPercent, closeThrough, wickThrough),
    sessionDate: today.date,
    check: `The 09:20 close is ${side === "Breakout" ? "above" : "below"} the 09:15 ${side === "Breakout" ? "high" : "low"}. Volume is ${round(volumeMultiple, 1)}× the usual 09:20 bar. ${priorText}`,
  };
}

export function orbRows(book: NamedBars[]): { breakouts: OrbRow[]; breakdowns: OrbRow[] } {
  const rows = book
    .map((entry) => matchOpeningRange(entry))
    .filter((row): row is OrbRow => row !== null);
  const byScore = (a: OrbRow, b: OrbRow) => b.score - a.score || a.symbol.localeCompare(b.symbol);
  return {
    breakouts: rows.filter((row) => row.side === "Breakout").sort(byScore),
    breakdowns: rows.filter((row) => row.side === "Breakdown").sort(byScore),
  };
}

function istClock(now: Date): { year: number; month: number; day: number; weekday: number; hour: number; minute: number } {
  const ist = new Date(now.getTime() + IST_MS);
  return {
    year: ist.getUTCFullYear(),
    month: ist.getUTCMonth(),
    day: ist.getUTCDate(),
    weekday: ist.getUTCDay(),
    hour: ist.getUTCHours(),
    minute: ist.getUTCMinutes(),
  };
}

function dateKey(year: number, month: number, day: number): string {
  return `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function istDateKey(now = new Date()): string {
  const clock = istClock(now);
  return dateKey(clock.year, clock.month, clock.day);
}

function atOrb(year: number, month: number, day: number): number {
  return Date.UTC(year, month, day, 9, 26, 0) - IST_MS;
}

export function nextOrbAt(now = new Date()): Date {
  const clock = istClock(now);
  let cursor = atOrb(clock.year, clock.month, clock.day);
  if (now.getTime() >= cursor) cursor += DAY_MS;
  for (let step = 0; step < 7; step += 1) {
    const weekday = new Date(cursor + IST_MS).getUTCDay();
    if (weekday !== 0 && weekday !== 6) return new Date(cursor);
    cursor += DAY_MS;
  }
  return new Date(cursor);
}

export function orbDue(now = new Date()): boolean {
  const clock = istClock(now);
  if (clock.weekday === 0 || clock.weekday === 6) return false;
  return now.getTime() >= atOrb(clock.year, clock.month, clock.day);
}

export function orbLabel(when: Date): string {
  const clock = istClock(when);
  return `${clock.day} ${MONTHS[clock.month]} ${clock.year}, 09:26 IST`;
}

export function latestCompleteSession(bars: OrbBar[]): string {
  const open = new Set<string>();
  const broken = new Set<string>();
  for (const bar of bars) {
    if (bar.minutes === OPEN_BAR) open.add(bar.date);
    if (bar.minutes === BREAK_BAR) broken.add(bar.date);
  }
  const dates = [...open].filter((date) => broken.has(date)).sort();
  return dates.at(-1) ?? "";
}

export function sessionLabel(iso: string): string {
  const [year, month, day] = iso.split("-").map(Number);
  if (!year || !month || !day) return iso;
  return `${day} ${MONTHS[month - 1]} ${year}`;
}

function istMinutes(unixSeconds: number): { date: string; minutes: number } {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(unixSeconds * 1000));
  const pick = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? "0");
  const year = pick("year");
  const month = pick("month");
  const day = pick("day");
  return {
    date: `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
    minutes: pick("hour") * 60 + pick("minute"),
  };
}

export function barsFromChart(body: unknown): OrbBar[] | null {
  if (!body || typeof body !== "object") return null;
  const result = (body as { chart?: { result?: unknown[] } }).chart?.result?.[0];
  if (!result || typeof result !== "object") return null;
  const chart = result as {
    timestamp?: number[];
    indicators?: { quote?: { open?: (number | null)[]; high?: (number | null)[]; low?: (number | null)[]; close?: (number | null)[]; volume?: (number | null)[] }[] };
  };
  const times = chart.timestamp;
  const quote = chart.indicators?.quote?.[0];
  if (!times || !quote) return null;
  const bars: OrbBar[] = [];
  for (let index = 0; index < times.length; index += 1) {
    const open = quote.open?.[index];
    const high = quote.high?.[index];
    const low = quote.low?.[index];
    const close = quote.close?.[index];
    const volume = quote.volume?.[index];
    if (open == null || high == null || low == null || close == null || volume == null) continue;
    if (![open, high, low, close, volume].every((value) => typeof value === "number" && Number.isFinite(value))) continue;
    if (!(high >= low) || !(close > 0)) continue;
    const clock = istMinutes(times[index]);
    if (clock.minutes < OPEN_BAR || clock.minutes > 15 * 60 + 25) continue;
    bars.push({ date: clock.date, minutes: clock.minutes, open, high, low, close, volume });
  }
  return bars.length > 0 ? bars : null;
}

async function loadBars(symbol: string): Promise<OrbBar[] | null> {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}.NS?interval=5m&range=1mo&includePrePost=false`;
  try {
    const response = await fetch(url, {
      headers: { "user-agent": USER_AGENT, accept: "application/json" },
      signal: AbortSignal.timeout(25_000),
    });
    if (!response.ok) return null;
    return barsFromChart(await response.json());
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

export async function orbReport(): Promise<OrbReport | OrbFailure> {
  try {
    const book = fnoBook();
    const loaded = await mapPool(book, POOL, async (name) => ({ name, bars: await loadBars(name.symbol) }));
    const ready = loaded.filter((entry) => entry.bars && entry.bars.length > 0);
    if (ready.length < book.length / 2) {
      return { ok: false, error: "The opening-range scan did not return enough intraday prices." };
    }
    const rows = orbRows(ready.map((entry) => ({
      symbol: entry.name.symbol,
      name: entry.name.match,
      sector: entry.name.sector,
      bars: entry.bars ?? [],
    })));
    const sessionDate = ready
      .map((entry) => latestCompleteSession(entry.bars ?? []))
      .sort()
      .at(-1) ?? "";
    return {
      ok: true,
      ready: true,
      ruleVersion: ORB_RULE,
      sessionDate,
      sessionLabel: sessionDate ? sessionLabel(sessionDate) : "No completed open",
      builtAt: new Date().toISOString(),
      scanned: book.length,
      missed: book.length - ready.length,
      breakouts: rows.breakouts,
      breakdowns: rows.breakdowns,
      note: "The opening range is the 09:15–09:20 IST bar. A breakout is a 09:20 close above that high. A breakdown is a 09:20 close below that low. The 09:20 volume has to be at least twice the median 09:20 volume of the prior sessions, which drops a thin poke through the range. Score adds the volume multiple, how far the close is past the range, and 30 points when the close is through yesterday's high on a breakout or yesterday's low on a breakdown. A wick through yesterday's level without a close through it adds 20. The scan runs at 09:26 IST on weekdays, once that bar has closed. These labels are a research brief, not an order.",
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "The opening-range scan did not load.";
    return { ok: false, error: message };
  }
}
