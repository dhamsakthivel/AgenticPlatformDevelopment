// Cash pre-open ranking for F&O names.
// https://www.nseindia.in/market-data/pre-open-market-cm-and-emerge-market
// The desk runs this at 09:10 IST on weekdays, after order collection has closed.

import { fnoBook } from "./morning.ts";

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36";
const PAGE = "https://www.nseindia.in/market-data/pre-open-market-cm-and-emerge-market";
const DATA =
  "https://www.nseindia.in/api/NextApi/apiClient/cmPreOpenApi?functionName=getPreOpenData&category=FO&symbol=";
const IST_MS = (5 * 60 + 30) * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const TOP = 4;
export const PREMARKET_RULE = 4;

export function premarketThin(scan: { ready?: boolean; buys?: unknown[]; sells?: unknown[] } | null | undefined): boolean {
  return Boolean(scan?.ready) && Array.isArray(scan?.buys) && Array.isArray(scan?.sells) && scan.buys.length === 0 && scan.sells.length === 0;
}

export type PremarketRow = {
  symbol: string;
  sector: string;
  previousClose: number;
  priorClose: number | null;
  openPrice: number;
  changePercent: number;
  bidPrice: number;
  bidQty: number;
  askPrice: number;
  askQty: number;
  bidVsClose: number;
  askVsClose: number;
  matchedQty: number;
  matchedValue: number;
};

export type PremarketScan = {
  ok: true;
  ready: true;
  sessionDate: string;
  sessionLabel: string;
  asOf: string | null;
  status: string | null;
  advances: number;
  declines: number;
  unchanged: number;
  scanned: number;
  quantityFloor: number;
  ruleVersion: number;
  buys: PremarketRow[];
  sells: PremarketRow[];
  source: typeof PAGE;
  note: string;
};

type PremarketFailure = { ok: false; error: string };

