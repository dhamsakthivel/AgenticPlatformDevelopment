// MCX crude oil, natural gas, and gold.
// The active futures contract is the month with the most volume.
// Day levels use the previous completed session and the same pivot as the NSE board.
// The labels are a research brief, not an order.

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36";

const PAGE = "https://dhan.co/commodity";
const HISTORY = "https://openweb-ticks.dhan.co/getDataH";
const SESSION = "https://openweb-ticks.dhan.co/builtup";

export const MCX_RULE = 1;

export type McxReading = "New longs" | "New shorts" | "Shorts covering" | "Longs leaving" | "Flat";

type BookEntry = {
  slug: string;
  name: string;
  page: string;
  symbol: string;
  unit: string;
  size: { multiplier: number; label: string } | null;
};

const BOOK: BookEntry[] = [
  { slug: "crude-oil", name: "Crude oil", page: "crude-oil", symbol: "CRUDEOIL", unit: "per barrel", size: { multiplier: 100, label: "100 barrels" } },
  { slug: "natural-gas", name: "Natural gas", page: "natural-gas", symbol: "NATURALGAS", unit: "per mmBtu", size: { multiplier: 1250, label: "1,250 mmBtu" } },
  { slug: "gold", name: "Gold", page: "gold", symbol: "GOLD", unit: "per 10 grams", size: { multiplier: 100, label: "1 kg" } },
];

export type McxSession = {
  date: string;
  close: number;
  priceChange: number;
  oiChange: number;
  oiChangePercent: number;
  reading: McxReading;
};

export type McxLevel = {
  name: string;
  price: number;
  side: "support" | "resistance" | "at";
};

export type McxLevels = {
  sessionDate: string | null;
  previousHigh: number;
  previousLow: number;
  previousClose: number;
  pivot: number;
  resistance1: number;
  resistance2: number;
  support1: number;
  support2: number;
  nearestSupport: { name: string; price: number } | null;
  nearestResistance: { name: string; price: number } | null;
  levels: McxLevel[];
  note: string;
};

export type McxContract = {
  name: string;
  days: number;
  last: number;
  changePercent: number;
  volume: number;
  openInterest: number;
  oiChange: number;
  oiChangePercent: number;
  reading: McxReading;
  active: boolean;
};

export type McxOptions = {
  label: string;
  days: number;
  pcr: number;
  atmIv: number;
  maxPain: number;
  atmStrike: number;
  putStrike: number | null;
  callStrike: number | null;
  callChangePercent: number | null;
  putChangePercent: number | null;
};

export type McxCommodity = {
  slug: string;
  name: string;
  unit: string;
  contract: string;
  last: number;
  changePercent: number;
  previousClose: number;
  volume: number;
  openInterest: number;
  oiChange: number;
  oiChangePercent: number;
  days: number;
  multiplier: number;
  lotLabel: string | null;
  lotValue: number | null;
  sessionReading: McxReading;
  sessionOpen: number | null;
  sessionHigh: number | null;
  sessionLow: number | null;
  completed: McxSession[];
  shortDays: number;
  longDays: number;
  completedNote: string;
  levels: McxLevels | null;
  options: McxOptions | null;
  contracts: McxContract[];
  error: string | null;
};

export type McxReport = {
  ok: true;
  ruleVersion: number;
  builtAt: string;
  asOf: string;
  note: string;
  commodities: McxCommodity[];
};

export type McxFailure = { ok: false; error: string };

type Bar = { time: number; open: number; high: number; low: number; close: number; volume: number; oi: number };

type Quote = {
  name: string;
  securityId: number;
  expiryCode: number;
  days: number;
  last: number;
  previousClose: number;
  changePercent: number;
  volume: number;
  openInterest: number;
  oiChange: number;
  oiChangePercent: number;
  multiplier: number;
  tick: number;
};

const LEVEL_NOTE =
  "Day levels use the previous completed session. Pivot is (high + low + close) / 3. Resistance 1 is 2 × pivot − low. Support 1 is 2 × pivot − high. Resistance 2 and Support 2 add and subtract that session's high-low range. Nearest support is the closest level below the price. Nearest resistance is the closest level above it.";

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

