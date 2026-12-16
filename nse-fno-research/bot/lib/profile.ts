// Session market profile for the NSE F&O book.
// Brackets are 30 minutes from 09:15 IST. The point of control is the price row
// with the most brackets. Value is the 70% of brackets around that row.
// A close outside value is initiative. Acceptance needs that close to stay
// outside yesterday's value too. The labels are a research brief, not an order.

import { fnoBook } from "./morning.ts";

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const IST_MS = (5 * 60 + 30) * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const SESSION_OPEN = 9 * 60 + 15;
const SESSION_END = 15 * 60 + 30;
const BRACKET = 30;
const MIN_BRACKETS = 10;
const VALUE_SHARE = 0.7;
const POOL = 8;

export const PROFILE_RULE = 1;

export type ProfileBar = {
  date: string;
  minutes: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
};

export type ProfileLocation = "Below value" | "Above value" | "Balance";
export type ProfileMigration = "Lower" | "Higher" | "Overlap";
export type ProfileAuction =
  | "Accepted lower"
  | "Failed lower"
  | "Accepted higher"
  | "Failed higher"
  | "Inside prior value"
  | "No prior value";

export type ProfileRow = {
  symbol: string;
  name: string;
  sector: string;
  last: number;
  open: number;
  poc: number;
  vah: number;
  val: number;
  priorPoc: number | null;
  priorVah: number | null;
  priorVal: number | null;
  ibHigh: number;
  ibLow: number;
  location: ProfileLocation;
  migration: ProfileMigration;
  auction: ProfileAuction;
  extensionPercent: number;
  ibBreak: boolean;
  singlePrints: boolean;
  sessionDate: string;
  check: string;
};

export type ProfileReport = {
  ok: true;
  ready: true;
  ruleVersion: number;
  sessionDate: string;
  sessionLabel: string;
  builtAt: string;
  scanned: number;
  missed: number;
  balance: number;
  below: ProfileRow[];
  above: ProfileRow[];
  lower: ProfileRow[];
  higher: ProfileRow[];
  note: string;
};

export type ProfileFailure = { ok: false; error: string };

type NamedBars = { symbol: string; name: string; sector: string; bars: ProfileBar[] };

type Bracket = { index: number; open: number; high: number; low: number; close: number; volume: number };

type Cell = { price: number; tpo: number; volume: number };

type DayProfile = {
  date: string;
  open: number;
  close: number;
  high: number;
  low: number;
  poc: number;
  vah: number;
  val: number;
  ibHigh: number;
  ibLow: number;
  singleBelow: boolean;
  singleAbove: boolean;
  brackets: number;
};

function round(value: number, digits = 2): number {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}

