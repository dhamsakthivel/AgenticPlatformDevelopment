// Top liquid large-caps outside the NSE F&O book.
// The rank uses the Stage 2 template, the 12-month return versus the Nifty,
// distance from the yearly high, recent volume, and the earnings checks.
// The labels are a research brief, not an order.

import { fnoBook } from "./morning";
import { dailyBars, fundamentalRulesFor, stageTechnical } from "./stage2";

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const SCREENER = "https://query1.finance.yahoo.com/v1/finance/screener";

export const GROWTH_RULE = 1;
const TOP = 50;
const CHART_LIMIT = 100;
const MARKET_CAP_FLOOR = 10_000 * 1e7;
const VOLUME_FLOOR = 200_000;
const PAGE = 250;

export type GrowthVerdict = "Breakout" | "Watch" | "Stage 2" | "Building" | "Early";

export type GrowthRow = {
  rank: number;
  symbol: string;
  name: string;
  exchanges: string;
  marketCapCrore: number;
  averageVolume: number;
  price: number;
  templatePass: number;
  templateTotal: number;
  relativeStrength: number | null;
  fromHigh: number | null;
  volumeRatio: number | null;
  earningsPass: number | null;
  earningsTotal: number | null;
  verdict: GrowthVerdict;
  detail: string;
};

export type GrowthReport = {
  ok: true;
  ready: true;
  ruleVersion: number;
  builtAt: string;
  asOf: string | null;
  universe: number;
  charted: number;
  missed: number;
  marketCapFloorCrore: number;
  volumeFloor: number;
  niftyYear: number | null;
  rows: GrowthRow[];
  note: string;
};

export type GrowthFailure = { ok: false; error: string };

type Quote = {
  symbol?: string;
  shortName?: string;
  longName?: string;
  fullExchangeName?: string;
  marketCap?: number;
  regularMarketPrice?: number;
  averageDailyVolume3Month?: number;
  averageDailyVolume10Day?: number;
  fiftyTwoWeekHigh?: number;
  fiftyTwoWeekLow?: number;
  fiftyDayAverage?: number;
  twoHundredDayAverage?: number;
};

type Candidate = {
  root: string;
  symbol: string;
  yahoo: string;
  name: string;
  exchanges: string;
  marketCap: number;
  averageVolume: number;
  volume10: number;
  price: number;
  high: number;
  low: number;
  sma50: number | null;
  sma200: number | null;
};

type Scored = {
  candidate: Candidate;
  price: number;
  templatePass: number;
  templateTotal: number;
  relativeStrength: number | null;
  fromHigh: number | null;
  volumeRatio: number | null;
  entryPass: boolean;
  entryDetail: string;
  failedRule: string | null;
  technical: number;
  earningsPass: number | null;
  earningsTotal: number | null;
  score: number;
};

