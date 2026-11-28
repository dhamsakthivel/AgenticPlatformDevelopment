// Sector returns and rotation for every name in the NSE F&O book.
// The benchmark is the Nifty 50. A phase is a research label, not an order.

import { fnoBook } from "./morning";

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export const SECTOR_RULE = 1;
const DAY = 1;
const WEEK = 5;
const MONTH = 21;
const QUARTER = 63;
const SMA20 = 20;
const SMA50 = 50;

export type SectorPhase = "Leading" | "Improving" | "Weakening" | "Lagging" | "Unranked";

export type SectorName = {
  symbol: string;
  name: string;
  sector: string;
  close: number;
  day: number | null;
  week: number | null;
  month: number | null;
  quarter: number | null;
  above20: boolean | null;
  above50: boolean | null;
};

export type SectorGroup = {
  sector: string;
  count: number;
  phase: SectorPhase;
  day: number | null;
  week: number | null;
  month: number | null;
  quarter: number | null;
  rsWeek: number | null;
  rsMonth: number | null;
  rsQuarter: number | null;
  above20: number;
  above50: number;
  advances: number;
  declines: number;
  unchanged: number;
};

export type SectorBenchmark = {
  name: string;
  day: number | null;
  week: number | null;
  month: number | null;
  quarter: number | null;
};

export type SectorReport = {
  ok: true;
  ready: true;
  ruleVersion: number;
  builtAt: string;
  asOf: string | null;
  scanned: number;
  missed: number;
  benchmark: SectorBenchmark;
  counts: { leading: number; improving: number; weakening: number; lagging: number };
  sectors: SectorGroup[];
  names: SectorName[];
  note: string;
};

export type SectorFailure = { ok: false; error: string };

type Closes = { closes: number[]; asOf: string; time: number };

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

function istDate(unix: number): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(unix * 1000));
}

function change(closes: number[], sessions: number): number | null {
  const last = closes.length - 1;
  const prior = last - sessions;
  if (prior < 0 || closes[prior] <= 0) return null;
  return round((closes[last] / closes[prior] - 1) * 100);
}

function average(closes: number[], length: number): number | null {
  if (closes.length < length) return null;
  let sum = 0;
  for (let index = closes.length - length; index < closes.length; index += 1) sum += closes[index];
  return sum / length;
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const value = sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  return round(value);
}

function phaseOf(rsWeek: number | null, rsQuarter: number | null): SectorPhase {
  if (rsWeek === null || rsQuarter === null) return "Unranked";
  if (rsQuarter >= 0 && rsWeek >= 0) return "Leading";
  if (rsQuarter >= 0 && rsWeek < 0) return "Weakening";
  if (rsQuarter < 0 && rsWeek >= 0) return "Improving";
  return "Lagging";
}

const PHASE_RANK: Record<SectorPhase, number> = {
  Improving: 0,
  Leading: 1,
  Weakening: 2,
  Lagging: 3,
  Unranked: 4,
};

