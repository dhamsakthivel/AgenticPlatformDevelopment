// Nifty 50 and Nifty Bank, in 30-minute steps from 09:15 IST.
// Fell is how far the low went under yesterday's close.
// Regained is how many of those points the last price has taken back.
// Each half-hour is the close-to-close step. These labels are a research brief, not an order.

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const IST_MS = (5 * 60 + 30) * 60 * 1000;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const SESSION_OPEN = 9 * 60 + 15;
const SESSION_END = 15 * 60 + 30;
const BRACKET = 30;

export const STRENGTH_RULE = 1;

export type StrengthBar = {
  date: string;
  minutes: number;
  open: number;
  high: number;
  low: number;
  close: number;
};

export type StrengthSide = "Up" | "Down" | "Flat";

export type StrengthInterval = {
  label: string;
  open: number;
  high: number;
  low: number;
  close: number;
  points: number;
  side: StrengthSide;
};

export type IndexStrength = {
  symbol: string;
  name: string;
  previousClose: number;
  open: number;
  high: number;
  low: number;
  last: number;
  down: number;
  regained: number;
  net: number;
  upPoints: number;
  downPoints: number;
  through: string;
  intervals: StrengthInterval[];
  check: string;
};

export type StrengthReport = {
  ok: true;
  ready: true;
  ruleVersion: number;
  sessionDate: string;
  sessionLabel: string;
  partial: boolean;
  builtAt: string;
  nifty: IndexStrength;
  bank: IndexStrength;
  note: string;
};

export type StrengthFailure = { ok: false; error: string };

const INDEXES = [
  { symbol: "NIFTY", name: "Nifty 50", yahoo: "^NSEI" },
  { symbol: "BANKNIFTY", name: "Nifty Bank", yahoo: "^NSEBANK" },
] as const;

function round(value: number, digits = 2): number {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}

function points(value: number): number {
  return Math.round(value);
}

function pts(value: number): string {
  return `${points(value).toLocaleString("en-IN")} pts`;
}

