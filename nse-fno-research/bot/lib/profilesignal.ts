// Profile signal for the NSE F&O book.
// Yesterday's volume profile sets the shelf: point of control, value high, and value low.
// A Sell is a close still under yesterday's value low. A Buy is the mirror.
// Entry is a tag back to that edge. Book is one value-area width beyond it.
// These labels are a research brief, not an order.

import { fnoBook } from "./morning.ts";

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export const PROFILE_SIGNAL_RULE = 1;
const MIN_PRIOR_BARS = 20;
const MIN_TODAY_BARS = 4;
const VALUE_SHARE = 0.7;
const MIN_EXTENSION = 0.004;

export type ProfileBar = {
  time: number;
  high: number;
  low: number;
  close: number;
  volume: number;
};

export type ProfileShelf = {
  poc: number;
  vah: number;
  val: number;
};

export type ProfileSignalName = "Buy" | "Sell";

export type ProfileBreak = {
  signal: ProfileSignalName;
  last: number;
  entry: number;
  book: number;
  poc: number;
  vah: number;
  val: number;
  extensionPercent: number;
  throughBook: boolean;
};

export type ProfileSignalRow = ProfileBreak & {
  symbol: string;
  name: string;
  sector: string;
  priorDate: string;
  check: string;
};

export type ProfileSignalReport = {
  ok: true;
  ready: true;
  ruleVersion: number;
  builtAt: string;
  asOf: string | null;
  scanned: number;
  missed: number;
  sells: ProfileSignalRow[];
  buys: ProfileSignalRow[];
  note: string;
};

export type ProfileSignalFailure = { ok: false; error: string };

function round(value: number, digits = 2): number {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}

