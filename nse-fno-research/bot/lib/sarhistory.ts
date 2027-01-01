// Prior-session Parabolic SAR lists, scored from later daily bars and NSE F&O bhavcopy closes.
// Historical implied volatility is backed out of the session close. This is a replay, not an order.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { inflateRawSync } from "node:zlib";
import { daysToExpiry, suggestOptionBuy, type BuyQuote } from "./optionbuy.js";

const RATE = 0.065;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export type HistoryStrike = {
  side: "call" | "put";
  expiry: string;
  enterStrike: number;
  enterPremium: number;
  exitStrike: number;
  exitPremium: number | null;
};

export type HistoryResult = {
  through: string;
  sessions: number;
  stockClose: number;
  stockMovePercent: number;
  directionMovePercent: number;
  reversed: boolean;
  hitExit: boolean;
  enterPremiumNow: number | null;
  optionMovePercent: number | null;
};

type DayName = {
  underlying: number | null;
  expiries: string[];
  books: Map<string, BuyQuote[]>;
};

type DayFile = {
  date: string;
  names: Map<string, DayName>;
};

function round(value: number, digits = 2): number {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}

function projectRoot(): string {
  if (existsSync(path.join(process.cwd(), "desk", "handler.mjs"))) return process.cwd();
  const nested = path.join(process.cwd(), "nse-fno-research");
  if (existsSync(path.join(nested, "desk", "handler.mjs"))) return nested;
  return process.cwd();
}

function expiryKey(label: string): string {
  const month = MONTHS.indexOf(label.slice(3, 6));
  return `${label.slice(7)}-${String(month + 1).padStart(2, "0")}-${label.slice(0, 2)}`;
}

function expiryLabel(iso: string): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return null;
  const month = MONTHS[Number(match[2]) - 1];
  if (!month) return null;
  return `${match[3]}-${month}-${match[1]}`;
}

function normCdf(x: number): number {
  const sign = x < 0 ? -1 : 1;
  const z = Math.abs(x) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * z);
  const erf =
    1 -
    ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
      t *
      Math.exp(-z * z);
  return 0.5 * (1 + sign * erf);
}

function blackScholes(spot: number, strike: number, vol: number, years: number, side: "call" | "put"): number {
  const sqrtT = Math.sqrt(years);
  const d1 = (Math.log(spot / strike) + (RATE + (vol * vol) / 2) * years) / (vol * sqrtT);
  const d2 = d1 - vol * sqrtT;
  if (side === "call") return spot * normCdf(d1) - strike * Math.exp(-RATE * years) * normCdf(d2);
  return strike * Math.exp(-RATE * years) * normCdf(-d2) - spot * normCdf(-d1);
}

export function impliedVol(
  spot: number,
  strike: number,
  premium: number,
  expiry: string,
  side: "call" | "put",
  now: Date,
): number | null {
  const instant = Date.parse(`${expiry.slice(7)}-${String(MONTHS.indexOf(expiry.slice(3, 6)) + 1).padStart(2, "0")}-${expiry.slice(0, 2)}T10:00:00Z`);
  if (!Number.isFinite(instant) || !(spot > 0) || !(strike > 0) || !(premium > 0)) return null;
  const years = Math.max(instant - now.getTime(), 30 * 60 * 1000) / (365 * 86_400_000);
  const intrinsic = side === "call" ? Math.max(spot - strike, 0) : Math.max(strike - spot, 0);
  if (premium <= intrinsic + 0.01) return null;
  let low = 0.01;
  let high = 3;
  if (blackScholes(spot, strike, high, years, side) < premium) return null;
  for (let step = 0; step < 40; step += 1) {
    const mid = (low + high) / 2;
    if (blackScholes(spot, strike, mid, years, side) > premium) high = mid;
    else low = mid;
  }
  return round(((low + high) / 2) * 100, 2);
}

function unzipCsv(buffer: Buffer): string {
  if (buffer.length < 30 || buffer.readUInt32LE(0) !== 0x04034b50) throw new Error("NSE bhavcopy was not a zip file.");
  const method = buffer.readUInt16LE(8);
  let compressed = buffer.readUInt32LE(18);
  const nameLength = buffer.readUInt16LE(26);
  const extraLength = buffer.readUInt16LE(28);
  const start = 30 + nameLength + extraLength;
  if (compressed === 0) {
    const central = buffer.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    if (central < 0) throw new Error("NSE bhavcopy zip had no file size.");
    compressed = buffer.readUInt32LE(central + 20);
  }
  const packed = buffer.subarray(start, start + compressed);
  const raw = method === 0 ? packed : inflateRawSync(packed);
  return raw.toString("utf8");
}

function mark(close: string, settle: string): number | null {
  const last = Number(close);
  if (Number.isFinite(last) && last > 0) return last;
  const settled = Number(settle);
  return Number.isFinite(settled) && settled > 0 ? settled : null;
}