function istDate(unixSeconds: number): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(unixSeconds * 1000));
}

function istDayLabel(unixSeconds: number): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(unixSeconds * 1000));
}

function istStamp(now: Date): string {
  const label = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(now);
  return `${label} IST`;
}

function readingOf(priceChange: number, oiChange: number): McxReading {
  if (Math.abs(priceChange) < 0.3 || oiChange === 0) return "Flat";
  if (priceChange > 0 && oiChange > 0) return "New longs";
  if (priceChange > 0) return "Shorts covering";
  if (oiChange > 0) return "New shorts";
  return "Longs leaving";
}

async function fetchText(url: string): Promise<string> {
  const response = await fetch(url, {
    headers: { "user-agent": USER_AGENT, accept: "text/html" },
    signal: AbortSignal.timeout(25_000),
  });
  if (!response.ok) throw new Error(`The commodity page returned HTTP ${response.status}.`);
  return response.text();
}

async function postJson(url: string, body: unknown): Promise<unknown> {
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "user-agent": USER_AGENT,
      accept: "application/json",
      "content-type": "application/json; charset=UTF-8",
      origin: "https://dhan.co",
      referer: "https://dhan.co/",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(25_000),
  });
  if (!response.ok) throw new Error(`The commodity history returned HTTP ${response.status}.`);
  return response.json();
}

function pageData(html: string): Record<string, unknown> {
  const marker = '<script id="__NEXT_DATA__" type="application/json">';
  const start = html.indexOf(marker);
  const end = start < 0 ? -1 : html.indexOf("</script>", start);
  if (start < 0 || end < 0) throw new Error("The commodity page did not include a futures book.");
  const parsed = asRecord(JSON.parse(html.slice(start + marker.length, end)));
  const props = asRecord(parsed?.props);
  const page = asRecord(props?.pageProps);
  const book = asRecord(page?.fnoData);
  if (!book) throw new Error("The commodity page did not include a futures book.");
  return book;
}

function quotesOf(book: Record<string, unknown>): Quote[] {
  const list = asRecord(book.flst);
  if (!list) return [];
  const quotes: Quote[] = [];
  for (const value of Object.values(list)) {
    const row = asRecord(value);
    if (!row) continue;
    const securityId = asNumber(row.sid);
    const last = asNumber(row.ltp);
    const previousClose = asNumber(row.pc);
    const expiryCode = asNumber(row.expcode);
    if (securityId === null || last === null || previousClose === null || expiryCode === null) continue;
    const oiChange = asNumber(row.oichng) ?? 0;
    const openInterest = asNumber(row.oi) ?? 0;
    const previousOi = asNumber(row.poi) ?? 0;
    quotes.push({
      name: typeof row.sym === "string" ? row.sym : "Futures",
      securityId,
      expiryCode,
      days: asNumber(row.daystoexp) ?? 0,
      last,
      previousClose,
      changePercent: previousClose > 0 ? (last / previousClose - 1) * 100 : asNumber(row.prch) ?? 0,
      volume: asNumber(row.vol) ?? 0,
      openInterest,
      oiChange,
      oiChangePercent: previousOi > 0 ? (oiChange / previousOi) * 100 : asNumber(row.oipchng) ?? 0,
      multiplier: asNumber(row.mtp) ?? 0,
      tick: asNumber(row.ticksize) ?? 1,
    });
  }
  return quotes;
}

function optionLabel(symbol: string): string | null {
  const match = symbol.match(/\b(\d{1,2})\s+([A-Z]{3})\b/);
  if (!match) return null;
  return `${Number(match[1])} ${match[2][0]}${match[2].slice(1).toLowerCase()}`;
}

