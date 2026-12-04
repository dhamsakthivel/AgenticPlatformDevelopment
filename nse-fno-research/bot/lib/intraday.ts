// Today's cash range and today's futures open interest for the F&O book.
// A short needs a lower price, rising open interest, and the last print in the bottom third.
// A buy needs a higher price, rising open interest, and the last print in the top third.
// The two lists are the strongest of those names. The labels are a research brief, not an order.

import { fnoBook } from "./morning";

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36";
const NSE_PAGE = "https://www.nseindia.in/option-chain";
const NSE_OI = "https://www.nseindia.in/api/live-analysis-oi-spurts-underlyings";
const SCAN = "https://ow-scanx-analytics.dhan.co/customscan/fetchdt";

export const INTRADAY_RULE = 1;

const PRICE_FLOOR = 0.3;
const BUY_LOCATION = 0.65;
const SELL_LOCATION = 0.35;

export type IntradayReading = "New shorts" | "New longs";

export type IntradayRow = {
  symbol: string;
  name: string;
  sector: string;
  last: number;
  open: number;
  high: number;
  low: number;
  previousClose: number;
  priceChange: number;
  rangeLocation: number;
  openInterest: number;
  oiChange: number;
  oiChangePercent: number;
  reading: IntradayReading;
  chart: string;
};

export type IntradayReport = {
  ok: true;
  ruleVersion: number;
  builtAt: string;
  asOf: string;
  scanned: number;
  shortCount: number;
  buyCount: number;
  shorts: IntradayRow[];
  buys: IntradayRow[];
  note: string;
};

export type IntradayFailure = { ok: false; error: string };

type CashBar = {
  last: number;
  open: number;
  high: number;
  low: number;
  previousClose: number;
};

type OiBar = {
  openInterest: number;
  oiChange: number;
  oiChangePercent: number;
};

type Joined = CashBar & OiBar & { symbol: string; name: string; sector: string };

const NOTE =
  "A short is a lower price, futures open interest up, and the last price in the bottom third of today's range, at or under the open. A buy is a higher price, futures open interest up, and the last price in the top third, at or over the open. The price move has to be at least 0.3%. The rank multiplies that move by the open-interest change. These two lists are the strongest names on each side. The cash range is today's NSE print. Open interest is the current futures book versus the previous session. This is a research brief, not an order.";

function round(value: number, digits = 2): number {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function asNumber(value: unknown): number | null {
  const parsed = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
  return Number.isFinite(parsed) ? parsed : null;
}

function istLabel(now: Date): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(now).replace(",", "") + " IST";
}

function cookieHeader(response: Response): string {
  const headers = response.headers as Headers & { getSetCookie?: () => string[] };
  const lines = typeof headers.getSetCookie === "function" ? headers.getSetCookie() : [];
  const fallback = response.headers.get("set-cookie");
  const parts = lines.length > 0 ? lines : fallback ? [fallback] : [];
  return parts
    .map((line) => line.split(";")[0]?.trim() ?? "")
    .filter((part) => part.length > 0)
    .join("; ");
}

async function nseCookie(): Promise<string> {
  const response = await fetch(NSE_PAGE, {
    headers: {
      "user-agent": USER_AGENT,
      accept: "text/html,application/xhtml+xml",
      "accept-language": "en-IN,en;q=0.9",
    },
    redirect: "manual",
    signal: AbortSignal.timeout(15_000),
  });
  const cookie = cookieHeader(response);
  if (!cookie) throw new Error("The futures open-interest page did not return a session.");
  return cookie;
}

async function openInterestBook(): Promise<Map<string, OiBar>> {
  const load = async (cookie: string) => fetch(NSE_OI, {
    headers: {
      "user-agent": USER_AGENT,
      accept: "application/json",
      referer: NSE_PAGE,
      "x-requested-with": "XMLHttpRequest",
      cookie,
    },
    signal: AbortSignal.timeout(20_000),
  });
  let response = await load(await nseCookie());
  if (response.status === 401 || response.status === 403) response = await load(await nseCookie());
  if (!response.ok) throw new Error(`Futures open interest returned HTTP ${response.status}.`);
  const body = asRecord(await response.json());
  const rows = Array.isArray(body?.data) ? body.data : [];
  const book = new Map<string, OiBar>();
  for (const item of rows) {
    const row = asRecord(item);
    const symbol = typeof row?.symbol === "string" ? row.symbol : "";
    const openInterest = asNumber(row?.latestOI);
    const oiChange = asNumber(row?.changeInOI);
    const oiChangePercent = asNumber(row?.avgInOI);
    if (!symbol || openInterest === null || oiChange === null || oiChangePercent === null) continue;
    book.set(symbol, { openInterest, oiChange, oiChangePercent });
  }
  if (book.size === 0) throw new Error("Futures open interest came back empty.");
  return book;
}

