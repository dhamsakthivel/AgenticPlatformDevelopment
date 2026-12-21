// Premarket entry from the first confirming 15-minute candle after the open.
// The 09:15 candle is never an entry. A sell uses the first later red close.
// A buy uses the first later green close.

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36";
const OPEN_MINUTE = 9 * 60 + 15;
const SLOT_MINUTES = 15;
const CACHE_MS = 60_000;

export type FiveBar = {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
};

export type CandleEntry = {
  entry: number | null;
  entryCandle: string | null;
  entryState: "ready" | "opening" | "waiting" | "unavailable";
  entryLabel: string;
};

type Side = "Buy" | "Sell";

type Bucket = {
  index: number;
  open: number;
  close: number;
};

const cache = new Map<string, { at: number; value: CandleEntry }>();

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

function istMinutes(unixSeconds: number): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(unixSeconds * 1000));
  const hour = Number(parts.find((part) => part.type === "hour")?.value ?? "0");
  const minute = Number(parts.find((part) => part.type === "minute")?.value ?? "0");
  return hour * 60 + minute;
}

function istDate(unixSeconds: number): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(unixSeconds * 1000));
}

function clock(index: number): string {
  const minute = OPEN_MINUTE + index * SLOT_MINUTES;
  const hour = Math.floor(minute / 60);
  const rest = minute % 60;
  return `${String(hour).padStart(2, "0")}:${String(rest).padStart(2, "0")} IST`;
}

function buckets(bars: FiveBar[]): Bucket[] {
  const grouped = new Map<number, FiveBar[]>();
  for (const bar of [...bars].sort((a, b) => a.time - b.time)) {
    if (!(bar.open > 0) || !(bar.close > 0)) continue;
    const minute = istMinutes(bar.time);
    if (minute < OPEN_MINUTE || minute >= 15 * 60 + 30) continue;
    const index = Math.floor((minute - OPEN_MINUTE) / SLOT_MINUTES);
    const list = grouped.get(index) ?? [];
    list.push(bar);
    grouped.set(index, list);
  }
  return [...grouped.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([index, list]) => ({
      index,
      open: list[0].open,
      close: list[list.length - 1].close,
    }));
}

export function candleEntry(bars: FiveBar[], side: Side): CandleEntry {
  const formed = buckets(bars);
  const complete = formed.filter((bucket) => formed.some((later) => later.index > bucket.index));
  const afterOpen = complete.filter((bucket) => bucket.index > 0);
  if (afterOpen.length === 0) {
    return {
      entry: null,
      entryCandle: null,
      entryState: "opening",
      entryLabel: "After the 09:15 candle",
    };
  }
  const match = afterOpen.find((bucket) => (side === "Sell" ? bucket.close < bucket.open : bucket.close > bucket.open));
  if (!match) {
    return {
      entry: null,
      entryCandle: null,
      entryState: "waiting",
      entryLabel: side === "Sell" ? "No red candle yet" : "No green candle yet",
    };
  }
  return {
    entry: round(match.close),
    entryCandle: clock(match.index),
    entryState: "ready",
    entryLabel: `${clock(match.index)} · ${side === "Sell" ? "red" : "green"} close`,
  };
}

function unavailable(): CandleEntry {
  return {
    entry: null,
    entryCandle: null,
    entryState: "unavailable",
    entryLabel: "Chart unavailable",
  };
}

async function sessionBars(symbol: string, sessionDate: string): Promise<FiveBar[] | null> {
  const url =
    "https://query1.finance.yahoo.com/v8/finance/chart/" +
    encodeURIComponent(`${symbol}.NS`) +
    `?interval=5m&range=5d&includePrePost=false`;
  const response = await fetch(url, {
    headers: { "user-agent": USER_AGENT, accept: "application/json" },
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) return null;
  const body = (await response.json()) as {
    chart?: {
      result?: Array<{
        timestamp?: number[];
        indicators?: { quote?: Array<Record<string, Array<number | null>>> };
      }>;
    };
  };
  const result = body.chart?.result?.[0];
  const times = result?.timestamp;
  const quote = result?.indicators?.quote?.[0];
  if (!times || !quote) return null;
  const bars: FiveBar[] = [];
  for (let index = 0; index < times.length; index += 1) {
    const open = quote.open?.[index];
    const high = quote.high?.[index];
    const low = quote.low?.[index];
    const close = quote.close?.[index];
    if (typeof open !== "number" || typeof high !== "number" || typeof low !== "number" || typeof close !== "number") continue;
    if (istDate(times[index]) !== sessionDate) continue;
    bars.push({ time: times[index], open, high, low, close });
  }
  return bars;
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

type NamedSide = { symbol: string; side: Side };

export async function entriesFor(rows: NamedSide[], sessionDate: string): Promise<Map<string, CandleEntry>> {
  const out = new Map<string, CandleEntry>();
  await pool(rows, 4, async (row) => {
    const key = `${sessionDate}:${row.side}:${row.symbol}`;
    const saved = cache.get(key);
    if (saved && Date.now() - saved.at < CACHE_MS) {
      out.set(row.symbol, saved.value);
      return;
    }
    try {
      const bars = await sessionBars(row.symbol, sessionDate);
      const value = bars && bars.length > 0 ? candleEntry(bars, row.side) : unavailable();
      cache.set(key, { at: Date.now(), value });
      out.set(row.symbol, value);
    } catch {
      out.set(row.symbol, unavailable());
    }
  });
  return out;
}

type EntryRow = { symbol: string };

export async function attachPremarketEntries<T extends { sessionDate?: string; buys?: EntryRow[]; sells?: EntryRow[] }>(
  scan: T,
): Promise<T> {
  if (!scan.sessionDate || !scan.buys || !scan.sells) return scan;
  const found = await entriesFor(
    [
      ...scan.buys.map((row) => ({ symbol: row.symbol, side: "Buy" as const })),
      ...scan.sells.map((row) => ({ symbol: row.symbol, side: "Sell" as const })),
    ],
    scan.sessionDate,
  );
  const fill = (row: EntryRow, side: Side) => ({
    ...row,
    ...(found.get(row.symbol) ?? (side === "Sell"
      ? { entry: null, entryCandle: null, entryState: "waiting" as const, entryLabel: "No red candle yet" }
      : { entry: null, entryCandle: null, entryState: "waiting" as const, entryLabel: "No green candle yet" })),
  });
  return {
    ...scan,
    buys: scan.buys.map((row) => fill(row, "Buy")),
    sells: scan.sells.map((row) => fill(row, "Sell")),
  };
}