function optionsOf(book: Record<string, unknown>): McxOptions | null {
  const list = asRecord(book.opsum);
  if (!list) return null;
  const rows = Object.values(list)
    .map((value) => asRecord(value))
    .filter((row): row is Record<string, unknown> => row !== null);
  const live = rows.filter((row) => (asNumber(row.daystoexp) ?? -1) >= 0);
  live.sort((a, b) => (asNumber(a.daystoexp) ?? 0) - (asNumber(b.daystoexp) ?? 0));
  const row = live[0];
  if (!row) return null;
  const pcr = asNumber(row.pcr);
  const atmIv = asNumber(row.atmiv);
  const maxPain = asNumber(row.mxpn_strk);
  const atmStrike = asNumber(row.atm_strike);
  const days = asNumber(row.daystoexp);
  if (pcr === null || atmIv === null || maxPain === null || atmStrike === null || days === null) return null;
  const symbol = typeof row.d_sym === "string" ? row.d_sym : "";
  return {
    label: optionLabel(symbol) ?? `${days} days`,
    days,
    pcr: round(pcr),
    atmIv: round(atmIv, 1),
    maxPain,
    atmStrike,
    putStrike: asNumber(row.oi_support),
    callStrike: asNumber(row.oi_resist),
    callChangePercent: asNumber(row.tcoi_pchng) === null ? null : round(asNumber(row.tcoi_pchng) ?? 0),
    putChangePercent: asNumber(row.tpoi_pchng) === null ? null : round(asNumber(row.tpoi_pchng) ?? 0),
  };
}

async function dailyBars(symbol: string, quote: Quote): Promise<Bar[]> {
  const end = Math.floor(Date.now() / 1000) + 86_400;
  const start = end - 80 * 86_400;
  const payload = await postJson(HISTORY, {
    EXCH: "MCX",
    SEG: "M",
    INST: "FUTCOM",
    SEC_ID: quote.securityId,
    SYM: symbol,
    EXPCODE: quote.expiryCode,
    START: start,
    END: end,
    INTERVAL: "D",
  });
  const data = asRecord(asRecord(payload)?.data);
  const opens = Array.isArray(data?.o) ? data.o : [];
  const highs = Array.isArray(data?.h) ? data.h : [];
  const lows = Array.isArray(data?.l) ? data.l : [];
  const closes = Array.isArray(data?.c) ? data.c : [];
  const volumes = Array.isArray(data?.v) ? data.v : [];
  const times = Array.isArray(data?.t) ? data.t : [];
  const interest = Array.isArray(data?.oi) ? data.oi : [];
  const bars: Bar[] = [];
  for (let i = 0; i < closes.length; i += 1) {
    const close = asNumber(closes[i]);
    const high = asNumber(highs[i]);
    const low = asNumber(lows[i]);
    const open = asNumber(opens[i]);
    const time = asNumber(times[i]);
    const oi = asNumber(interest[i]);
    if (close === null || high === null || low === null || open === null || time === null || oi === null) continue;
    bars.push({ time, open, high, low, close, volume: asNumber(volumes[i]) ?? 0, oi });
  }
  bars.sort((a, b) => a.time - b.time);
  return bars;
}

async function sessionRange(quote: Quote): Promise<{ open: number; high: number; low: number } | null> {
  const payload = await postJson(SESSION, {
    Data: { Exch: "MCX", Seg: "M", Inst: "FUTCOM", Timeinterval: "1440", Secid: quote.securityId },
  });
  const rows = asRecord(payload)?.data;
  if (!Array.isArray(rows) || rows.length === 0) return null;
  const today = istDate(Date.now() / 1000);
  let chosen: { open: number; high: number; low: number; time: number } | null = null;
  for (const value of rows) {
    const row = asRecord(value);
    if (!row) continue;
    const time = asNumber(row.st) ?? asNumber(row.et);
    const open = asNumber(row.o);
    const high = asNumber(row.h);
    const low = asNumber(row.l);
    if (time === null || open === null || high === null || low === null) continue;
    if (istDate(time) !== today) continue;
    if (!chosen || time > chosen.time) chosen = { open, high, low, time };
  }
  return chosen ? { open: chosen.open, high: chosen.high, low: chosen.low } : null;
}