type Session = { cookie: string; crumb: string };

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function round(value: number, digits = 2): number {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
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

async function yahooSession(): Promise<Session> {
  const home = await fetch("https://fc.yahoo.com", {
    headers: { "user-agent": USER_AGENT },
    redirect: "manual",
    signal: AbortSignal.timeout(20_000),
  });
  const cookie = cookieHeader(home);
  if (!cookie) throw new Error("Yahoo did not return a session cookie.");
  const crumbRes = await fetch("https://query1.finance.yahoo.com/v1/test/getcrumb", {
    headers: { "user-agent": USER_AGENT, cookie, accept: "text/plain" },
    signal: AbortSignal.timeout(20_000),
  });
  const crumb = (await crumbRes.text()).trim();
  if (crumbRes.status !== 200 || crumb.length === 0 || crumb.startsWith("{")) {
    throw new Error(`Yahoo crumb request failed (${crumbRes.status}).`);
  }
  return { cookie, crumb };
}

async function screenerPage(auth: Session, offset: number): Promise<{ total: number; quotes: Quote[] }> {
  const payload = {
    size: PAGE,
    offset,
    sortField: "intradaymarketcap",
    sortType: "desc",
    quoteType: "EQUITY",
    query: {
      operator: "AND",
      operands: [
        { operator: "eq", operands: ["region", "in"] },
        { operator: "gt", operands: ["intradaymarketcap", MARKET_CAP_FLOOR] },
        { operator: "gt", operands: ["averageDailyVolume3Month", VOLUME_FLOOR] },
      ],
    },
  };
  const response = await fetch(`${SCREENER}?crumb=${encodeURIComponent(auth.crumb)}`, {
    method: "POST",
    headers: {
      "user-agent": USER_AGENT,
      accept: "application/json",
      "content-type": "application/json",
      cookie: auth.cookie,
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(25_000),
  });
  if (!response.ok) throw new Error(`Yahoo screener returned HTTP ${response.status}.`);
  const body = record(await response.json());
  const finance = record(body?.finance);
  const listed = Array.isArray(finance?.result) ? finance.result : [];
  const result = record(listed[0]);
  const quotes = Array.isArray(result?.quotes) ? (result.quotes as Quote[]) : [];
  return { total: num(result?.total) ?? quotes.length, quotes };
}

async function loadUniverse(): Promise<Quote[]> {
  const auth = await yahooSession();
  const quotes: Quote[] = [];
  let total = PAGE;
  for (let offset = 0; offset < total && offset < 2_000; offset += PAGE) {
    const page = await screenerPage(auth, offset);
    total = page.total;
    quotes.push(...page.quotes);
    if (page.quotes.length === 0) break;
  }
  return quotes;
}

function rootOf(symbol: string): string {
  return symbol.replace(/\.(NS|BO)$/i, "").toUpperCase();
}

function exchangeName(quote: Quote): "NSE" | "BSE" | null {
  const name = (quote.fullExchangeName || "").toUpperCase();
  if (name.includes("NSE")) return "NSE";
  if (name.includes("BSE")) return "BSE";
  if (quote.symbol?.endsWith(".NS")) return "NSE";
  if (quote.symbol?.endsWith(".BO")) return "BSE";
  return null;
}

function candidates(quotes: Quote[], fno: Set<string>): Candidate[] {
  const grouped = new Map<string, { lines: Quote[] }>();
  for (const quote of quotes) {
    const symbol = quote.symbol?.trim();
    const exchange = symbol ? exchangeName(quote) : null;
    const marketCap = num(quote.marketCap);
    const averageVolume = num(quote.averageDailyVolume3Month);
    const price = num(quote.regularMarketPrice);
    if (!symbol || !exchange || marketCap === null || averageVolume === null || price === null) continue;
    if (marketCap < MARKET_CAP_FLOOR || averageVolume < VOLUME_FLOOR) continue;
    const root = rootOf(symbol);
    if (fno.has(root)) continue;
    const group = grouped.get(root) ?? { lines: [] };
    group.lines.push(quote);
    grouped.set(root, group);
  }
  const out: Candidate[] = [];
  for (const [root, group] of grouped) {
    const lines = group.lines
      .map((quote) => ({ quote, volume: num(quote.averageDailyVolume3Month) ?? 0 }))
      .sort((a, b) => b.volume - a.volume);
    const primary = lines[0]?.quote;
    if (!primary?.symbol) continue;
    const exchanges = [...new Set(lines.map((line) => exchangeName(line.quote)).filter((item): item is "NSE" | "BSE" => item !== null))];
    exchanges.sort((a, b) => (a === "NSE" ? -1 : 1) - (b === "NSE" ? -1 : 1));
    const nse = lines.find((line) => exchangeName(line.quote) === "NSE")?.quote.symbol;
    const yahoo = nse ?? primary.symbol;
    const click = yahoo.endsWith(".BO") ? yahoo.toUpperCase() : rootOf(yahoo);
    out.push({
      root,
      symbol: click,
      yahoo,
      name: primary.longName || primary.shortName || root,
      exchanges: exchanges.join(" · "),
      marketCap: Math.max(...lines.map((line) => num(line.quote.marketCap) ?? 0)),
      averageVolume: num(primary.averageDailyVolume3Month) ?? 0,
      volume10: num(primary.averageDailyVolume10Day) ?? 0,
      price: num(primary.regularMarketPrice) ?? 0,
      high: num(primary.fiftyTwoWeekHigh) ?? 0,
      low: num(primary.fiftyTwoWeekLow) ?? 0,
      sma50: num(primary.fiftyDayAverage),
      sma200: num(primary.twoHundredDayAverage),
    });
  }
  return out;
}

function primed(rows: Candidate[]): Candidate[] {
  const ready = rows.filter((row) => {
    const above200 = row.sma200 !== null && row.sma200 > 0 && row.price > row.sma200;
    const nearHigh = row.high > 0 && (row.high - row.price) / row.high <= 0.25;
    return above200 || nearHigh;
  });
  const pool = ready.length >= TOP ? ready : rows;
  const hint = (row: Candidate): number => {
    let score = 0;
    if (row.sma200 !== null && row.price > row.sma200) score += 3;
    if (row.sma50 !== null && row.price > row.sma50) score += 2;
    if (row.sma50 !== null && row.sma200 !== null && row.sma50 > row.sma200) score += 2;
    if (row.high > 0 && (row.high - row.price) / row.high <= 0.25) score += 2;
    if (row.high > 0 && (row.high - row.price) / row.high <= 0.15) score += 2;
    if (row.low > 0 && (row.price - row.low) / row.low >= 0.25) score += 2;
    if (row.averageVolume > 0 && row.volume10 / row.averageVolume >= 1) score += 1;
    return score;
  };
  return [...pool].sort((a, b) => hint(b) - hint(a) || b.marketCap - a.marketCap).slice(0, CHART_LIMIT);
}

function yearReturn(closes: number[]): number | null {
  if (closes.length <= 252) return null;
  const then = closes[closes.length - 1 - 252];
  const now = closes[closes.length - 1];
  if (then <= 0) return null;
  return (now - then) / then;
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

function technicalPoints(row: Omit<Scored, "technical" | "score" | "earningsPass" | "earningsTotal">): number {
  let score = row.templatePass * 10;
  if (row.relativeStrength !== null) score += Math.max(-10, Math.min(15, row.relativeStrength * 50));
  if (row.fromHigh !== null && row.fromHigh <= 0.25) score += 3;
  if (row.fromHigh !== null && row.fromHigh <= 0.15) score += 4;
  if (row.fromHigh !== null && row.fromHigh <= 0.08) score += 3;
  if (row.volumeRatio !== null && row.volumeRatio >= 1) score += 4;
  if (row.volumeRatio !== null && row.volumeRatio >= 1.2) score += 4;
  if (row.entryPass) score += 12;
  else if (row.entryDetail.startsWith("Contractions") && row.entryDetail.includes("has not closed")) score += 6;
  return score;
}

function verdictOf(row: Scored): { verdict: GrowthVerdict; detail: string } {
  const earningsKnown = row.earningsTotal !== null && row.earningsTotal > 1;
  const earningsPass = earningsKnown && row.earningsPass === row.earningsTotal;
  if (row.templatePass === row.templateTotal && earningsPass && row.entryPass) {
    return { verdict: "Breakout", detail: row.entryDetail };
  }
  if (row.templatePass === row.templateTotal && earningsPass) {
    return { verdict: "Watch", detail: row.entryDetail };
  }
  if (row.templatePass === row.templateTotal) {
    return {
      verdict: "Stage 2",
      detail: earningsKnown ? "Stage 2 passes. An earnings check does not." : "Stage 2 passes. The earnings feed did not complete.",
    };
  }
  if (row.templatePass >= 6) {
    return { verdict: "Building", detail: row.failedRule ?? "Most of the Stage 2 rules pass." };
  }
  return { verdict: "Early", detail: row.failedRule ?? "Several Stage 2 rules are still open." };
}

export async function growthReport(): Promise<GrowthReport | GrowthFailure> {
  try {
    const quotes = await loadUniverse();
    const fno = new Set(fnoBook().map((name) => name.symbol.toUpperCase()));
    const universe = candidates(quotes, fno);
    if (universe.length === 0) return { ok: false, error: "The large-cap screen did not return names outside the F&O book." };
    const queue = primed(universe);
    const nifty = await dailyBars("^NSEI");
    const niftyYear = "error" in nifty ? null : yearReturn(nifty.bars.map((bar) => bar.close));
    const scored: Scored[] = [];
    let missed = 0;
    let asOf: string | null = null;
    await pool(queue, 8, async (candidate) => {
      const chart = await dailyBars(candidate.yahoo);
      if ("error" in chart || chart.bars.length < 200) {
        missed += 1;
        return;
      }
      if (!asOf && chart.asOf) asOf = chart.asOf;
      const technical = stageTechnical(chart.bars);
      const closes = chart.bars.map((bar) => bar.close);
      const price = closes[closes.length - 1] ?? candidate.price;
      const highs = chart.bars.slice(-252).map((bar) => bar.high);
      const yearHigh = highs.length >= 252 ? Math.max(...highs) : candidate.high;
      const fromHigh = yearHigh > 0 ? (yearHigh - price) / yearHigh : null;
      const stockYear = yearReturn(closes);
      const relativeStrength = stockYear !== null && niftyYear !== null ? stockYear - niftyYear : null;
      const volumeRatio = candidate.averageVolume > 0 ? candidate.volume10 / candidate.averageVolume : null;
      const failed = technical.rules.find((rule) => !rule.pass);
      const partial = {
        candidate,
        price,
        templatePass: technical.rules.filter((rule) => rule.pass).length,
        templateTotal: technical.rules.length,
        relativeStrength,
        fromHigh,
        volumeRatio,
        entryPass: technical.entry.pass,
        entryDetail: technical.entry.rules[0]?.detail ?? "",
        failedRule: failed ? failed.label : null,
        earningsPass: null,
        earningsTotal: null,
      };
      const points = technicalPoints(partial);
      scored.push({ ...partial, technical: points, score: points });
    });
    scored.sort((a, b) => b.score - a.score || b.candidate.marketCap - a.candidate.marketCap);
    const ranked = scored.slice(0, TOP);
    await pool(ranked, 4, async (row) => {
      const stockYear = row.relativeStrength !== null && niftyYear !== null ? row.relativeStrength + niftyYear : null;
      const rules = await fundamentalRulesFor(row.candidate.yahoo, stockYear, niftyYear);
      const real = rules.filter((rule) => rule.id !== "fund-feed");
      row.earningsPass = real.filter((rule) => rule.pass).length;
      row.earningsTotal = real.length > 0 ? real.length : null;
      if (row.earningsTotal !== null) row.score += row.earningsPass * 2;
    });
    ranked.sort((a, b) => b.score - a.score || b.technical - a.technical || b.candidate.marketCap - a.candidate.marketCap);
    const rows: GrowthRow[] = ranked.map((row, index) => {
      const verdict = verdictOf(row);
      return {
        rank: index + 1,
        symbol: row.candidate.symbol,
        name: row.candidate.name,
        exchanges: row.candidate.exchanges,
        marketCapCrore: Math.round(row.candidate.marketCap / 1e7),
        averageVolume: Math.round(row.candidate.averageVolume),
        price: round(row.price),
        templatePass: row.templatePass,
        templateTotal: row.templateTotal,
        relativeStrength: row.relativeStrength === null ? null : round(row.relativeStrength * 100, 1),
        fromHigh: row.fromHigh === null ? null : round(row.fromHigh * 100, 1),
        volumeRatio: row.volumeRatio === null ? null : round(row.volumeRatio, 2),
        earningsPass: row.earningsPass,
        earningsTotal: row.earningsTotal,
        verdict: verdict.verdict,
        detail: verdict.detail,
      };
    });
    return {
      ok: true,
      ready: true,
      ruleVersion: GROWTH_RULE,
      builtAt: new Date().toISOString(),
      asOf,
      universe: universe.length,
      charted: queue.length,
      missed,
      marketCapFloorCrore: 10_000,
      volumeFloor: VOLUME_FLOOR,
      niftyYear: niftyYear === null ? null : round(niftyYear * 100, 1),
      rows,
      note: "Names are outside the F&O book, listed on NSE or BSE, with a market cap of at least ₹10,000 crore and a 3-month average volume of at least 2 lakh shares. A name on both exchanges is scored on the NSE line when that line exists, and otherwise on the more active line. Stage 2 is the eight price rules. The 12-month figure is the stock return minus the Nifty return. From high is the distance under the 252-session high. Volume is the 10-day average divided by the 3-month average. Earnings are year on year. Breakout means all eight Stage 2 rules, the earnings checks, and a fresh close through a tight base on at least 1.5 times the prior 50-session volume. These labels are a research brief, not an order.",
    };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "The growth list did not load." };
  }
}
