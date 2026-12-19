// Intraday reversal read for Nifty, Bank Nifty, and Sensex.
// Bars are Yahoo 5-minute prints. Quotes can be delayed.

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36";

export type ReversalBar = {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
};

export type ReversalSide = "up" | "down" | "none";

export type IndexReversal = {
  symbol: "NIFTY" | "BANKNIFTY" | "SENSEX";
  name: string;
  ok: boolean;
  error?: string;
  price: number | null;
  open: number | null;
  high: number | null;
  low: number | null;
  previousClose: number | null;
  changePercent: number | null;
  side: ReversalSide;
  detail: string;
  expiry: string | null;
  expiryNote: string;
  asOf: string | null;
  sessionDate: string | null;
};

export type ReversalReport = {
  ok: true;
  asOf: string | null;
  indexes: IndexReversal[];
  note: string;
};

const INDEXES = [
  { symbol: "NIFTY" as const, name: "Nifty 50", yahoo: "^NSEI", nse: "NIFTY" },
  { symbol: "BANKNIFTY" as const, name: "Nifty Bank", yahoo: "^NSEBANK", nse: "BANKNIFTY" },
  { symbol: "SENSEX" as const, name: "Sensex", yahoo: "^BSESN", nse: null },
];

function round(value: number, digits: number): number {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}

function istStamp(unixSeconds: number): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(unixSeconds * 1000));
}

function istDay(unixSeconds: number): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(unixSeconds * 1000));
}

export function detectReversal(bars: ReversalBar[]): {
  side: ReversalSide;
  detail: string;
  open: number | null;
  high: number | null;
  low: number | null;
  price: number | null;
} {
  if (bars.length < 3) {
    return { side: "none", detail: "Not enough 5-minute bars for a reversal read.", open: null, high: null, low: null, price: null };
  }
  const open = bars[0].open;
  const price = bars[bars.length - 1].close;
  const high = Math.max(...bars.map((bar) => bar.high));
  const low = Math.min(...bars.map((bar) => bar.low));
  const lowIndex = bars.findIndex((bar) => bar.low === low);
  const highIndex = bars.findIndex((bar) => bar.high === high);
  const drop = open - low;
  const rise = high - open;
  const recovered = price - low;
  const givenBack = high - price;
  const last = bars[bars.length - 1];
  const prior = bars[bars.length - 2];
  if (drop >= open * 0.0035 && lowIndex < bars.length - 1 && recovered >= drop * 0.5 && last.close > prior.close) {
    return {
      side: "up",
      detail: `Up reversal. The session fell ${round(drop, 2)} from the open to ${round(low, 2)}, and the last price has recovered ${round(recovered, 2)}.`,
      open: round(open, 2),
      high: round(high, 2),
      low: round(low, 2),
      price: round(price, 2),
    };
  }
  if (rise >= open * 0.0035 && highIndex < bars.length - 1 && givenBack >= rise * 0.5 && last.close < prior.close) {
    return {
      side: "down",
      detail: `Down reversal. The session rose ${round(rise, 2)} from the open to ${round(high, 2)}, and the last price has given back ${round(givenBack, 2)}.`,
      open: round(open, 2),
      high: round(high, 2),
      low: round(low, 2),
      price: round(price, 2),
    };
  }
  return {
    side: "none",
    detail: "No reversal. The session has not moved 0.35% from the open and then retraced half of that move.",
    open: round(open, 2),
    high: round(high, 2),
    low: round(low, 2),
    price: round(price, 2),
  };
}