type BookRow = {
  price: number;
  qty: number;
  prev: number;
  prior: number | null;
  pct: number;
  bid: number;
  bidQty: number;
  ask: number;
  askQty: number;
  value: number;
  symbol: string;
};

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function num(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function str(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

function round(value: number, digits: number): number {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}

function istClock(now: Date): { year: number; month: number; day: number; weekday: number } {
  const ist = new Date(now.getTime() + IST_MS);
  return {
    year: ist.getUTCFullYear(),
    month: ist.getUTCMonth(),
    day: ist.getUTCDate(),
    weekday: ist.getUTCDay(),
  };
}

export function istDateKey(now = new Date()): string {
  const clock = istClock(now);
  const month = String(clock.month + 1).padStart(2, "0");
  const day = String(clock.day).padStart(2, "0");
  return `${clock.year}-${month}-${day}`;
}

function atIst(year: number, month: number, day: number): number {
  return Date.UTC(year, month, day, 9, 10, 0) - IST_MS;
}

export function nextPremarketAt(now = new Date()): Date {
  const clock = istClock(now);
  let cursor = atIst(clock.year, clock.month, clock.day);
  if (now.getTime() >= cursor) cursor += DAY_MS;
  for (let step = 0; step < 7; step += 1) {
    const weekday = new Date(cursor + IST_MS).getUTCDay();
    if (weekday !== 0 && weekday !== 6) return new Date(cursor);
    cursor += DAY_MS;
  }
  return new Date(cursor);
}

export function premarketDue(now = new Date()): boolean {
  const clock = istClock(now);
  if (clock.weekday === 0 || clock.weekday === 6) return false;
  return now.getTime() >= atIst(clock.year, clock.month, clock.day);
}

export function premarketLabel(when: Date): string {
  const clock = istClock(when);
  return `${clock.day} ${MONTHS[clock.month]} ${clock.year}, 09:10 IST`;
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

function rememberCookies(jar: Map<string, string>, response: Response): void {
  for (const part of cookieHeader(response).split(";")) {
    const trimmed = part.trim();
    const eq = trimmed.indexOf("=");
    if (eq > 0) jar.set(trimmed.slice(0, eq), trimmed.slice(eq + 1));
  }
}

function cookieValue(jar: Map<string, string>): string {
  return [...jar.entries()].map(([key, value]) => `${key}=${value}`).join("; ");
}

async function readPage(jar: Map<string, string>, url: string): Promise<number> {
  let current = url;
  let status = 0;
  for (let hop = 0; hop < 4; hop += 1) {
    const response = await fetch(current, {
      headers: {
        "user-agent": USER_AGENT,
        accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "accept-language": "en-IN,en;q=0.9",
        ...(jar.size > 0 ? { cookie: cookieValue(jar) } : {}),
      },
      redirect: "manual",
      signal: AbortSignal.timeout(12_000),
    });
    status = response.status;
    rememberCookies(jar, response);
    const location = response.headers.get("location");
    if (!location || status < 300 || status >= 400) return status;
    current = new URL(location, current).href;
  }
  return status;
}

async function nseCookie(): Promise<string> {
  const jar = new Map<string, string>();
  let status = await readPage(jar, PAGE);
  if (!jar.has("nsit") && !jar.has("AKA_A2")) status = await readPage(jar, "https://www.nseindia.in/");
  if (!jar.has("nsit") && !jar.has("AKA_A2")) {
    throw new Error(`NSE pre-open page returned HTTP ${status || 403}.`);
  }
  return cookieValue(jar);
}

async function fetchBook(attempt = 0): Promise<Record<string, unknown>> {
  const cookie = await nseCookie();
  let response: Response;
  try {
    response = await fetch(DATA, {
      headers: {
        "user-agent": USER_AGENT,
        accept: "application/json, text/plain, */*",
        "accept-language": "en-IN,en;q=0.9",
        referer: PAGE,
        cookie,
      },
      signal: AbortSignal.timeout(15_000),
    });
  } catch (error) {
    if (attempt < 1) return fetchBook(attempt + 1);
    throw error;
  }
  if ((response.status === 401 || response.status === 403) && attempt < 1) return fetchBook(attempt + 1);
  if (!response.ok) throw new Error(`NSE pre-open book returned HTTP ${response.status}.`);
  const body = record(await response.json());
  if (!body || !Array.isArray(body.data)) throw new Error("NSE pre-open book did not include the F&O list.");
  return body;
}

function sessionFrom(timestamp: string | null, now: Date): { key: string; label: string } {
  const match = timestamp?.match(/^(\d{2})-([A-Za-z]{3})-(\d{4})/);
  const month = match ? MONTHS.indexOf(match[2]) : -1;
  if (match && month >= 0) {
    return {
      key: `${match[3]}-${String(month + 1).padStart(2, "0")}-${match[1]}`,
      label: `${Number(match[1])} ${match[2]} ${match[3]}`,
    };
  }
  const clock = istClock(now);
  return {
    key: istDateKey(now),
    label: `${clock.day} ${MONTHS[clock.month]} ${clock.year}`,
  };
}

function versusClose(price: number, previous: number): number {
  return previous > 0 ? ((price - previous) / previous) * 100 : 0;
}

function referenceClose(previous: number, base: number): { close: number; prior: number | null } {
  if (base > 0 && previous > 0 && Math.abs(base - previous) / previous > 0.02) {
    return { close: base, prior: previous };
  }
  return { close: previous > 0 ? previous : base, prior: null };
}

function sectorMap(): Map<string, string> {
  return new Map(fnoBook().map((name) => [name.symbol, name.sector]));
}

function toRow(row: BookRow, sector: string): PremarketRow {
  return {
    symbol: row.symbol,
    sector,
    previousClose: row.prev,
    priorClose: row.prior,
    openPrice: row.price,
    changePercent: round(row.pct, 2),
    bidPrice: row.bid,
    bidQty: row.bidQty,
    askPrice: row.ask,
    askQty: row.askQty,
    bidVsClose: round(versusClose(row.bid, row.prev), 2),
    askVsClose: round(versusClose(row.ask, row.prev), 2),
    matchedQty: row.qty,
    matchedValue: row.value,
  };
}

function rankBook(body: Record<string, unknown>, now: Date): PremarketScan {
  const rawRows = Array.isArray(body.data) ? body.data : [];
  const parsed: BookRow[] = [];
  for (const item of rawRows) {
    const row = record(item);
    const symbol = str(row?.symbol);
    if (!row || !symbol) continue;
    const finalPrice = num(row.finalPrice);
    const iep = num(row.IEP);
    const price = finalPrice > 0 ? finalPrice : iep;
    const finalQty = num(row.finalQuantity);
    const traded = num(row.totTradedQty);
    const qty = finalQty > 0 ? finalQty : traded;
    if (price <= 0 || qty <= 0) continue;
    const finalValue = num(row.finalValue);
    const indicative = num(row.indicativeValue);
    const reference = referenceClose(num(row.prevClose), num(row.basePrice));
    parsed.push({
      symbol,
      price,
      qty,
      prev: reference.close,
      prior: reference.prior,
      pct: num(row.perChange),
      bid: num(row.bestBidPrice),
      bidQty: num(row.bestBidQty),
      ask: num(row.bestAskPrice),
      askQty: num(row.bestAskQty),
      value: finalValue > 0 ? finalValue : indicative,
    });
  }
  const sectors = sectorMap();
  const quantities = parsed.map((row) => row.qty).sort((a, b) => a - b);
  const quantityFloor = quantities.length > 0 ? quantities[Math.floor(quantities.length * 0.4)] : 0;
  const usable = parsed.filter(
    (row) => row.prev > 0 && row.bid > 0 && row.ask > 0 && row.qty >= quantityFloor && row.bid + 0.001 < row.ask,
  );
  const buys = usable
    .filter((row) => row.bid > row.prev && row.ask >= row.prev && row.bidQty > row.askQty)
    .sort((a, b) => versusClose(b.bid, b.prev) - versusClose(a.bid, a.prev) || b.bidQty - a.bidQty)
    .slice(0, TOP)
    .map((row) => toRow(row, sectors.get(row.symbol) ?? ""));
  const sells = usable
    .filter((row) => row.ask < row.prev && row.bid <= row.prev && row.askQty > row.bidQty)
    .sort((a, b) => versusClose(a.ask, a.prev) - versusClose(b.ask, b.prev) || b.askQty - a.askQty)
    .slice(0, TOP)
    .map((row) => toRow(row, sectors.get(row.symbol) ?? ""));
  const session = sessionFrom(str(body.timestamp), now);
  const floorText = quantityFloor.toLocaleString("en-IN");
  const adjustments = parsed
    .filter((row) => row.prior !== null)
    .map((row) => `${row.symbol} uses the exchange base of ${row.prev.toLocaleString("en-IN")} because its unadjusted previous close is ${row.prior!.toLocaleString("en-IN")}.`)
    .join(" ");
  return {
    ok: true,
    ready: true,
    sessionDate: session.key,
    sessionLabel: session.label,
    asOf: str(body.timestamp),
    status: str(body.status),
    advances: num(body.advances),
    declines: num(body.declines),
    unchanged: num(body.unchanged),
    scanned: rawRows.length,
    quantityFloor,
    ruleVersion: PREMARKET_RULE,
    buys,
    sells,
    source: PAGE,
    note: `Each name is compared with the previous close. On an ex-action session the comparison uses the exchange base price. The sector is its group in the F&O book. A buy has the bid and the ask above that close, with more shares on the bid. A sell has both below that close, with more shares on the ask. The four buys are the bids furthest above yesterday. The four sells are the asks furthest below yesterday. Matched quantity below ${floorText} shares is left out.${adjustments ? ` ${adjustments}` : ""}`,
  };
}

export function attachSectors(scan: PremarketScan): PremarketScan {
  const sectors = sectorMap();
  const fill = (row: PremarketRow): PremarketRow => ({
    ...row,
    sector: row.sector || sectors.get(row.symbol) || "",
  });
  return { ...scan, buys: scan.buys.map(fill), sells: scan.sells.map(fill) };
}

export async function premarketScan(): Promise<PremarketScan | PremarketFailure> {
  try {
    const body = await fetchBook();
    return rankBook(body, new Date());
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "NSE pre-open book did not load." };
  }
}
