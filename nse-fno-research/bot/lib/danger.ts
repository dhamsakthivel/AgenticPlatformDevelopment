// Prior one-day fall bands for the NSE F&O book.
// A name at the ceiling of that band has three intraday levels: the ceiling, halfway, and the floor.
// The labels are a research brief, not an order.

import { fnoBook } from "./morning.ts";

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export const DANGER_RULE = 2;
export const CEILING_POSITION = 0.65;
export const MARKET_FALLS = 12;
const FLOOR_TOUCH = 1.015;
const POOL = 10;

export type CashBar = {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
};

export type DangerState = "At the ceiling" | "Replayed";

export type DangerRow = {
  symbol: string;
  name: string;
  sector: string;
  state: DangerState;
  last: number;
  sessionLow: number;
  ceiling: number;
  halfway: number;
  floor: number;
  positionPercent: number;
  toFloor: number;
  fallDate: string;
  fallKey: string;
  fallPercent: number;
  marketWide: boolean;
  check: string;
};

export type DangerReport = {
  ok: true;
  ready: true;
  ruleVersion: number;
  builtAt: string;
  asOf: string | null;
  scanned: number;
  missed: number;
  rows: DangerRow[];
  note: string;
};

export type DangerFailure = { ok: false; error: string };

type DangerName = { symbol: string; name: string; sector: string };