async function dailyCloses(ticker: string): Promise<Closes | null> {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?interval=1d&range=1y&includePrePost=false`;
  const response = await fetch(url, {
    headers: { "user-agent": USER_AGENT, accept: "application/json" },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) return null;
  const body = await response.json() as {
    chart?: { result?: Array<{ timestamp?: number[]; indicators?: { quote?: Array<{ close?: Array<number | null> }> } }> };
  };
  const result = body.chart?.result?.[0];
  const times = result?.timestamp;
  const quote = result?.indicators?.quote?.[0]?.close;
  if (!times || !quote) return null;
  const closes: number[] = [];
  let time = 0;
  for (let index = 0; index < times.length; index += 1) {
    const close = quote[index];
    if (typeof close !== "number" || !Number.isFinite(close)) continue;
    closes.push(close);
    time = times[index];
  }
  if (closes.length < WEEK + 1 || time <= 0) return null;
  return { closes, asOf: istDate(time), time };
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

function spread(left: number | null, right: number | null): number | null {
  if (left === null || right === null) return null;
  return round(left - right);
}

export async function sectorReport(): Promise<SectorReport | SectorFailure> {
  const book = fnoBook();
  const found = new Map<string, Closes>();
  let nifty: Closes | null = null;
  await pool(book, 8, async (name) => {
    const bars = await dailyCloses(`${name.symbol}.NS`);
    if (bars) found.set(name.symbol, bars);
  });
  nifty = await dailyCloses("^NSEI");

  const names: SectorName[] = [];
  let missed = 0;
  let asOfTime = 0;
  let asOf: string | null = null;
  for (const name of book) {
    const bars = found.get(name.symbol);
    if (!bars) {
      missed += 1;
      continue;
    }
    if (bars.time > asOfTime) {
      asOfTime = bars.time;
      asOf = bars.asOf;
    }
    const close = bars.closes[bars.closes.length - 1];
    const sma20 = average(bars.closes, SMA20);
    const sma50 = average(bars.closes, SMA50);
    names.push({
      symbol: name.symbol,
      name: name.match,
      sector: name.sector,
      close: round(close),
      day: change(bars.closes, DAY),
      week: change(bars.closes, WEEK),
      month: change(bars.closes, MONTH),
      quarter: change(bars.closes, QUARTER),
      above20: sma20 === null ? null : close >= sma20,
      above50: sma50 === null ? null : close >= sma50,
    });
  }
  if (names.length === 0) return { ok: false, error: "The sector book did not return daily closes." };

  const bookMedian = (field: "day" | "week" | "month" | "quarter") => median(names.flatMap((row) => (row[field] === null ? [] : [row[field]])));
  const niftyMove = nifty
    ? { day: change(nifty.closes, DAY), week: change(nifty.closes, WEEK), month: change(nifty.closes, MONTH), quarter: change(nifty.closes, QUARTER) }
    : null;
  const useNifty = niftyMove?.week !== null && niftyMove?.week !== undefined && niftyMove.quarter !== null && niftyMove.quarter !== undefined;
  const benchmark: SectorBenchmark = useNifty && niftyMove
    ? { name: "Nifty 50", ...niftyMove }
    : { name: "Equal-weight F&O book", day: bookMedian("day"), week: bookMedian("week"), month: bookMedian("month"), quarter: bookMedian("quarter") };

  const grouped = new Map<string, SectorName[]>();
  for (const row of names) {
    const list = grouped.get(row.sector) ?? [];
    list.push(row);
    grouped.set(row.sector, list);
  }

  const sectors: SectorGroup[] = [...grouped.entries()].map(([sector, rows]) => {
    const day = median(rows.flatMap((row) => (row.day === null ? [] : [row.day])));
    const week = median(rows.flatMap((row) => (row.week === null ? [] : [row.week])));
    const month = median(rows.flatMap((row) => (row.month === null ? [] : [row.month])));
    const quarter = median(rows.flatMap((row) => (row.quarter === null ? [] : [row.quarter])));
    const rsWeek = spread(week, benchmark.week);
    const rsMonth = spread(month, benchmark.month);
    const rsQuarter = spread(quarter, benchmark.quarter);
    return {
      sector,
      count: rows.length,
      phase: phaseOf(rsWeek, rsQuarter),
      day,
      week,
      month,
      quarter,
      rsWeek,
      rsMonth,
      rsQuarter,
      above20: rows.filter((row) => row.above20 === true).length,
      above50: rows.filter((row) => row.above50 === true).length,
      advances: rows.filter((row) => row.day !== null && row.day > 0).length,
      declines: rows.filter((row) => row.day !== null && row.day < 0).length,
      unchanged: rows.filter((row) => row.day === 0).length,
    };
  });
  sectors.sort((a, b) => PHASE_RANK[a.phase] - PHASE_RANK[b.phase] || (b.rsWeek ?? -999) - (a.rsWeek ?? -999) || a.sector.localeCompare(b.sector));

  const sectorOrder = new Map(sectors.map((sector, index) => [sector.sector, index]));
  names.sort((a, b) => (sectorOrder.get(a.sector) ?? 99) - (sectorOrder.get(b.sector) ?? 99) || (b.week ?? -999) - (a.week ?? -999) || a.symbol.localeCompare(b.symbol));

  const counts = {
    leading: sectors.filter((sector) => sector.phase === "Leading").length,
    improving: sectors.filter((sector) => sector.phase === "Improving").length,
    weakening: sectors.filter((sector) => sector.phase === "Weakening").length,
    lagging: sectors.filter((sector) => sector.phase === "Lagging").length,
  };

  return {
    ok: true,
    ready: true,
    ruleVersion: SECTOR_RULE,
    builtAt: new Date().toISOString(),
    asOf,
    scanned: book.length,
    missed,
    benchmark,
    counts,
    sectors,
    names,
    note: `Each figure is the median cash move of the F&O names in that sector. Day is 1 session, week is 5, month is 21, and quarter is 63. The benchmark is the ${benchmark.name}. Leading is ahead of that benchmark on the quarter and the week. Improving is behind on the quarter and ahead on the week. Weakening is ahead on the quarter and behind on the week. Lagging is behind on both. Above the 20-day or 50-day average means the last close is at or above that average. A one-name sector is that name's own move. These labels are a research brief, not an order. Prices come from Yahoo Finance.`,
  };
}