async function loadBars(yahoo: string): Promise<{ bars: ReversalBar[]; previousClose: number | null; asOf: number | null }> {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahoo)}?interval=5m&range=1d&includePrePost=false`;
  const response = await fetch(url, {
    headers: { "user-agent": USER_AGENT, accept: "application/json" },
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`Yahoo chart returned HTTP ${response.status}.`);
  const body = (await response.json()) as {
    chart?: { result?: { timestamp?: number[]; meta?: { chartPreviousClose?: number; regularMarketTime?: number }; indicators?: { quote?: { open?: (number | null)[]; high?: (number | null)[]; low?: (number | null)[]; close?: (number | null)[] }[] } }[] };
  };
  const result = body.chart?.result?.[0];
  const stamps = result?.timestamp ?? [];
  const quote = result?.indicators?.quote?.[0];
  const bars: ReversalBar[] = [];
  for (let i = 0; i < stamps.length; i += 1) {
    const open = quote?.open?.[i];
    const high = quote?.high?.[i];
    const low = quote?.low?.[i];
    const close = quote?.close?.[i];
    if (![open, high, low, close].every((value) => typeof value === "number" && Number.isFinite(value))) continue;
    bars.push({ time: stamps[i], open: open as number, high: high as number, low: low as number, close: close as number });
  }
  return {
    bars,
    previousClose: typeof result?.meta?.chartPreviousClose === "number" ? result.meta.chartPreviousClose : null,
    asOf: typeof result?.meta?.regularMarketTime === "number" ? result.meta.regularMarketTime : bars.at(-1)?.time ?? null,
  };
}

async function nseExpiry(symbol: string): Promise<string | null> {
  const response = await fetch(`https://www.nseindia.in/api/option-chain-contract-info?symbol=${encodeURIComponent(symbol)}`, {
    headers: { "user-agent": USER_AGENT, accept: "application/json" },
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) return null;
  const body = (await response.json()) as { expiryDates?: unknown };
  const dates = Array.isArray(body.expiryDates) ? body.expiryDates.filter((item): item is string => typeof item === "string") : [];
  return dates[0] ?? null;
}

function nseStyleDate(isoDay: string): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDay);
  if (!match) return null;
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const month = months[Number(match[2]) - 1];
  if (!month) return null;
  return `${match[3]}-${month}-${match[1]}`;
}

async function calendarExpiry(exchange: "nse" | "bse", year: number): Promise<string[]> {
  const response = await fetch(`https://api.dharun.dev/v1/expiries?exchange=${exchange}&year=${year}`, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) return [];
  const body = (await response.json()) as { data?: { date?: unknown }[] };
  return (body.data ?? []).map((row) => (typeof row.date === "string" ? row.date : "")).filter(Boolean);
}

async function sensexExpiry(): Promise<string | null> {
  const today = istDay(Math.floor(Date.now() / 1000));
  const year = Number(today.slice(0, 4));
  const dates = [...(await calendarExpiry("bse", year)), ...(await calendarExpiry("bse", year + 1))];
  const next = dates.find((day) => day >= today);
  return next ? nseStyleDate(next) : null;
}

let cache: { exp: number; value: ReversalReport } | undefined;

export async function reversalReport(): Promise<ReversalReport> {
  if (cache && cache.exp > Date.now()) return cache.value;
  const indexes = await Promise.all(INDEXES.map(async (index) => {
    try {
      const chart = await loadBars(index.yahoo);
      const read = detectReversal(chart.bars);
      let expiry: string | null = null;
      try {
        expiry = index.nse ? await nseExpiry(index.nse) : await sensexExpiry();
      } catch {
        expiry = null;
      }
      const previousClose = chart.previousClose;
      const changePercent = read.price !== null && previousClose ? round(((read.price - previousClose) / previousClose) * 100, 2) : null;
      return {
        symbol: index.symbol,
        name: index.name,
        ok: true,
        price: read.price,
        open: read.open,
        high: read.high,
        low: read.low,
        previousClose: previousClose === null ? null : round(previousClose, 2),
        changePercent,
        side: read.side,
        detail: read.detail,
        expiry,
        expiryNote: expiry ? `Nearest expiry ${expiry}.` : "Expiry did not load.",
        asOf: chart.asOf === null ? null : istStamp(chart.asOf),
        sessionDate: chart.bars[0] ? istDay(chart.bars[0].time) : null,
      } satisfies IndexReversal;
    } catch (error) {
      return {
        symbol: index.symbol,
        name: index.name,
        ok: false,
        error: error instanceof Error ? error.message : "The index chart did not load.",
        price: null,
        open: null,
        high: null,
        low: null,
        previousClose: null,
        changePercent: null,
        side: "none" as const,
        detail: "The index chart did not load.",
        expiry: null,
        expiryNote: "Expiry did not load.",
        asOf: null,
        sessionDate: null,
      } satisfies IndexReversal;
    }
  }));
  const report: ReversalReport = {
    ok: true,
    asOf: indexes.find((item) => item.asOf)?.asOf ?? null,
    indexes,
    note: "A reversal needs a move of at least 0.35% from the session open, then a retrace of at least half that move, with the latest 5-minute close turning back. This is a research alarm, not an order.",
  };
  cache = { exp: Date.now() + 45_000, value: report };
  return report;
}
