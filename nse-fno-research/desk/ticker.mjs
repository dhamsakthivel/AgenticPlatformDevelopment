// Delayed index and commodity prints for the desk ticker.
// Yahoo Finance is the same delayed source the morning brief already uses.

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36";

export const TICKER_INSTRUMENTS = [
  { id: "nifty", label: "Nifty 50", yahoo: "^NSEI" },
  { id: "banknifty", label: "Bank Nifty", yahoo: "^NSEBANK" },
  { id: "sensex", label: "Sensex", yahoo: "^BSESN" },
  { id: "finnifty", label: "Finnifty", yahoo: "NIFTY_FIN_SERVICE.NS" },
  { id: "midcpnifty", label: "Midcap Nifty", yahoo: "NIFTY_MID_SELECT.NS" },
  { id: "nasdaq", label: "Nasdaq", yahoo: "^IXIC" },
  { id: "spx", label: "S&P 500", yahoo: "^GSPC" },
  { id: "nikkei", label: "Nikkei", yahoo: "^N225" },
  { id: "gold", label: "Gold", yahoo: "GC=F" },
  { id: "silver", label: "Silver", yahoo: "SI=F" },
  { id: "copper", label: "Copper", yahoo: "HG=F" },
  { id: "brent", label: "Brent", yahoo: "BZ=F" },
];

function istLabel(seconds) {
  if (!seconds) return null;
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(seconds * 1000));
}

async function quote(instrument) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(instrument.yahoo)}?interval=1d&range=1mo&includePrePost=false`;
  const response = await fetch(url, {
    headers: { "user-agent": USER_AGENT, accept: "application/json" },
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) {
    return { ...instrument, ok: false, error: `Yahoo returned HTTP ${response.status}.` };
  }
  const body = await response.json();
  const result = body?.chart?.result?.[0];
  const closes = result?.indicators?.quote?.[0]?.close;
  const stamps = result?.timestamp;
  if (!Array.isArray(closes) || !Array.isArray(stamps)) {
    return { ...instrument, ok: false, error: "No daily closes returned." };
  }
  const points = [];
  for (let index = 0; index < closes.length; index += 1) {
    const close = closes[index];
    if (typeof close === "number" && Number.isFinite(close) && close > 0) {
      points.push({ close, time: stamps[index] });
    }
  }
  const meta = result?.meta || {};
  const metaPrice = meta.regularMarketPrice;
  const metaPrev = meta.chartPreviousClose;
  const last = points[points.length - 1];
  const priorClose = points.length >= 2
    ? points[points.length - 2].close
    : (typeof metaPrev === "number" && Number.isFinite(metaPrev) && metaPrev > 0 ? metaPrev : null);
  const level = typeof metaPrice === "number" && Number.isFinite(metaPrice)
    ? metaPrice
    : (last ? last.close : null);
  if (level == null || priorClose == null) {
    return { ...instrument, ok: false, error: "Not enough daily closes." };
  }
  const change = level - priorClose;
  const changePercent = (change / priorClose) * 100;
  const metaTime = meta.regularMarketTime;
  return {
    id: instrument.id,
    label: instrument.label,
    yahoo: instrument.yahoo,
    ok: true,
    level,
    previousClose: priorClose,
    change,
    changePercent,
    asOf: istLabel(typeof metaTime === "number" ? metaTime : last?.time),
    source: "Yahoo Finance",
    delay: "Quotes can be delayed.",
  };
}

export async function tickerReport() {
  const rows = await Promise.all(TICKER_INSTRUMENTS.map(async (instrument) => {
    try {
      return await quote(instrument);
    } catch (error) {
      return {
        id: instrument.id,
        label: instrument.label,
        yahoo: instrument.yahoo,
        ok: false,
        error: error instanceof Error ? error.message : "The quote did not load.",
      };
    }
  }));
  const loaded = rows.filter((row) => row.ok);
  return {
    ok: loaded.length > 0,
    asOf: loaded.find((row) => row.asOf)?.asOf || null,
    source: "Yahoo Finance",
    delay: "Quotes can be delayed. They are not the NSE live feed.",
    rows,
  };
}