async function scanPage(page: number): Promise<Array<Record<string, unknown>>> {
  const response = await fetch(SCAN, {
    method: "POST",
    headers: {
      "user-agent": USER_AGENT,
      accept: "application/json",
      "content-type": "application/json",
      origin: "https://dhan.co",
      referer: "https://dhan.co/",
    },
    body: JSON.stringify({
      data: {
        sort: "Volume",
        sorder: "desc",
        count: 800,
        params: [
          { field: "Exch", op: "", val: "NSE" },
          { field: "Seg", op: "", val: "E" },
          { field: "Inst", op: "", val: "EQUITY" },
        ],
        fields: ["Sym", "Ltp", "Open", "High", "Low", "Close"],
        pgno: page,
      },
    }),
    signal: AbortSignal.timeout(25_000),
  });
  if (!response.ok) throw new Error(`The cash range returned HTTP ${response.status}.`);
  const body = asRecord(await response.json());
  if (asNumber(body?.code) !== 0) throw new Error("The cash range did not return a book.");
  return Array.isArray(body?.data) ? body.data.filter((item): item is Record<string, unknown> => asRecord(item) !== null) : [];
}

function readCash(row: Record<string, unknown>): CashBar | null {
  const last = asNumber(row.Ltp);
  const open = asNumber(row.Open);
  const high = asNumber(row.High);
  const low = asNumber(row.Low);
  const previousClose = asNumber(row.Close);
  if (last === null || open === null || high === null || low === null || previousClose === null) return null;
  if (last <= 0 || open <= 0 || previousClose <= 0 || high < low) return null;
  return { last, open, high, low, previousClose };
}

async function cashBook(symbols: Set<string>): Promise<Map<string, CashBar>> {
  const book = new Map<string, CashBar>();
  const take = (rows: Array<Record<string, unknown>>) => {
    for (const row of rows) {
      const symbol = typeof row.Sym === "string" ? row.Sym : "";
      if (!symbols.has(symbol) || book.has(symbol)) continue;
      const bar = readCash(row);
      if (bar) book.set(symbol, bar);
    }
  };
  const first = await Promise.all([1, 2, 3].map((page) => scanPage(page)));
  for (const rows of first) take(rows);
  if (book.size < symbols.size) take(await scanPage(4));
  if (book.size === 0) throw new Error("The cash range did not match the F&O book.");
  return book;
}

function chartText(location: number, last: number, open: number): string {
  const place = Math.round(location * 100);
  const side = last >= open ? "at or over the open" : "under the open";
  return `Last is ${place}% of the way up today's range, ${side}.`;
}

export function selectIntraday(rows: Joined[]): { shorts: IntradayRow[]; buys: IntradayRow[] } {
  const shorts: IntradayRow[] = [];
  const buys: IntradayRow[] = [];
  for (const row of rows) {
    const span = row.high - row.low;
    if (!(span > 0)) continue;
    const location = (row.last - row.low) / span;
    const priceChange = (row.last / row.previousClose - 1) * 100;
    const shared = {
      symbol: row.symbol,
      name: row.name,
      sector: row.sector,
      last: round(row.last),
      open: round(row.open),
      high: round(row.high),
      low: round(row.low),
      previousClose: round(row.previousClose),
      priceChange: round(priceChange),
      rangeLocation: round(location * 100, 0),
      openInterest: round(row.openInterest, 0),
      oiChange: round(row.oiChange, 0),
      oiChangePercent: round(row.oiChangePercent),
      chart: chartText(location, row.last, row.open),
    };
    if (priceChange <= -PRICE_FLOOR && row.oiChange > 0 && row.last <= row.open && location <= SELL_LOCATION) {
      shorts.push({ ...shared, reading: "New shorts" });
    }
    if (priceChange >= PRICE_FLOOR && row.oiChange > 0 && row.last >= row.open && location >= BUY_LOCATION) {
      buys.push({ ...shared, reading: "New longs" });
    }
  }
  const score = (row: IntradayRow) => Math.abs(row.priceChange) * row.oiChangePercent;
  shorts.sort((a, b) => score(b) - score(a) || a.priceChange - b.priceChange);
  buys.sort((a, b) => score(b) - score(a) || b.priceChange - a.priceChange);
  return { shorts, buys };
}

export async function intradayReport(now = new Date()): Promise<IntradayReport | IntradayFailure> {
  try {
    const names = fnoBook();
    const symbols = new Set(names.map((name) => name.symbol));
    const [oi, cash] = await Promise.all([openInterestBook(), cashBook(symbols)]);
    const joined: Joined[] = [];
    for (const name of names) {
      const bar = cash.get(name.symbol);
      const interest = oi.get(name.symbol);
      if (!bar || !interest) continue;
      joined.push({ symbol: name.symbol, name: name.match, sector: name.sector, ...bar, ...interest });
    }
    if (joined.length === 0) return { ok: false, error: "Today's range and the futures open interest did not meet on any name." };
    const picked = selectIntraday(joined);
    return {
      ok: true,
      ruleVersion: INTRADAY_RULE,
      builtAt: now.toISOString(),
      asOf: istLabel(now),
      scanned: joined.length,
      shortCount: picked.shorts.length,
      buyCount: picked.buys.length,
      shorts: picked.shorts.slice(0, 2),
      buys: picked.buys.slice(0, 2),
      note: NOTE,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "The intraday book did not load.";
    return { ok: false, error: message };
  }
}