function rupee(value: number): string {
  return `₹${value.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function rowStep(mid: number): number {
  if (mid < 50) return 0.25;
  if (mid < 200) return 0.5;
  if (mid < 1000) return 1;
  if (mid < 3000) return 2;
  return 5;
}

function tick(price: number, step: number): number {
  return Math.round(price / step);
}

function bracketsOf(bars: ProfileBar[], date: string): Bracket[] {
  const grouped = new Map<number, Bracket>();
  const ordered = bars.filter((bar) => bar.date === date).sort((a, b) => a.minutes - b.minutes);
  for (const bar of ordered) {
    if (bar.minutes < SESSION_OPEN || bar.minutes >= SESSION_END) continue;
    const index = Math.floor((bar.minutes - SESSION_OPEN) / BRACKET);
    let bracket = grouped.get(index);
    if (!bracket) {
      bracket = { index, open: bar.open, high: bar.high, low: bar.low, close: bar.close, volume: bar.volume };
      grouped.set(index, bracket);
      continue;
    }
    bracket.high = Math.max(bracket.high, bar.high);
    bracket.low = Math.min(bracket.low, bar.low);
    bracket.close = bar.close;
    bracket.volume += bar.volume;
  }
  return [...grouped.values()].sort((a, b) => a.index - b.index);
}

function cellsOf(brackets: Bracket[], step: number): Cell[] {
  const map = new Map<number, Cell>();
  for (const bracket of brackets) {
    const low = tick(bracket.low, step);
    const high = Math.max(low, tick(bracket.high, step));
    const span = high - low + 1;
    const share = bracket.volume / span;
    for (let key = low; key <= high; key += 1) {
      let cell = map.get(key);
      if (!cell) {
        cell = { price: round(key * step, 2), tpo: 0, volume: 0 };
        map.set(key, cell);
      }
      cell.tpo += 1;
      cell.volume += share;
    }
  }
  return [...map.values()].sort((a, b) => a.price - b.price);
}

function valueArea(cells: Cell[]): { poc: number; vah: number; val: number } | null {
  if (cells.length === 0) return null;
  const total = cells.reduce((sum, cell) => sum + cell.tpo, 0);
  if (total <= 0) return null;
  let pocIndex = 0;
  for (let index = 1; index < cells.length; index += 1) {
    const cell = cells[index];
    const best = cells[pocIndex];
    if (cell.tpo > best.tpo || (cell.tpo === best.tpo && cell.volume > best.volume)) pocIndex = index;
  }
  let low = pocIndex;
  let high = pocIndex;
  let covered = cells[pocIndex].tpo;
  const target = total * VALUE_SHARE;
  while (covered < target && (low > 0 || high < cells.length - 1)) {
    const up = high < cells.length - 1 ? cells[high + 1].tpo : -1;
    const down = low > 0 ? cells[low - 1].tpo : -1;
    if (up < 0 && down < 0) break;
    if (up === down && up >= 0) {
      high += 1;
      low -= 1;
      covered += cells[high].tpo + cells[low].tpo;
      continue;
    }
    if (up > down) {
      high += 1;
      covered += cells[high].tpo;
    } else {
      low -= 1;
      covered += cells[low].tpo;
    }
  }
  return { poc: cells[pocIndex].price, vah: cells[high].price, val: cells[low].price };
}

function dayProfile(bars: ProfileBar[], date: string): DayProfile | null {
  const brackets = bracketsOf(bars, date);
  if (brackets.length < MIN_BRACKETS) return null;
  const high = Math.max(...brackets.map((bracket) => bracket.high));
  const low = Math.min(...brackets.map((bracket) => bracket.low));
  const step = rowStep((high + low) / 2);
  const cells = cellsOf(brackets, step);
  const area = valueArea(cells);
  if (!area) return null;
  const ib = brackets.filter((bracket) => bracket.index <= 1);
  const ibHigh = ib.length > 0 ? Math.max(...ib.map((bracket) => bracket.high)) : high;
  const ibLow = ib.length > 0 ? Math.min(...ib.map((bracket) => bracket.low)) : low;
  return {
    date,
    open: brackets[0].open,
    close: brackets[brackets.length - 1].close,
    high,
    low,
    poc: area.poc,
    vah: area.vah,
    val: area.val,
    ibHigh,
    ibLow,
    singleBelow: cells.some((cell) => cell.price < area.val && cell.tpo === 1),
    singleAbove: cells.some((cell) => cell.price > area.vah && cell.tpo === 1),
    brackets: brackets.length,
  };
}

function auctionOf(today: DayProfile, prior: DayProfile | null): ProfileAuction {
  if (!prior) return "No prior value";
  if (today.open < prior.val && today.close < prior.val) return "Accepted lower";
  if (today.open < prior.val && today.close >= prior.val) return "Failed lower";
  if (today.open > prior.vah && today.close > prior.vah) return "Accepted higher";
  if (today.open > prior.vah && today.close <= prior.vah) return "Failed higher";
  return "Inside prior value";
}

function migrationOf(today: DayProfile, prior: DayProfile | null): ProfileMigration {
  if (!prior) return "Overlap";
  if (today.vah < prior.val) return "Lower";
  if (today.val > prior.vah) return "Higher";
  return "Overlap";
}

function locationOf(today: DayProfile): ProfileLocation {
  if (today.close < today.val) return "Below value";
  if (today.close > today.vah) return "Above value";
  return "Balance";
}

function checkOf(row: Pick<ProfileRow, "location" | "migration" | "auction" | "val" | "vah" | "poc" | "priorVal" | "priorVah" | "ibBreak" | "singlePrints">): string {
  if (row.location === "Balance" && row.migration === "Lower") {
    return `Value moved lower and the close stayed inside it. The fall was accepted. A further fall needs a break of the value low ${rupee(row.val)}. Yesterday's value began at ${rupee(row.priorVal ?? row.vah)}. The point of control at ${rupee(row.poc)} is the magnet inside this value.`;
  }
  if (row.location === "Balance" && row.migration === "Higher") {
    return `Value moved higher and the close stayed inside it. The rise was accepted. A further rise needs a break of the value high ${rupee(row.vah)}. Yesterday's value ended at ${rupee(row.priorVah ?? row.val)}. The point of control at ${rupee(row.poc)} is the magnet inside this value.`;
  }
  const edge = row.location === "Below value" ? `under the value low ${rupee(row.val)}` : `over the value high ${rupee(row.vah)}`;
  const pull = `The point of control at ${rupee(row.poc)} is the pull-back.`;
  if (row.location === "Below value" && row.auction === "Accepted lower") {
    return `Initiative down. The close stayed ${edge} and outside yesterday's value. ${pull}`;
  }
  if (row.location === "Above value" && row.auction === "Accepted higher") {
    return `Initiative up. The close stayed ${edge} and outside yesterday's value. ${pull}`;
  }
  if (row.auction === "Failed lower") {
    return `The break under yesterday's value was rejected. The close is ${edge} on today's profile only.`;
  }
  if (row.auction === "Failed higher") {
    return `The break over yesterday's value was rejected. The close is ${edge} on today's profile only.`;
  }
  const tail = row.singlePrints ? " Single prints sit beyond value." : "";
  const ib = row.ibBreak ? " The close is also outside the first hour." : "";
  return `The close is ${edge}.${ib}${tail} ${pull}`;
}

