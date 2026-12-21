// Sharp fall scan for the NSE F&O book.
// A hit is a fast drop on 5-minute cash bars that is still sitting near the session low.
// It is a research label, not an order.

import { fnoBook } from "./morning.ts";

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export const SHARP_FALL_RULE = 1;
export const SHARP_FALL_MIN_BARS = 8;
export const SHARP_FALL_WINDOW = 12;
export const SHARP_FALL_MIN_DROP = 0.025;
export const SHARP_FALL_MAX_LOCATION = 0.25;
export const SHARP_FALL_MAX_BOUNCE = 0.008;

export type SharpBar = {
  time: number;
  high: number;
  low: number;
  close: number;
};

export type SharpFall = {
  dropPercent: number;
  fromHighPercent: number;
  bouncePercent: number;
  location: number;
  minutes: number;
  high: number;
  low: number;
  sessionHigh: number;
  sessionLow: number;
  last: number;
  highTime: number;
  lowTime: number;
};

export type SharpFallRow = SharpFall & {
  symbol: string;
  name: string;
  sector: string;
  previousClose: number | null;
  dayChangePercent: number | null;
  detail: string;
};

export type SharpFallReport = {
  ok: true;
  ready: true;
  ruleVersion: number;
  builtAt: string;
  asOf: string | null;
  scanned: number;
  missed: number;
  rows: SharpFallRow[];
  note: string;
};

export type SharpFallFailure = { ok: false; error: string };

function round(value: number, digits = 2): number {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}

function istStamp(unixSeconds: number): string {
  const date = new Date(unixSeconds * 1000);
  const day = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date);
  const time = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(date);
  return `${day}, ${time} IST`;
}

function istDate(unixSeconds: number): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(unixSeconds * 1000));
}

export function findSharpFall(bars: SharpBar[]): SharpFall | null {
  if (bars.length < SHARP_FALL_MIN_BARS) return null;
  let best: { drop: number; high: number; low: number; highIndex: number; lowIndex: number } | null = null;
  for (let start = 0; start < bars.length; start += 1) {
    let high = bars[start].high;
    let highIndex = start;
    const end = Math.min(bars.length - 1, start + SHARP_FALL_WINDOW);
    for (let index = start; index <= end; index += 1) {
      const bar = bars[index];
      if (!(bar.high > 0) || !(bar.low > 0)) continue;
      if (index > highIndex && bar.high > high) {
        high = bar.high;
        highIndex = index;
      }
      if (index < highIndex || !(high > 0)) continue;
      const drop = bar.low / high - 1;
      if (!best || drop < best.drop) {
        best = { drop, high, low: bar.low, highIndex, lowIndex: index };
      }
    }
  }
  if (!best || best.drop > -SHARP_FALL_MIN_DROP) return null;
  const sessionHigh = Math.max(...bars.map((bar) => bar.high));
  const sessionLow = Math.min(...bars.map((bar) => bar.low));
  const last = bars[bars.length - 1].close;
  const span = sessionHigh - sessionLow;
  if (!(sessionHigh > 0) || !(sessionLow > 0) || !(span > 0) || !(last > 0)) return null;
  const location = (last - sessionLow) / span;
  const bounce = last / sessionLow - 1;
  if (location > SHARP_FALL_MAX_LOCATION || bounce > SHARP_FALL_MAX_BOUNCE) return null;
  const steps = Math.max(0, best.lowIndex - best.highIndex);
  return {
    dropPercent: round(best.drop * 100),
    fromHighPercent: round((last / sessionHigh - 1) * 100),
    bouncePercent: round(bounce * 100),
    location: round(location, 3),
    minutes: Math.max(5, steps * 5),
    high: round(best.high),
    low: round(best.low),
    sessionHigh: round(sessionHigh),
    sessionLow: round(sessionLow),
    last: round(last),
    highTime: bars[best.highIndex].time,
    lowTime: bars[best.lowIndex].time,
  };
}