function dayLevels(session: Bar, price: number): McxLevels {
  const high = session.high;
  const low = session.low;
  const close = session.close;
  const pivot = (high + low + close) / 3;
  const resistance1 = 2 * pivot - low;
  const support1 = 2 * pivot - high;
  const span = high - low;
  const resistance2 = pivot + span;
  const support2 = pivot - span;
  const named = [
    { name: "Resistance 2", price: round(resistance2) },
    { name: "Resistance 1", price: round(resistance1) },
    { name: "Previous high", price: round(high) },
    { name: "Pivot", price: round(pivot) },
    { name: "Previous close", price: round(close) },
    { name: "Previous low", price: round(low) },
    { name: "Support 1", price: round(support1) },
    { name: "Support 2", price: round(support2) },
  ];
  const spot = round(price);
  const levels: McxLevel[] = named.map((level) => ({
    name: level.name,
    price: level.price,
    side: spot > level.price ? "support" : spot < level.price ? "resistance" : "at",
  }));
  const below = levels.filter((level) => level.price < spot);
  const above = levels.filter((level) => level.price > spot);
  const nearestSupport = below.length === 0 ? null : below.reduce((best, level) => (level.price > best.price ? level : best));
  const nearestResistance = above.length === 0 ? null : above.reduce((best, level) => (level.price < best.price ? level : best));
  return {
    sessionDate: istDayLabel(session.time),
    previousHigh: round(high),
    previousLow: round(low),
    previousClose: round(close),
    pivot: round(pivot),
    resistance1: round(resistance1),
    resistance2: round(resistance2),
    support1: round(support1),
    support2: round(support2),
    nearestSupport: nearestSupport ? { name: nearestSupport.name, price: nearestSupport.price } : null,
    nearestResistance: nearestResistance ? { name: nearestResistance.name, price: nearestResistance.price } : null,
    levels,
    note: LEVEL_NOTE,
  };
}

function completedSessions(bars: Bar[]): { session: Bar | null; days: McxSession[] } {
  if (bars.length === 0) return { session: null, days: [] };
  const today = istDate(Date.now() / 1000);
  const last = bars[bars.length - 1];
  const sessionIndex = istDate(last.time) === today ? bars.length - 2 : bars.length - 1;
  if (sessionIndex < 0) return { session: null, days: [] };
  const window = bars.slice(Math.max(0, sessionIndex - 3), sessionIndex + 1);
  const days: McxSession[] = [];
  for (let i = 1; i < window.length; i += 1) {
    const previous = window[i - 1];
    const current = window[i];
    const priceChange = previous.close > 0 ? (current.close / previous.close - 1) * 100 : 0;
    const oiChange = current.oi - previous.oi;
    const oiChangePercent = previous.oi > 0 ? (oiChange / previous.oi) * 100 : 0;
    days.push({
      date: istDayLabel(current.time),
      close: round(current.close),
      priceChange: round(priceChange),
      oiChange: round(oiChange, 0),
      oiChangePercent: round(oiChangePercent),
      reading: readingOf(priceChange, oiChange),
    });
  }
  return { session: bars[sessionIndex], days: days.slice(-3) };
}

function completedNote(days: McxSession[]): string {
  if (days.length === 0) return "A prior completed session is not in the daily history yet.";
  const shorts = days.filter((day) => day.reading === "New shorts").length;
  const longs = days.filter((day) => day.reading === "New longs").length;
  if (shorts >= 2) return `New shorts on ${shorts} of the last ${days.length} completed sessions.`;
  if (longs >= 2) return `New longs on ${longs} of the last ${days.length} completed sessions.`;
  return `The last ${days.length} completed sessions do not repeat one reading.`;
}

function contractRow(quote: Quote, active: boolean): McxContract {
  return {
    name: quote.name,
    days: quote.days,
    last: round(quote.last),
    changePercent: round(quote.changePercent),
    volume: quote.volume,
    openInterest: quote.openInterest,
    oiChange: round(quote.oiChange, 0),
    oiChangePercent: round(quote.oiChangePercent),
    reading: readingOf(quote.changePercent, quote.oiChange),
    active,
  };
}