function istClock(now: Date) {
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

export function sessionLabel(iso: string): string {
  const [year, month, day] = iso.split("-").map(Number);
  if (!year || !month || !day) return iso;
  return `${day} ${MONTHS[month - 1]} ${year}`;
}

function clockLabel(minutes: number): string {
  const hour = Math.floor(minutes / 60);
  const minute = minutes % 60;
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

function rangeLabel(start: number): string {
  const end = Math.min(start + BRACKET, SESSION_END);
  return `${clockLabel(start)}–${clockLabel(end)}`;
}

function sideOf(change: number): StrengthSide {
  if (change > 0) return "Up";
  if (change < 0) return "Down";
  return "Flat";
}

function checkOf(row: Pick<IndexStrength, "down" | "regained" | "net" | "high" | "low" | "upPoints" | "downPoints">): string {
  const place = row.net < 0
    ? `Still ${pts(Math.abs(row.net))} under yesterday.`
    : row.net > 0
      ? `Last is ${pts(row.net)} over yesterday.`
      : "Last is back at yesterday's close.";
  const halves = `Up half-hours total ${pts(row.upPoints)}. Down half-hours total ${pts(row.downPoints)}.`;
  if (row.down === 0) {
    const dip = points(row.high - row.low);
    return `No trade under yesterday's close. From the high it dipped ${pts(dip)} and is ${pts(row.regained)} off the low. ${place} ${halves}`;
  }
  if (row.regained >= row.down && row.net >= 0) {
    return `Fell ${pts(row.down)} under yesterday's close and took it back. ${place} ${halves}`;
  }
  return `Fell ${pts(row.down)} under yesterday's close to the low, and has taken back ${pts(row.regained)}. ${place} ${halves}`;
}

export function indexStrength(symbol: string, name: string, previousClose: number, sessionBars: StrengthBar[]): IndexStrength | null {
  if (!(previousClose > 0) || sessionBars.length === 0) return null;
  const ordered = sessionBars.slice().sort((a, b) => a.minutes - b.minutes);
  const groups = new Map<number, StrengthBar[]>();
  for (const bar of ordered) {
    if (bar.minutes < SESSION_OPEN || bar.minutes >= SESSION_END) continue;
    const index = Math.floor((bar.minutes - SESSION_OPEN) / BRACKET);
    const list = groups.get(index) ?? [];
    list.push(bar);
    groups.set(index, list);
  }
  if (groups.size === 0) return null;
  const intervals: StrengthInterval[] = [];
  let prior = previousClose;
  for (const index of [...groups.keys()].sort((a, b) => a - b)) {
    const bars = groups.get(index) ?? [];
    const open = bars[0].open;
    const high = Math.max(...bars.map((bar) => bar.high));
    const low = Math.min(...bars.map((bar) => bar.low));
    const close = bars[bars.length - 1].close;
    const change = points(close - prior);
    intervals.push({
      label: rangeLabel(SESSION_OPEN + index * BRACKET),
      open: round(open),
      high: round(high),
      low: round(low),
      close: round(close),
      points: change,
      side: sideOf(change),
    });
    prior = close;
  }
  const used = [...groups.values()].flat().sort((a, b) => a.minutes - b.minutes);
  const high = Math.max(...used.map((bar) => bar.high));
  const low = Math.min(...used.map((bar) => bar.low));
  const last = used[used.length - 1].close;
  const down = Math.max(0, points(previousClose - low));
  const regained = Math.max(0, points(last - low));
  const net = points(last - previousClose);
  const row: IndexStrength = {
    symbol,
    name,
    previousClose: round(previousClose),
    open: round(used[0].open),
    high: round(high),
    low: round(low),
    last: round(last),
    down,
    regained,
    net,
    upPoints: intervals.filter((interval) => interval.points > 0).reduce((sum, interval) => sum + interval.points, 0),
    downPoints: intervals.filter((interval) => interval.points < 0).reduce((sum, interval) => sum + Math.abs(interval.points), 0),
    through: clockLabel(Math.min(used[used.length - 1].minutes + 5, SESSION_END)),
    intervals,
    check: "",
  };
  row.check = checkOf(row);
  return row;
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
  return {
    date: `${pick("year")}-${String(pick("month")).padStart(2, "0")}-${String(pick("day")).padStart(2, "0")}`,
    minutes: pick("hour") * 60 + pick("minute"),
  };
}

export function barsFromChart(body: unknown): StrengthBar[] | null {
  if (!body || typeof body !== "object") return null;
  const result = (body as { chart?: { result?: unknown[] } }).chart?.result?.[0];
  if (!result || typeof result !== "object") return null;
  const chart = result as {
    timestamp?: number[];
    indicators?: { quote?: { open?: (number | null)[]; high?: (number | null)[]; low?: (number | null)[]; close?: (number | null)[] }[] };
  };
  const times = chart.timestamp;
  const quote = chart.indicators?.quote?.[0];
  if (!times || !quote) return null;
  const bars: StrengthBar[] = [];
  for (let index = 0; index < times.length; index += 1) {
    const open = quote.open?.[index];
    const high = quote.high?.[index];
    const low = quote.low?.[index];
    const close = quote.close?.[index];
    if (open == null || high == null || low == null || close == null) continue;
    if (![open, high, low, close].every((value) => typeof value === "number" && Number.isFinite(value) && value > 0)) continue;
    if (!(high >= low)) continue;
    const clock = istMinutes(times[index]);
    if (clock.minutes < SESSION_OPEN || clock.minutes >= SESSION_END) continue;
    bars.push({ date: clock.date, minutes: clock.minutes, open, high, low, close });
  }
  return bars.length > 0 ? bars : null;
}

export function strengthFromBars(symbol: string, name: string, bars: StrengthBar[]): { sessionDate: string; row: IndexStrength } | null {
  const dates = [...new Set(bars.map((bar) => bar.date))].sort();
  if (dates.length < 2) return null;
  const sessionDate = dates[dates.length - 1];
  const previousDate = dates[dates.length - 2];
  const previous = bars.filter((bar) => bar.date === previousDate).sort((a, b) => a.minutes - b.minutes);
  const session = bars.filter((bar) => bar.date === sessionDate);
  if (previous.length === 0) return null;
  const row = indexStrength(symbol, name, previous[previous.length - 1].close, session);
  if (!row) return null;
  return { sessionDate, row };
}

async function loadBars(yahoo: string): Promise<StrengthBar[] | null> {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahoo)}?interval=5m&range=5d&includePrePost=false`;
  const response = await fetch(url, {
    headers: { "user-agent": USER_AGENT, accept: "application/json" },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) return null;
  return barsFromChart(await response.json());
}

function sessionIsOpen(sessionDate: string, now: Date): boolean {
  const clock = istClock(now);
  if (sessionDate !== dateKey(clock.year, clock.month, clock.day)) return false;
  if (clock.weekday === 0 || clock.weekday === 6) return false;
  const minutes = clock.hour * 60 + clock.minute;
  return minutes >= SESSION_OPEN && minutes < SESSION_END;
}

export async function strengthReport(now = new Date()): Promise<StrengthReport | StrengthFailure> {
  try {
    const loaded = await Promise.all(INDEXES.map(async (index) => {
      const bars = await loadBars(index.yahoo);
      if (!bars) return null;
      return strengthFromBars(index.symbol, index.name, bars);
    }));
    const nifty = loaded[0];
    const bank = loaded[1];
    if (!nifty || !bank) return { ok: false, error: "The Nifty or Bank Nifty 30-minute path did not load." };
    const sessionDate = nifty.sessionDate;
    return {
      ok: true,
      ready: true,
      ruleVersion: STRENGTH_RULE,
      sessionDate,
      sessionLabel: sessionLabel(sessionDate),
      partial: sessionIsOpen(sessionDate, now),
      builtAt: now.toISOString(),
      nifty: nifty.row,
      bank: bank.row,
      note: "Fell is the points from yesterday's close down to today's low. Regained is how many of those points the last price has taken back. Each row is one 30-minute close against the previous half-hour close. The first row includes the gap from yesterday. Up and down half-hour totals are those close-to-close steps. These labels are a research brief, not an order.",
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "The market strength did not load.";
    return { ok: false, error: message };
  }
}