export function matchProfile(input: NamedBars): ProfileRow | null {
  const dates = [...new Set(input.bars.map((bar) => bar.date))].sort();
  const days = dates.map((date) => dayProfile(input.bars, date)).filter((day): day is DayProfile => day !== null);
  const today = days.at(-1);
  if (!today) return null;
  const prior = days.length > 1 ? days[days.length - 2] : null;
  const location = locationOf(today);
  const auction = auctionOf(today, prior);
  const migration = migrationOf(today, prior);
  if (location === "Balance" && migration === "Overlap") return null;
  const extensionPercent = location === "Balance" && prior
    ? (Math.abs(today.poc - prior.poc) / prior.poc) * 100
    : location === "Below value"
      ? ((today.val - today.close) / today.close) * 100
      : ((today.close - today.vah) / today.close) * 100;
  const ibBreak = location === "Below value" ? today.close < today.ibLow : today.close > today.ibHigh;
  const singlePrints = location === "Below value" ? today.singleBelow : today.singleAbove;
  const row: ProfileRow = {
    symbol: input.symbol,
    name: input.name,
    sector: input.sector,
    last: round(today.close),
    open: round(today.open),
    poc: today.poc,
    vah: today.vah,
    val: today.val,
    priorPoc: prior ? prior.poc : null,
    priorVah: prior ? prior.vah : null,
    priorVal: prior ? prior.val : null,
    ibHigh: round(today.ibHigh),
    ibLow: round(today.ibLow),
    location,
    migration,
    auction,
    extensionPercent: round(extensionPercent, 1),
    ibBreak,
    singlePrints,
    sessionDate: today.date,
    check: "",
  };
  row.check = checkOf(row);
  return row;
}