function rupee(value: number): string {
  return `₹${value.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

function rowStep(mid: number): number {
  if (mid < 100) return 0.5;
  if (mid < 500) return 1;
  if (mid < 2000) return 2;
  if (mid < 10000) return 10;
  return 50;
}

function istDate(unixSeconds: number): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(unixSeconds * 1000));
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

export function volumeShelf(bars: ProfileBar[]): ProfileShelf | null {
  if (bars.length < MIN_PRIOR_BARS) return null;
  const high = Math.max(...bars.map((bar) => bar.high));
  const low = Math.min(...bars.map((bar) => bar.low));
  if (!(high > 0) || !(low > 0)) return null;
  const step = rowStep((high + low) / 2);
  const cells = new Map<number, number>();
  for (const bar of bars) {
    if (!(bar.high > 0) || !(bar.low > 0) || !(bar.volume >= 0)) continue;
    const lowKey = Math.round(bar.low / step);
    const highKey = Math.max(lowKey, Math.round(bar.high / step));
    const share = bar.volume / (highKey - lowKey + 1);
    for (let key = lowKey; key <= highKey; key += 1) {
      cells.set(key, (cells.get(key) ?? 0) + share);
    }
  }
  const rows = [...cells.entries()].sort((a, b) => a[0] - b[0]);
  if (rows.length === 0) return null;
  const total = rows.reduce((sum, row) => sum + row[1], 0);
  if (!(total > 0)) return null;
  let pocIndex = 0;
  for (let index = 1; index < rows.length; index += 1) {
    if (rows[index][1] > rows[pocIndex][1]) pocIndex = index;
  }
  let lowIndex = pocIndex;
  let highIndex = pocIndex;
  let covered = rows[pocIndex][1];
  const target = total * VALUE_SHARE;
  while (covered < target && (lowIndex > 0 || highIndex < rows.length - 1)) {
    const up = highIndex < rows.length - 1 ? rows[highIndex + 1][1] : -1;
    const down = lowIndex > 0 ? rows[lowIndex - 1][1] : -1;
    if (up < 0 && down < 0) break;
    if (up >= down) {
      highIndex += 1;
      covered += rows[highIndex][1];
    } else {
      lowIndex -= 1;
      covered += rows[lowIndex][1];
    }
  }
  return {
    poc: round(rows[pocIndex][0] * step),
    vah: round(rows[highIndex][0] * step),
    val: round(rows[lowIndex][0] * step),
  };
}

export function profileBreak(prior: ProfileBar[], today: ProfileBar[]): ProfileBreak | null {
  if (today.length < MIN_TODAY_BARS) return null;
  const shelf = volumeShelf(prior);
  if (!shelf || !(shelf.vah > shelf.val)) return null;
  const last = today[today.length - 1].close;
  if (!(last > 0)) return null;
  const width = shelf.vah - shelf.val;
  const todayHigh = Math.max(...today.map((bar) => bar.high));
  const todayLow = Math.min(...today.map((bar) => bar.low));
  if (last < shelf.val) {
    if (!(todayHigh >= shelf.val)) return null;
    const extension = (shelf.val - last) / shelf.val;
    if (extension < MIN_EXTENSION) return null;
    const book = round(shelf.val - width);
    return {
      signal: "Sell",
      last: round(last),
      entry: shelf.val,
      book,
      poc: shelf.poc,
      vah: shelf.vah,
      val: shelf.val,
      extensionPercent: round(extension * 100),
      throughBook: last <= book,
    };
  }
  if (last > shelf.vah) {
    if (!(todayLow <= shelf.vah)) return null;
    const extension = (last - shelf.vah) / shelf.vah;
    if (extension < MIN_EXTENSION) return null;
    const book = round(shelf.vah + width);
    return {
      signal: "Buy",
      last: round(last),
      entry: shelf.vah,
      book,
      poc: shelf.poc,
      vah: shelf.vah,
      val: shelf.val,
      extensionPercent: round(extension * 100),
      throughBook: last >= book,
    };
  }
  return null;
}

function checkOf(row: ProfileBreak, priorDate: string): string {
  const shelf = `${priorDate} value ${rupee(row.val)} to ${rupee(row.vah)}, point of control ${rupee(row.poc)}`;
  if (row.signal === "Sell") {
    const move = row.throughBook
      ? `Last ${rupee(row.last)} is already through the book.`
      : `Last ${rupee(row.last)} is still under the shelf.`;
    return `Sell. ${shelf}. ${move} Sell a tag of ${rupee(row.entry)} and book ${rupee(row.book)}. The read fails if price closes back through ${rupee(row.poc)}.`;
  }
  const move = row.throughBook
    ? `Last ${rupee(row.last)} is already through the book.`
    : `Last ${rupee(row.last)} is still over the shelf.`;
  return `Buy. ${shelf}. ${move} Buy a tag of ${rupee(row.entry)} and book ${rupee(row.book)}. The read fails if price closes back through ${rupee(row.poc)}.`;
}

async function sessionBars(symbol: string): Promise<Map<string, ProfileBar[]> | null> {
  const url =
    "https://query1.finance.yahoo.com/v8/finance/chart/" +
    encodeURIComponent(`${symbol}.NS`) +
    "?interval=5m&range=5d&includePrePost=false";
  const response = await fetch(url, {
    headers: { "user-agent": USER_AGENT, accept: "application/json" },
    signal: AbortSignal.timeout(20_000),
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
  const byDate = new Map<string, ProfileBar[]>();
  for (let index = 0; index < times.length; index += 1) {
    const high = quote.high?.[index];
    const low = quote.low?.[index];
    const close = quote.close?.[index];
    const volume = quote.volume?.[index];
    if (typeof high !== "number" || typeof low !== "number" || typeof close !== "number" || typeof volume !== "number") continue;
    if (!(high > 0) || !(low > 0) || !(close > 0)) continue;
    const date = istDate(times[index]);
    const list = byDate.get(date) ?? [];
    list.push({ time: times[index], high, low, close, volume });
    byDate.set(date, list);
  }
  return byDate.size > 0 ? byDate : null;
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

export async function profileSignalReport(): Promise<ProfileSignalReport | ProfileSignalFailure> {
  try {
    const book = fnoBook();
    const sells: ProfileSignalRow[] = [];
    const buys: ProfileSignalRow[] = [];
    let missed = 0;
    let latest = 0;
    await pool(book, 8, async (name) => {
      try {
        const sessions = await sessionBars(name.symbol);
        if (!sessions) {
          missed += 1;
          return;
        }
        const dates = [...sessions.keys()].sort();
        if (dates.length < 2) {
          missed += 1;
          return;
        }
        const todayDate = dates[dates.length - 1];
        const priorDate = dates[dates.length - 2];
        const today = sessions.get(todayDate) ?? [];
        const prior = sessions.get(priorDate) ?? [];
        const lastBar = today[today.length - 1];
        if (lastBar && lastBar.time > latest) latest = lastBar.time;
        const broken = profileBreak(prior, today);
        if (!broken) return;
        const row: ProfileSignalRow = {
          ...broken,
          symbol: name.symbol,
          name: name.match,
          sector: name.sector,
          priorDate,
          check: checkOf(broken, priorDate),
        };
        if (broken.signal === "Sell") sells.push(row);
        else buys.push(row);
      } catch {
        missed += 1;
      }
    });
    if (missed === book.length) return { ok: false, error: "No 5-minute charts came back for the F&O book." };
    const rank = (a: ProfileSignalRow, b: ProfileSignalRow) => b.extensionPercent - a.extensionPercent || a.symbol.localeCompare(b.symbol);
    sells.sort(rank);
    buys.sort(rank);
    return {
      ok: true,
      ready: true,
      ruleVersion: PROFILE_SIGNAL_RULE,
      builtAt: new Date().toISOString(),
      asOf: latest > 0 ? istStamp(latest) : null,
      scanned: book.length,
      missed,
      sells,
      buys,
      note: "The shelf is yesterday's volume profile. The point of control is the price with the most volume. Value is the 70% of volume around it. A Sell needs today's high to have reached yesterday's value low, and the last price to be at least 0.4% under that low. A Buy is the mirror at yesterday's value high. Entry is a tag back to that edge. Book is one value-area width beyond the edge. Quotes can be delayed. This is a research label, not an order.",
    };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "The profile signal failed." };
  }
}