type Fall = {
  date: string;
  prior: number;
  ceiling: number;
  floor: number;
  fallPercent: number;
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

function rupee(value: number): string {
  return `₹${value.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function fallLabel(iso: string): string {
  const [year, month, day] = iso.split("-").map(Number);
  if (!year || !month || !day) return iso;
  return `${day} ${MONTHS[month - 1]} ${year}`;
}

function qualifyingFalls(bars: CashBar[]): Fall[] {
  const falls: Fall[] = [];
  for (let index = 1; index < bars.length; index += 1) {
    const bar = bars[index];
    const prior = bars[index - 1].close;
    if (!(prior > 0) || !(bar.high >= bar.low) || !(bar.low > 0)) continue;
    const change = bar.close / prior - 1;
    const depth = (prior - bar.low) / prior;
    const span = bar.high - bar.low;
    const location = span > 0 ? (bar.close - bar.low) / span : 1;
    const quick = change <= -0.1 || (depth >= 0.12 && location <= 0.35 && change <= -0.06);
    const ceiling = Math.max(bar.high, prior);
    const floor = bar.low;
    if (!quick || !(ceiling > floor) || (ceiling - floor) / ceiling < 0.12) continue;
    falls.push({
      date: bar.date,
      prior,
      ceiling,
      floor,
      fallPercent: round(change * 100),
    });
  }
  return falls;
}

function zoneFor(falls: Fall[], close: number): Fall | null {
  for (let index = falls.length - 1; index >= 0; index -= 1) {
    const fall = falls[index];
    if (close < fall.floor || close > fall.ceiling) continue;
    const position = (close - fall.floor) / (fall.ceiling - fall.floor);
    if (position >= CEILING_POSITION) return fall;
  }
  return null;
}

function checkLine(state: DangerState, fall: Fall, sessionLow: number): string {
  const when = fallLabel(fall.date);
  if (state === "Replayed") {
    const through = sessionLow < fall.floor ? "through the floor" : "to the floor";
    return `The last session traded to ${rupee(round(sessionLow))}, ${through} of the ${when} fall. That fall ran from ${rupee(round(fall.ceiling))} to ${rupee(round(fall.floor))}.`;
  }
  return `A print under ${rupee(round(fall.ceiling))} is back inside the ${when} fall. Halfway is ${rupee(round((fall.ceiling + fall.floor) / 2))}. The floor is ${rupee(round(fall.floor))}.`;
}

function rowFrom(name: DangerName, state: DangerState, last: CashBar, fall: Fall, marketWide: boolean): DangerRow {
  const halfway = (fall.ceiling + fall.floor) / 2;
  const position = (last.close - fall.floor) / (fall.ceiling - fall.floor);
  return {
    symbol: name.symbol,
    name: name.name,
    sector: name.sector,
    state,
    last: round(last.close),
    sessionLow: round(last.low),
    ceiling: round(fall.ceiling),
    halfway: round(halfway),
    floor: round(fall.floor),
    positionPercent: round(Math.min(100, Math.max(0, position * 100))),
    toFloor: round((fall.floor / last.close - 1) * 100),
    fallDate: fallLabel(fall.date),
    fallKey: fall.date,
    fallPercent: fall.fallPercent,
    marketWide,
    check: checkLine(state, fall, last.low),
  };
}

export function dangerRows(book: { name: DangerName; bars: CashBar[] }[]): DangerRow[] {
  const counted = new Map<string, number>();
  const prepared = book.map((entry) => {
    const falls = qualifyingFalls(entry.bars);
    const seen = new Set<string>();
    for (const fall of falls) {
      if (seen.has(fall.date)) continue;
      seen.add(fall.date);
      counted.set(fall.date, (counted.get(fall.date) ?? 0) + 1);
    }
    return { ...entry, falls };
  });
  const rows: DangerRow[] = [];
  for (const entry of prepared) {
    const bars = entry.bars;
    if (bars.length < 2) continue;
    const last = bars[bars.length - 1];
    const previous = bars[bars.length - 2];
    const beforePrevious = entry.falls.filter((fall) => fall.date < previous.date);
    const beforeLast = entry.falls.filter((fall) => fall.date < last.date);
    const replay = zoneFor(beforePrevious, previous.close);
    const reached = replay !== null && last.low <= replay.floor * FLOOR_TOUCH;
    const live = zoneFor(beforeLast, last.close);
    const fall = reached && replay ? replay : live;
    if (!fall) continue;
    const state: DangerState = reached && replay ? "Replayed" : "At the ceiling";
    const marketWide = (counted.get(fall.date) ?? 0) >= MARKET_FALLS;
    rows.push(rowFrom(entry.name, state, last, fall, marketWide));
  }
  rows.sort((a, b) => {
    if (a.state !== b.state) return a.state === "At the ceiling" ? -1 : 1;
    if (a.marketWide !== b.marketWide) return a.marketWide ? 1 : -1;
    if (a.state === "At the ceiling") return b.positionPercent - a.positionPercent || a.symbol.localeCompare(b.symbol);
    return a.toFloor - b.toFloor || a.symbol.localeCompare(b.symbol);
  });
  return rows;
}

function istDate(unixSeconds: number): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(unixSeconds * 1000));
}

function finite(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function barsFromChart(body: unknown): CashBar[] | null {
  if (!body || typeof body !== "object") return null;
  const result = (body as { chart?: { result?: unknown[] } }).chart?.result?.[0];
  if (!result || typeof result !== "object") return null;
  const chart = result as {
    timestamp?: number[];
    meta?: { regularMarketPrice?: unknown };
    indicators?: { quote?: { open?: (number | null)[]; high?: (number | null)[]; low?: (number | null)[]; close?: (number | null)[] }[] };
  };
  const times = chart.timestamp;
  const quote = chart.indicators?.quote?.[0];
  if (!times || !quote) return null;
  const bars: CashBar[] = [];
  for (let index = 0; index < times.length; index += 1) {
    const open = finite(quote.open?.[index]);
    const high = finite(quote.high?.[index]);
    const low = finite(quote.low?.[index]);
    let close = finite(quote.close?.[index]);
    if (close === null && index === times.length - 1) close = finite(chart.meta?.regularMarketPrice);
    if (open === null || high === null || low === null || close === null) continue;
    if (!(high >= low) || !(close > 0)) continue;
    bars.push({ date: istDate(times[index]), open, high, low, close });
  }
  return bars.length > 1 ? bars : null;
}

async function loadBars(symbol: string): Promise<CashBar[] | null> {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}.NS?interval=1d&range=5y&includePrePost=false`;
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
  const workers = Math.min(limit, items.length);
  await Promise.all(Array.from({ length: workers }, () => worker()));
  return out;
}

export async function dangerReport(): Promise<DangerReport | DangerFailure> {
  try {
    const book = fnoBook();
    const loaded = await mapPool(book, POOL, async (name) => ({ name, bars: await loadBars(name.symbol) }));
    const ready: { name: (typeof book)[number]; bars: CashBar[] }[] = [];
    for (const entry of loaded) {
      if (entry.bars) ready.push({ name: entry.name, bars: entry.bars });
    }
    if (ready.length < book.length / 2) {
      return { ok: false, error: "The danger-zone book did not return enough daily history." };
    }
    let latest = "";
    for (const entry of ready) {
      const date = entry.bars[entry.bars.length - 1]?.date ?? "";
      if (date > latest) latest = date;
    }
    return {
      ok: true,
      ready: true,
      ruleVersion: DANGER_RULE,
      builtAt: new Date().toISOString(),
      asOf: latest ? fallLabel(latest) : null,
      scanned: book.length,
      missed: book.length - ready.length,
      rows: dangerRows(ready.map((entry) => ({
        name: { symbol: entry.name.symbol, name: entry.name.match, sector: entry.name.sector },
        bars: entry.bars,
      }))),
      note: "A danger zone is an older session that closed down at least 10%, or that traded at least 12% under the prior close and finished near that low, when the high-to-low band was at least 12% wide. At the ceiling means the last close is at least 65% of the way from the floor back to the top of that band. While the session is open, check the ceiling, the halfway price, and the floor. Replayed means the last session traded down to that floor. A market-wide date is one where at least 12 F&O names had that kind of fall. These levels are a research reference, not an order.",
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "The danger-zone book did not load.";
    return { ok: false, error: message };
  }
}
