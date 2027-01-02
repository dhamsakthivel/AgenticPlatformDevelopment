// Written research note from the figures the desk already loaded.
// Every number comes from those tool results. Missing figures stay missing.

const INDEXES = ["BANKNIFTY", "FINNIFTY", "MIDCPNIFTY", "INDIAVIX", "NIFTY", "SENSEX"];
const SKIP = new Set([
  "A", "ANALYSIS", "AN", "AND", "ASK", "BOARD", "CALCULATED", "CONTEXT", "COVER", "DATA", "DESK", "DO", "F",
  "F&O", "FIGURES", "FOR", "FROM", "IN", "INTERPRETATION", "INVENT", "IS", "IT", "METRICS", "NAME",
  "NEWS", "NOT", "NOTE", "NSE", "O", "OF", "ON", "ONLY", "OR", "ORDERS", "PLACE", "PRICES",
  "PUBLISHED", "RESEARCH", "RESULTS", "RETURNED", "SELECTED", "SEPARATE", "SOURCE", "STAY",
  "TECHNICAL", "TECHNICALS", "THE", "THIS", "TO", "TOOLS", "TREND", "UNDERLYING", "USE",
  "WRITE", "WRITTEN",
]);

type Rec = Record<string, unknown>;

function rec(value: unknown): Rec | null {
  return value && typeof value === "object" ? (value as Rec) : null;
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function num(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  const n = Number(value);
  if (!Number.isFinite(n)) return "—";
  return n.toLocaleString("en-IN", { maximumFractionDigits: 2 });
}

function failed(rules: unknown): string[] {
  if (!Array.isArray(rules)) return [];
  return rules
    .map((rule) => rec(rule))
    .filter((rule): rule is Rec => rule !== null && rule.pass === false)
    .map((rule) => `${text(rule.label) || "Rule"}: ${text(rule.detail) || "failed"}`);
}

export function pickResearchSymbol(explicit: unknown, message: unknown): string {
  const named = typeof explicit === "string" ? explicit.trim().toUpperCase() : "";
  if (named && named !== "THE SELECTED UNDERLYING" && /^[A-Z0-9.^&_-]{1,32}$/.test(named)) return named;
  const source = typeof message === "string" ? message : "";
  const upper = source.toUpperCase();
  for (const name of INDEXES) {
    if (new RegExp(`\\b${name}\\b`).test(upper)) return name;
  }
  const asked = source.match(/\bfor\s+([A-Za-z][A-Za-z0-9&.-]{1,19})\b/);
  if (asked && !SKIP.has(asked[1].toUpperCase())) return asked[1].toUpperCase();
  const caps = source.match(/\b[A-Z][A-Z0-9&.-]{1,19}\b/g) || [];
  for (const token of caps) {
    if (!SKIP.has(token)) return token;
  }
  return "";
}

export function researchNote(report: unknown, question = ""): string {
  const body = rec(report) || {};
  const marketWrap = rec(body.market);
  const market = rec(marketWrap?.result) || rec(body.market);
  const resultsWrap = rec(body.results);
  const results = rec(resultsWrap?.result) || rec(body.results);
  const brief = rec(body.brief);
  const screen = rec(body.screen);
  const chain = rec(body.optionChain);
  const symbol = text(market?.symbol) || text(results?.symbol) || "this name";
  const name = text(market?.name) || text(results?.name) || symbol;
  const lines: string[] = [];
  const asked = question.trim().split("\n")[0]?.trim() || "";
  if (asked) lines.push(`Question: ${asked}`, "");
  lines.push(`## ${name} (${symbol})`, "");

  if (!market || market.ok === false) {
    lines.push(`Price: ${text(market?.error) || "The quote did not load."}`);
  } else {
    const levels = rec(market.dayLevels);
    const range = rec(market.range20);
    const coverage = rec(market.coverage);
    lines.push(`Bias: ${text(market.trendDetail) || text(market.trend) || "—"}`);
    lines.push(`As of: ${text(market.asOf) || "—"}. ${text(coverage?.priceDelay)}`.trim());
    lines.push("");
    if (text(market.corporateAction)) lines.push(`Corporate action: ${text(market.corporateAction)}`);
    lines.push(`Last: ${num(market.price)} ${text(market.currency)} (${num(market.dayChangePercent)}% on the day)`.trim());
    lines.push(`Range: day ${num(market.dayLow)}–${num(market.dayHigh)}, 20 sessions ${num(range?.low)}–${num(range?.high)}, 52-week ${num(market.fiftyTwoWeekLow)}–${num(market.fiftyTwoWeekHigh)}`);
    if (!levels) {
      lines.push("Day levels: the prior session is missing.");
    } else {
      const support = rec(levels.nearestSupport);
      const resistance = rec(levels.nearestResistance);
      lines.push(
        `Day levels: ${text(levels.sessionDate) || "prior session"}. Nearest support ${support ? `${text(support.name)} ${num(support.price)}` : "none below the last price"}. Nearest resistance ${resistance ? `${text(resistance.name)} ${num(resistance.price)}` : "none above the last price"}. Pivot ${num(levels.pivot)}. Support 1 ${num(levels.support1)}. Resistance 1 ${num(levels.resistance1)}.`,
      );
    }
    lines.push(
      `Technicals: SMA20 ${num(market.sma20)}, SMA50 ${num(market.sma50)}, RSI14 ${num(market.rsi14)}, 5-session return ${num(market.return5d)}%, 21-session return ${num(market.return21d)}%, 63-session return ${num(market.return63d)}%, 20-session realized vol ${num(market.realizedVol20d)}%`,
    );
  }

  lines.push("");
  if (!results || results.ok === false) {
    lines.push(`Results: ${text(results?.error) || "Published results did not load."}`);
  } else if (results.applicable === false) {
    lines.push(`Results: ${text(results.reason) || "Company results do not apply."}`);
  } else {
    const history = Array.isArray(results.history) ? results.history : [];
    if (!history.length) lines.push("Results: no quarterly EPS rows were returned.");
    else {
      lines.push("Results:");
      for (const row of history) {
        const quarter = rec(row);
        if (!quarter) continue;
        lines.push(`- ${text(quarter.quarter) || "Quarter"}: EPS actual ${num(quarter.epsActual)}, EPS estimate ${num(quarter.epsEstimate)}, surprise ${num(quarter.surprisePercent)}%`);
      }
    }
    const next = rec(results.nextEarnings);
    if (!next || !text(next.date)) lines.push("Next earnings date: none returned.");
    else lines.push(`Next earnings date: ${text(next.date)}${next.isEstimate ? " (estimate)" : ""}.`);
  }

  lines.push("");
  if (!brief || brief.ok === false) {
    lines.push(`News: ${text(brief?.error) || "Headlines did not load."}`);
  } else if (brief.applicable === false) {
    lines.push(`News: ${text(brief.reason) || "Company news does not apply."}`);
  } else {
    const news = Array.isArray(brief.news) ? brief.news : [];
    if (!news.length) lines.push("News: Moneycontrol returned no headlines.");
    else {
      lines.push("News:");
      for (const item of news) {
        const row = rec(item);
        if (!row) continue;
        lines.push(`- ${text(row.date) || "Date missing"}: ${text(row.headline)}`);
      }
    }
  }

  lines.push("");
  if (!screen || screen.ok === false) {
    lines.push(`Stage 2: ${text(screen?.error) || "The Stage 2 screen did not load."}`);
  } else if (screen.applicable === false) {
    lines.push(`Stage 2: ${text(screen.reason) || "The Stage 2 screen does not apply."}`);
  } else {
    lines.push(`Stage 2: ${text(screen.verdict) || "—"}. ${text(screen.verdictDetail)}`.trim());
    const template = rec(screen.template);
    const fundamentals = rec(screen.fundamentals);
    const entry = rec(screen.entry);
    const missed = failed(template?.rules);
    if (template?.pass === false) {
      lines.push("Failed template rules:");
      for (const rule of missed) lines.push(`- ${rule}`);
    } else if (fundamentals?.pass === false) {
      lines.push("Failed earnings rules:");
      for (const rule of failed(fundamentals.rules)) lines.push(`- ${rule}`);
    } else if (template?.pass === true && fundamentals?.pass === true) {
      lines.push(`Entry: ${text(entry?.state) || "none"}. ${entry?.pass === true ? "Fresh breakout." : "Not a fresh breakout."}`);
    }
  }

  lines.push("");
  if (!chain || chain.ok === false) {
    lines.push(`Open interest: ${text(chain?.error) || "The option chain did not load."}`);
  } else if (chain.applicable === false) {
    lines.push(`Open interest: ${text(chain.reason) || "The option chain does not apply."}`);
  } else {
    lines.push(`Open interest: ${text(chain.bias) || "—"}. ${text(chain.biasDetail)}`.trim());
    lines.push(`Expiry ${text(chain.expiry) || "—"}, as of ${text(chain.asOf) || "—"}. Call OI ${num(chain.callOi)}, put OI ${num(chain.putOi)}, PCR ${num(chain.pcr)}.`);
    const strikes = Array.isArray(chain.strikes) ? chain.strikes : [];
    const atm = strikes.map((row) => rec(row)).find((row) => row?.atTheMoney === true);
    if (atm) lines.push(`At-the-money strike: ${num(atm.strike)}.`);
    if (strikes.length) {
      lines.push("Strikes:");
      for (const item of strikes) {
        const row = rec(item);
        if (!row) continue;
        lines.push(`- ${num(row.strike)}: call OI ${num(row.callOi)}, put OI ${num(row.putOi)}`);
      }
    }
    const buy = rec(chain.optionBuy);
    if (!buy || text(buy.side) === "none" || !text(buy.side)) {
      lines.push(`Option buy: no option buy is suggested. ${text(buy?.reason)}`.trim());
    } else {
      lines.push(
        `Option buy: ${text(buy.side)}, expiry ${text(buy.expiry) || "—"}, ${num(buy.daysToExpiry)} days left, strike ${num(buy.strike)}, premium ${num(buy.premium)}, delta ${num(buy.delta)}, theta ${num(buy.theta)}, vega ${num(buy.vega)}, gamma ${num(buy.gamma)}. ${text(buy.reason)}`.trim(),
      );
    }
  }

  lines.push("");
  if (brief && brief.ok !== false && brief.applicable !== false) {
    const window = text(brief.bulkWindow) || "the last 5 calendar days";
    const bulk = Array.isArray(brief.bulkDeals) ? brief.bulkDeals : [];
    if (!bulk.length) lines.push(`Bulk deals: Moneycontrol shows none in ${window}.`);
    else {
      lines.push(`Bulk deals in ${window}:`);
      for (const item of bulk) {
        const row = rec(item);
        if (!row) continue;
        lines.push(`- ${text(row.client) || "Client"} ${text(row.side)} ${num(row.quantity)} at ${num(row.price)}`);
      }
    }
    if (text(brief.largeError)) lines.push(`Large deals: ${text(brief.largeError)}`);
    else {
      const large = (Array.isArray(brief.largeDeals) ? brief.largeDeals : [])
        .map((item) => rec(item))
        .filter((row): row is Rec => Boolean(row));
      if (!large.length) lines.push(`Large deals: Moneycontrol shows none in ${window}.`);
      else {
        const ranked = [...large].sort((a, b) => Number(b.valueCrore || 0) - Number(a.valueCrore || 0));
        const shown = ranked.length > 8 ? ranked.slice(0, 8) : ranked;
        lines.push(ranked.length > 8 ? `Large deals: ${ranked.length} in ${window}. The 8 largest:` : `Large deals in ${window}:`);
        for (const row of shown) {
          lines.push(`- ${text(row.time) || "Time missing"} ${text(row.exchange)} ${num(row.quantity)} at ${num(row.price)}, ${num(row.valueCrore)} crore`);
        }
      }
    }
  }

  const sma = market && market.ok !== false ? num(market.sma20) : "—";
  const range = rec(market?.range20);
  lines.push("");
  lines.push("Outside this feed: futures basis, lot size, and the F&O ban list.");
  lines.push(`What would change the view: a close through SMA20 at ${sma}, or a close outside the 20-session range ${num(range?.low)}–${num(range?.high)}.`);
  lines.push("");
  lines.push("This is research context, not investment advice or a trade recommendation.");
  return lines.join("\n");
}