export function profileRows(book: NamedBars[]): { below: ProfileRow[]; above: ProfileRow[]; lower: ProfileRow[]; higher: ProfileRow[]; balance: number } {
  let balance = 0;
  const rows: ProfileRow[] = [];
  for (const entry of book) {
    const dates = [...new Set(entry.bars.map((bar) => bar.date))];
    const complete = dates.filter((date) => bracketsOf(entry.bars, date).length >= MIN_BRACKETS);
    if (complete.length === 0) continue;
    const row = matchProfile(entry);
    if (!row) {
      balance += 1;
      continue;
    }
    rows.push(row);
  }
  const byExtension = (a: ProfileRow, b: ProfileRow) => b.extensionPercent - a.extensionPercent || a.symbol.localeCompare(b.symbol);
  return {
    below: rows.filter((row) => row.location === "Below value").sort(byExtension),
    above: rows.filter((row) => row.location === "Above value").sort(byExtension),
    lower: rows.filter((row) => row.location === "Balance" && row.migration === "Lower").sort(byExtension),
    higher: rows.filter((row) => row.location === "Balance" && row.migration === "Higher").sort(byExtension),
    balance,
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

function atProfile(year: number, month: number, day: number): number {
  return Date.UTC(year, month, day, 15, 35, 0) - IST_MS;
}

export function nextProfileAt(now = new Date()): Date {
  const clock = istClock(now);
  let cursor = atProfile(clock.year, clock.month, clock.day);
  if (now.getTime() >= cursor) cursor += DAY_MS;
  for (let step = 0; step < 7; step += 1) {
    const weekday = new Date(cursor + IST_MS).getUTCDay();
    if (weekday !== 0 && weekday !== 6) return new Date(cursor);
    cursor += DAY_MS;
  }
  return new Date(cursor);
}

export function profileDue(now = new Date()): boolean {
  const clock = istClock(now);
  if (clock.weekday === 0 || clock.weekday === 6) return false;
  return now.getTime() >= atProfile(clock.year, clock.month, clock.day);
}

export function profileLabel(when: Date): string {
  const clock = istClock(when);
  return `${clock.day} ${MONTHS[clock.month]} ${clock.year}, 15:35 IST`;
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
  return {
    date: `${pick("year")}-${String(pick("month")).padStart(2, "0")}-${String(pick("day")).padStart(2, "0")}`,
    minutes: pick("hour") * 60 + pick("minute"),
  };
}

export function barsFromChart(body: unknown): ProfileBar[] | null {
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
  const bars: ProfileBar[] = [];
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
    if (clock.minutes < SESSION_OPEN || clock.minutes >= SESSION_END) continue;
    bars.push({ date: clock.date, minutes: clock.minutes, open, high, low, close, volume });
  }
  return bars.length > 0 ? bars : null;
}

async function loadBars(symbol: string): Promise<ProfileBar[] | null> {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}.NS?interval=5m&range=5d&includePrePost=false`;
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

export async function profileReport(): Promise<ProfileReport | ProfileFailure> {
  try {
    const book = fnoBook();
    const loaded = await mapPool(book, POOL, async (name) => ({ name, bars: await loadBars(name.symbol) }));
    const ready = loaded.filter((entry) => entry.bars && entry.bars.length > 0);
    if (ready.length < book.length / 2) {
      return { ok: false, error: "The market-profile scan did not return enough intraday prices." };
    }
    const named = ready.map((entry) => ({
      symbol: entry.name.symbol,
      name: entry.name.match,
      sector: entry.name.sector,
      bars: entry.bars ?? [],
    }));
    const rows = profileRows(named);
    const sessionDate = named
      .flatMap((entry) => {
        const dates = [...new Set(entry.bars.map((bar) => bar.date))];
        return dates.filter((date) => bracketsOf(entry.bars, date).length >= MIN_BRACKETS);
      })
      .sort()
      .at(-1) ?? "";
    return {
      ok: true,
      ready: true,
      ruleVersion: PROFILE_RULE,
      sessionDate,
      sessionLabel: sessionDate ? sessionLabel(sessionDate) : "No completed session",
      builtAt: new Date().toISOString(),
      scanned: book.length,
      missed: book.length - ready.length,
      balance: rows.balance,
      below: rows.below,
      above: rows.above,
      lower: rows.lower,
      higher: rows.higher,
      note: "Each bracket is 30 minutes from 09:15 IST. The point of control is the price with the most brackets. Value is the 70% of brackets around it. Below value means the close is still under that low, so the downside is unfinished. Value moved lower means the whole value area is under yesterday's value and the close stayed inside the new area, so the fall was accepted. The mirror applies above value. Accepted means the open and the close both stayed outside yesterday's value. Failed means the open left yesterday's value and the close came back inside it. A further fall needs a break of the new value low. The point of control is the magnet inside the new value. The scan runs at 15:35 IST on weekdays, after the cash session. These labels are a research brief, not an order.",
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "The market-profile scan did not load.";
    return { ok: false, error: message };
  }
}