function parseDay(date: string, csv: string): DayFile {
  const lines = csv.split(/\r?\n/);
  const header = lines[0]?.split(",") ?? [];
  const index = (name: string) => header.indexOf(name);
  const symbolAt = index("TckrSymb");
  const typeAt = index("FinInstrmTp");
  const expiryAt = index("XpryDt");
  const strikeAt = index("StrkPric");
  const optionAt = index("OptnTp");
  const closeAt = index("ClsPric");
  const settleAt = index("SttlmPric");
  const oiAt = index("OpnIntrst");
  const underAt = index("UndrlygPric");
  const names = new Map<string, DayName>();
  const pending = new Map<string, Map<string, Map<number, BuyQuote>>>();
  for (let line = 1; line < lines.length; line += 1) {
    const cols = lines[line].split(",");
    if (cols[typeAt] !== "STO") continue;
    const symbol = cols[symbolAt];
    const expiry = expiryLabel(cols[expiryAt] ?? "");
    const strike = Number(cols[strikeAt]);
    const option = cols[optionAt];
    if (!symbol || !expiry || !(strike > 0) || (option !== "CE" && option !== "PE")) continue;
    const premium = mark(cols[closeAt] ?? "", cols[settleAt] ?? "");
    const oi = Number(cols[oiAt]);
    const underlying = Number(cols[underAt]);
    let name = names.get(symbol);
    if (!name) {
      name = { underlying: Number.isFinite(underlying) && underlying > 0 ? underlying : null, expiries: [], books: new Map() };
      names.set(symbol, name);
    }
    if (!name.expiries.includes(expiry)) name.expiries.push(expiry);
    let byExpiry = pending.get(symbol);
    if (!byExpiry) {
      byExpiry = new Map();
      pending.set(symbol, byExpiry);
    }
    let strikes = byExpiry.get(expiry);
    if (!strikes) {
      strikes = new Map();
      byExpiry.set(expiry, strikes);
    }
    const row = strikes.get(strike) ?? {
      strike,
      callIv: null,
      putIv: null,
      callLast: null,
      putLast: null,
      callBid: null,
      putBid: null,
      callAsk: null,
      putAsk: null,
      callOi: null,
      putOi: null,
    };
    if (option === "CE") {
      row.callLast = premium;
      row.callOi = Number.isFinite(oi) ? oi : null;
    } else {
      row.putLast = premium;
      row.putOi = Number.isFinite(oi) ? oi : null;
    }
    strikes.set(strike, row);
  }
  const now = new Date(`${date}T10:00:00Z`);
  for (const [symbol, name] of names) {
    name.expiries.sort((left, right) => expiryKey(left).localeCompare(expiryKey(right)));
    const byExpiry = pending.get(symbol);
    if (!byExpiry) continue;
    for (const [expiry, strikes] of byExpiry) {
      const rows = [...strikes.values()].sort((left, right) => left.strike - right.strike);
      const spot = name.underlying;
      if (spot) {
        for (const row of rows) {
          if (row.callLast) row.callIv = impliedVol(spot, row.strike, row.callLast, expiry, "call", now);
          if (row.putLast) row.putIv = impliedVol(spot, row.strike, row.putLast, expiry, "put", now);
        }
      }
      name.books.set(expiry, rows);
    }
  }
  return { date, names };
}

const dayCache = new Map<string, DayFile>();

export async function loadBhavcopy(date: string): Promise<DayFile | null> {
  const cached = dayCache.get(date);
  if (cached) return cached;
  const stamp = date.replaceAll("-", "");
  const dir = path.join(projectRoot(), "desk", ".cache", "fo-bhav");
  const file = path.join(dir, `${stamp}.csv`);
  try {
    let csv = existsSync(file) ? readFileSync(file, "utf8") : "";
    if (!csv.includes("TckrSymb")) {
      const url = `https://nsearchives.nseindia.com/content/fo/BhavCopy_NSE_FO_0_0_0_${stamp}_F_0000.csv.zip`;
      const response = await fetch(url, {
        headers: { "user-agent": "Mozilla/5.0", accept: "application/zip,*/*" },
        signal: AbortSignal.timeout(30_000),
      });
      if (!response.ok) return null;
      csv = unzipCsv(Buffer.from(await response.arrayBuffer()));
      mkdirSync(dir, { recursive: true });
      writeFileSync(file, csv);
    }
    const parsed = parseDay(date, csv);
    dayCache.set(date, parsed);
    return parsed;
  } catch {
    return null;
  }
}

export function historyStrike(day: DayFile, symbol: string, side: "up" | "down", sar: number): HistoryStrike | null {
  const name = day.names.get(symbol);
  if (!name || name.expiries.length === 0 || name.underlying === null) return null;
  const expiry = name.expiries[0];
  const nextExpiry = name.expiries[1] ?? null;
  const rows = name.books.get(expiry) ?? [];
  const nextRows = nextExpiry ? name.books.get(nextExpiry) ?? null : null;
  const now = new Date(`${day.date}T10:00:00Z`);
  const read = suggestOptionBuy({
    bias: side === "up" ? "buy" : "sell",
    spot: name.underlying,
    expiry,
    nextExpiry,
    rows,
    nextRows,
    now,
  });
  const book = read.switchedExpiry && nextRows ? nextRows : rows;
  const optionSide = side === "up" ? "call" : "put";
  if (read.strike === null || read.premium === null || book.length === 0) return null;
  const exit = book.reduce((best, row) => (Math.abs(row.strike - sar) < Math.abs(best.strike - sar) ? row : best), book[0]);
  const exitPremium = optionSide === "call" ? exit.callLast : exit.putLast;
  return {
    side: optionSide,
    expiry: read.expiry || expiry,
    enterStrike: read.strike,
    enterPremium: read.premium,
    exitStrike: exit.strike,
    exitPremium: exitPremium ?? null,
  };
}

export function optionClose(day: DayFile, symbol: string, strike: HistoryStrike): number | null {
  const rows = day.names.get(symbol)?.books.get(strike.expiry) ?? [];
  const row = rows.find((item) => item.strike === strike.enterStrike);
  if (!row) return null;
  return strike.side === "call" ? row.callLast : row.putLast;
}

export function sessionNow(date: string): Date {
  return new Date(`${date}T10:00:00Z`);
}

export function daysLeft(expiry: string, date: string): number | null {
  return daysToExpiry(expiry, sessionNow(date));
}