async function loadCommodity(entry: BookEntry): Promise<McxCommodity> {
  const failed = (error: string): McxCommodity => ({
    slug: entry.slug,
    name: entry.name,
    unit: entry.unit,
    contract: entry.name,
    last: 0,
    changePercent: 0,
    previousClose: 0,
    volume: 0,
    openInterest: 0,
    oiChange: 0,
    oiChangePercent: 0,
    days: 0,
    multiplier: 0,
    lotLabel: null,
    lotValue: null,
    sessionReading: "Flat",
    sessionOpen: null,
    sessionHigh: null,
    sessionLow: null,
    completed: [],
    shortDays: 0,
    longDays: 0,
    completedNote: error,
    levels: null,
    options: null,
    contracts: [],
    error,
  });
  try {
    const html = await fetchText(`${PAGE}/${entry.page}-futures-summary/`);
    const book = pageData(html);
    const quotes = quotesOf(book);
    if (quotes.length === 0) return failed(`${entry.name} did not return a futures contract.`);
    const active = quotes.reduce((best, quote) => (quote.volume > best.volume ? quote : best));
    const [bars, range] = await Promise.all([
      dailyBars(entry.symbol, active).catch(() => [] as Bar[]),
      sessionRange(active).catch(() => null),
    ]);
    const { session, days } = completedSessions(bars);
    const high = range ? Math.max(range.high, active.last) : null;
    const low = range ? Math.min(range.low, active.last) : null;
    const knownSize = entry.size && entry.size.multiplier === active.multiplier ? entry.size.label : null;
    return {
      slug: entry.slug,
      name: entry.name,
      unit: entry.unit,
      contract: active.name,
      last: round(active.last),
      changePercent: round(active.changePercent),
      previousClose: round(active.previousClose),
      volume: active.volume,
      openInterest: active.openInterest,
      oiChange: round(active.oiChange, 0),
      oiChangePercent: round(active.oiChangePercent),
      days: active.days,
      multiplier: active.multiplier,
      lotLabel: knownSize,
      lotValue: active.multiplier > 1 ? Math.round(active.last * active.multiplier) : null,
      sessionReading: readingOf(active.changePercent, active.oiChange),
      sessionOpen: range ? round(range.open) : null,
      sessionHigh: high === null ? null : round(high),
      sessionLow: low === null ? null : round(low),
      completed: days,
      shortDays: days.filter((day) => day.reading === "New shorts").length,
      longDays: days.filter((day) => day.reading === "New longs").length,
      completedNote: completedNote(days),
      levels: session ? dayLevels(session, active.last) : null,
      options: optionsOf(book),
      contracts: quotes
        .slice()
        .sort((a, b) => a.days - b.days)
        .map((quote) => contractRow(quote, quote.securityId === active.securityId)),
      error: null,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : `${entry.name} did not load.`;
    return failed(message);
  }
}

export async function mcxReport(now = new Date()): Promise<McxReport | McxFailure> {
  try {
    const commodities = await Promise.all(BOOK.map((entry) => loadCommodity(entry)));
    if (commodities.every((commodity) => commodity.error)) {
      return { ok: false, error: commodities[0]?.error || "The MCX book did not load." };
    }
    return {
      ok: true,
      ruleVersion: MCX_RULE,
      builtAt: now.toISOString(),
      asOf: istStamp(now),
      note: "Crude oil, natural gas, and gold on MCX. The active contract is the futures month with the most volume. Day levels use the previous completed session and the same pivot as the NSE board. A new short is a lower close with open interest up. A new long is a higher close with open interest up. The session-so-far reading uses the live price against the previous close. The MCX session runs until 23:30 IST. Quotes, open interest, and the option summary come from the public Dhan commodity pages. Daily bars are that contract's history. This is a research brief, not an order.",
      commodities,
    };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "The MCX book did not load." };
  }
}