async function sessionBars(symbol: string): Promise<{ bars: SharpBar[]; previousClose: number | null } | null> {
  const url =
    "https://query1.finance.yahoo.com/v8/finance/chart/" +
    encodeURIComponent(`${symbol}.NS`) +
    "?interval=5m&range=1d&includePrePost=false";
  const response = await fetch(url, {
    headers: { "user-agent": USER_AGENT, accept: "application/json" },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) return null;
  const body = (await response.json()) as {
    chart?: {
      result?: Array<{
        meta?: { chartPreviousClose?: number; previousClose?: number };
        timestamp?: number[];
        indicators?: { quote?: Array<Record<string, Array<number | null>>> };
      }>;
    };
  };
  const result = body.chart?.result?.[0];
  const times = result?.timestamp;
  const quote = result?.indicators?.quote?.[0];
  if (!times || !quote) return null;
  const parsed: SharpBar[] = [];
  for (let index = 0; index < times.length; index += 1) {
    const high = quote.high?.[index];
    const low = quote.low?.[index];
    const close = quote.close?.[index];
    if (typeof high !== "number" || typeof low !== "number" || typeof close !== "number") continue;
    if (!(high > 0) || !(low > 0) || !(close > 0)) continue;
    parsed.push({ time: times[index], high, low, close });
  }
  if (parsed.length === 0) return null;
  const lastDate = istDate(parsed[parsed.length - 1].time);
  const bars = parsed.filter((bar) => istDate(bar.time) === lastDate);
  const previous = result?.meta?.chartPreviousClose ?? result?.meta?.previousClose;
  return {
    bars,
    previousClose: typeof previous === "number" && previous > 0 ? previous : null,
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

export async function sharpFallReport(): Promise<SharpFallReport | SharpFallFailure> {
  try {
    const book = fnoBook();
    const rows: SharpFallRow[] = [];
    let missed = 0;
    let latest = 0;
    await pool(book, 8, async (name) => {
      try {
        const session = await sessionBars(name.symbol);
        if (!session || session.bars.length < SHARP_FALL_MIN_BARS) {
          missed += 1;
          return;
        }
        const lastBar = session.bars[session.bars.length - 1];
        if (lastBar.time > latest) latest = lastBar.time;
        const fall = findSharpFall(session.bars);
        if (!fall) return;
        const dayChangePercent =
          session.previousClose !== null ? round((fall.last / session.previousClose - 1) * 100) : null;
        rows.push({
          ...fall,
          symbol: name.symbol,
          name: name.match,
          sector: name.sector,
          previousClose: session.previousClose === null ? null : round(session.previousClose),
          dayChangePercent,
          detail: `Fell ${Math.abs(fall.dropPercent).toFixed(2)}% from ${fall.high.toLocaleString("en-IN")} to ${fall.low.toLocaleString("en-IN")} in ${fall.minutes} minutes. Last ${fall.last.toLocaleString("en-IN")} is ${fall.bouncePercent.toFixed(2)}% above the session low.`,
        });
      } catch {
        missed += 1;
      }
    });
    if (missed === book.length) return { ok: false, error: "No 5-minute charts came back for the F&O book." };
    rows.sort((a, b) => a.dropPercent - b.dropPercent || a.symbol.localeCompare(b.symbol));
    return {
      ok: true,
      ready: true,
      ruleVersion: SHARP_FALL_RULE,
      builtAt: new Date().toISOString(),
      asOf: latest > 0 ? istStamp(latest) : null,
      scanned: book.length,
      missed,
      rows,
      note: "A sharp fall needs a drop of at least 2.5% from a 5-minute high to a later low, finished within 60 minutes. The last price must still be in the bottom quarter of the session range and no more than 0.8% above the session low. The list is ranked by the size of that drop. Quotes can be delayed. This is a research label, not an order.",
    };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "The sharp-fall scan failed." };
  }
}
