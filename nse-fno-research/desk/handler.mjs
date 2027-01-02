import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadModule } from "./load.mjs";
import { listArchive, readArchive, readCache, seedArchive, writeArchive, writeCache } from "./store.mjs";
import { tickerReport } from "./ticker.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(here, "public");

const runs = new Map();
const freshAt = new Map();

function freshDue(key) {
  const last = freshAt.get(key) || 0;
  if (Date.now() - last < 30_000) return false;
  freshAt.set(key, Date.now());
  return true;
}

function json(status, body) {
  return Response.json(body, {
    status,
    headers: { "cache-control": "no-store" },
  });
}

async function researchReport(symbol) {
  const market = await loadModule("bot/lib/market.ts");
  const moneycontrol = await loadModule("bot/lib/moneycontrol.ts");
  const stage = await loadModule("bot/lib/stage2.ts");
  const chain = await loadModule("bot/lib/optionchain.ts");
  const volume = await loadModule("bot/lib/volume.ts");
  const resolved = market.resolveSymbol(symbol);
  const briefPromise = "ok" in resolved
    ? Promise.resolve(resolved)
    : resolved.kind === "index"
      ? Promise.resolve({
          ok: true,
          applicable: false,
          symbol: resolved.input,
          reason: "An index does not have company news, bulk deals, or large deals. Ask for an NSE stock symbol.",
        })
      : moneycontrol.companyBrief(resolved.input);
  const screenPromise = "ok" in resolved ? Promise.resolve(resolved) : stage.stageScreenFor(resolved);
  const chainPromise = "ok" in resolved ? Promise.resolve(resolved) : chain.optionChainFor(resolved);
  const volumePromise = volume.volumeDecision(symbol);
  const [technicals, results, brief, screen, optionChain, volumeReport] = await Promise.all([
    market.marketTechnicals(symbol),
    market.publishedResults(symbol),
    briefPromise,
    screenPromise,
    chainPromise,
    volumePromise,
  ]);
  return {
    ok: true,
    market: { result: technicals },
    results: { result: results },
    brief,
    screen,
    optionChain,
    volume: volumeReport,
  };
}

async function readBody(request) {
  const raw = await request.text();
  if (raw.length > 32_000) {
    const error = new Error("Body is too large.");
    error.status = 413;
    throw error;
  }
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    const error = new Error("Send a JSON object.");
    error.status = 400;
    throw error;
  }
}

function once(key, work) {
  const current = runs.get(key);
  if (current) return current;
  const pending = work().finally(() => runs.delete(key));
  runs.set(key, pending);
  return pending;
}

function rangeStale(saved) {
  const built = Date.parse(saved.builtAt);
  return !Number.isFinite(built) || Date.now() - built > 6 * 60 * 60 * 1000;
}

async function withEntries(scan) {
  if (!scan?.buys || !scan?.sells || !scan.sessionDate) return scan;
  const candle = await loadModule("bot/lib/candleentry.ts");
  return candle.attachPremarketEntries(scan);
}

export async function runPremarket() {
  return once("preopen", async () => {
    const preopen = await loadModule("bot/lib/preopen.ts");
    const scan = await preopen.premarketScan();
    if (scan.ok) {
      const body = { ...scan, savedAt: new Date().toISOString() };
      const saved = await readCache("preopen");
      const savedHasNames = saved?.sessionDate === scan.sessionDate && ((saved.buys?.length || 0) + (saved.sells?.length || 0) > 0);
      if (preopen.premarketThin(scan) && savedHasNames) return saved;
      await writeArchive(body);
      if (!saved?.sessionDate || scan.sessionDate >= saved.sessionDate || saved.ruleVersion !== preopen.PREMARKET_RULE) {
        await writeCache("preopen", body);
      }
    }
    return scan;
  });
}

export async function runMorning() {
  return once("morning", async () => {
    const morning = await loadModule("bot/lib/morning.ts");
    const report = await morning.morningReport();
    if (report.ok) await writeCache("morning", { ...report, savedAt: new Date().toISOString() });
    return report;
  });
}

async function runRange() {
  return once("range", async () => {
    const range = await loadModule("bot/lib/range.ts");
    const report = await range.yearRangeReport();
    if (report.ok) await writeCache("range", { ...report, savedAt: new Date().toISOString() });
    return report;
  });
}

async function runPatterns() {
  return once("patterns", async () => {
    const patterns = await loadModule("bot/lib/patterns.ts");
    const report = await patterns.patternReport();
    if (report.ok) await writeCache("patterns", { ...report, savedAt: new Date().toISOString() });
    return report;
  });
}

async function runSar() {
  return once("sar", async () => {
    const sar = await loadModule("bot/lib/sar.ts");
    const report = await sar.sarReport();
    if (report.ok) await writeCache("sar", { ...report, savedAt: new Date().toISOString() });
    return report;
  });
}

async function runSarHour() {
  return once("sar-hour", async () => {
    const sar = await loadModule("bot/lib/sar.ts");
    const saved = await readCache("sar");
    const report = !saved || saved.ruleVersion !== sar.SAR_RULE ? await runSar() : saved;
    if (!report?.ok) return report ?? { ok: false, error: "The Parabolic SAR scan is not ready." };
    const uptrend = report.uptrend || [];
    const downtrend = report.downtrend || [];
    await sar.attachHourChecks([...uptrend, ...downtrend]);
    const started = sar.startedTodayRows([...uptrend, ...downtrend]);
    const alerts = started.map((row) => {
      const option = row.strike.side === "call" ? "Call" : "Put";
      const trend = row.hour.side === "up" ? "uptrend" : "downtrend";
      return `${row.symbol} ${option} ${row.strike.enterStrike} price ${row.hour.price} 1-hour ${trend} started today. ${row.hour.reading}. Entry ${row.hour.entryValue}. Exit ${row.hour.exitValue} when the trend vanishes.`;
    });
    const next = { ...report, alerts, uptrend, downtrend, started, hourAt: new Date().toISOString() };
    await writeCache("sar", next);
    return { ok: true, alerts, uptrend, downtrend, started, hourAt: next.hourAt };
  });
}

async function runGrowth() {
  return once("growth", async () => {
    const growth = await loadModule("bot/lib/growth.ts");
    const report = await growth.growthReport();
    if (report.ok) await writeCache("growth", { ...report, savedAt: new Date().toISOString() });
    return report;
  });
}

async function runSectors() {
  return once("sectors", async () => {
    const sectors = await loadModule("bot/lib/sectors.ts");
    const report = await sectors.sectorReport();
    if (report.ok) await writeCache("sectors", { ...report, savedAt: new Date().toISOString() });
    return report;
  });
}

async function runDirection() {
  return once("direction", async () => {
    const direction = await loadModule("bot/lib/direction.ts");
    const report = await direction.directionReport();
    if (report.ok) await writeCache("direction", { ...report, savedAt: new Date().toISOString() });
    return report;
  });
}

async function runProfileSignal() {
  return once("profile", async () => {
    const profile = await loadModule("bot/lib/profilesignal.ts");
    const report = await profile.profileSignalReport();
    if (report.ok) await writeCache("profile", { ...report, savedAt: new Date().toISOString() });
    return report;
  });
}

function profileSignalStale(saved) {
  const built = Date.parse(saved.builtAt);
  return !Number.isFinite(built) || Date.now() - built > 2 * 60 * 1000;
}

async function cachedBoard(request, key, ruleKey, modulePath, run, stale) {
  const url = new URL(request.url);
  if (url.searchParams.get("fresh") === "1" && freshDue(key)) {
    const report = await run();
    return json(report.ok === false ? 502 : 200, report);
  }
  const saved = await readCache(key);
  const mod = await loadModule(modulePath);
  if (!saved || saved.ruleVersion !== mod[ruleKey] || stale(saved, mod)) {
    const report = await run();
    return json(report.ok === false ? 502 : 200, report);
  }
  return json(200, saved);
}

export async function handleDesk(request, agent) {
  try {
    const url = new URL(request.url);
    if (request.method === "GET" && (url.pathname === "/" || url.pathname === "/index.html")) {
      const file = path.join(publicDir, "index.html");
      if (!existsSync(file)) return json(404, { ok: false, error: "Not found." });
      return new Response(readFileSync(file), {
        headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
      });
    }
    if (request.method === "GET" && (url.pathname === "/desk.js" || url.pathname === "/desk-workspace.js" || url.pathname === "/desk.css" || url.pathname === "/tokens.css")) {
      const file = url.pathname === "/desk.css" || url.pathname === "/tokens.css"
        ? path.join(here, "..", "app", url.pathname.slice(1))
        : path.join(here, "..", "public", url.pathname.slice(1));
      if (!existsSync(file)) return json(404, { ok: false, error: "Not found." });
      return new Response(readFileSync(file), {
        headers: {
          "content-type": url.pathname.endsWith(".css") ? "text/css; charset=utf-8" : "text/javascript; charset=utf-8",
          "cache-control": "no-store",
        },
      });
    }
    if (request.method === "GET" && url.pathname === "/api/health") {
      return json(200, { ok: true });
    }
    if (request.method === "GET" && url.pathname === "/api/ticker") {
      const report = await tickerReport();
      return json(report.ok ? 200 : 502, report);
    }
    if (request.method === "GET" && url.pathname === "/api/reversal") {
      const reversal = await loadModule("bot/lib/reversal.ts");
      const report = await reversal.reversalReport();
      return json(200, report);
    }
    if (request.method === "GET" && url.pathname === "/api/scan") {
      const chain = await loadModule("bot/lib/optionchain.ts");
      const scan = await chain.oiPatternScan(url.searchParams.get("fresh") === "1" && freshDue("scan"));
      return json(scan.ok === false ? 502 : 200, scan);
    }
    if (request.method === "GET" && url.pathname === "/api/morning") {
      const morning = await loadModule("bot/lib/morning.ts");
      const nextRunLabel = morning.morningLabel(morning.nextMorningAt(new Date()));
      if (url.searchParams.get("fresh") === "1" && freshDue("morning")) {
        const report = await runMorning();
        return json(report.ok === false ? 502 : 200, { ...report, nextRunLabel });
      }
      const saved = await readCache("morning");
      if (!saved || saved.ruleVersion !== morning.MORNING_RULE) {
        const report = await runMorning();
        return json(report.ok === false ? 502 : 200, { ...report, nextRunLabel });
      }
      return json(200, { ...saved, nextRunLabel });
    }
    if (request.method === "GET" && url.pathname === "/api/direction") {
      return cachedBoard(request, "direction", "DIRECTION_RULE", "bot/lib/direction.ts", runDirection, (saved, direction) => saved.sessions?.at(-1) !== direction.expectedSession(new Date()));
    }
    if (request.method === "GET" && url.pathname === "/api/patterns") {
      return cachedBoard(request, "patterns", "PATTERN_RULE", "bot/lib/patterns.ts", runPatterns, (saved) => rangeStale(saved));
    }
    if (request.method === "GET" && url.pathname === "/api/profile") {
      return cachedBoard(request, "profile", "PROFILE_SIGNAL_RULE", "bot/lib/profilesignal.ts", runProfileSignal, (saved) => profileSignalStale(saved));
    }
    if (request.method === "GET" && url.pathname === "/api/sar") {
      return cachedBoard(request, "sar", "SAR_RULE", "bot/lib/sar.ts", runSar, (saved) => rangeStale(saved));
    }
    if (request.method === "GET" && url.pathname === "/api/sar-hour") {
      const report = await runSarHour();
      return json(report?.ok === false ? 502 : 200, report);
    }
    if (request.method === "GET" && url.pathname === "/api/growth") {
      return cachedBoard(request, "growth", "GROWTH_RULE", "bot/lib/growth.ts", runGrowth, (saved) => rangeStale(saved));
    }
    if (request.method === "GET" && url.pathname === "/api/sectors") {
      return cachedBoard(request, "sectors", "SECTOR_RULE", "bot/lib/sectors.ts", runSectors, (saved) => rangeStale(saved));
    }
    if (request.method === "GET" && url.pathname === "/api/range") {
      return cachedBoard(request, "range", "RANGE_RULE", "bot/lib/range.ts", runRange, (saved) => rangeStale(saved));
    }
    if (request.method === "GET" && url.pathname === "/api/preopen") {
      await seedArchive();
      const preopen = await loadModule("bot/lib/preopen.ts");
      const nextRunLabel = preopen.premarketLabel(preopen.nextPremarketAt(new Date()));
      const archive = await listArchive();
      const wanted = url.searchParams.get("date");
      if (wanted) {
        const savedDay = await readArchive(wanted);
        if (!savedDay) {
          return json(404, { ok: false, error: `No premarket scan is archived for ${wanted}.`, archive, nextRunLabel });
        }
        return json(200, await withEntries({ ...preopen.attachSectors(savedDay), archive, nextRunLabel, archived: true }));
      }
      if (url.searchParams.get("fresh") === "1" && freshDue("preopen")) {
        const scan = await runPremarket();
        const body = { ...scan, archive: await listArchive(), nextRunLabel };
        return json(scan.ok === false ? 502 : 200, scan.ok ? await withEntries(body) : body);
      }
      let saved = await readCache("preopen");
      if (!saved?.buys || !saved?.sells) {
        const scan = await runPremarket();
        if (scan.ok) saved = await readCache("preopen");
        else if (!saved) return json(502, { ...scan, archive, nextRunLabel });
      }
      if (preopen.premarketThin(saved) && preopen.premarketDue(new Date()) && freshDue("preopen-thin")) {
        const scan = await runPremarket();
        if (scan.ok) saved = await readCache("preopen");
      }
      if (saved?.buys && saved?.sells) {
        return json(200, await withEntries({ ...preopen.attachSectors(saved), archive: await listArchive(), nextRunLabel }));
      }
      return json(200, {
        ok: true,
        ready: false,
        nextRunLabel,
        archive,
        note: "The premarket scan runs at 09:10 IST on weekdays. Each session's Buy and Sell lists are saved on this desk.",
      });
    }
    if (request.method === "POST" && url.pathname === "/api/research") {
      const body = await readBody(request);
      const symbol = typeof body.symbol === "string" ? body.symbol.trim() : "";
      if (!symbol) return json(400, { ok: false, error: "Enter a symbol." });
      return json(200, await researchReport(symbol));
    }
    if (request.method === "POST" && url.pathname === "/api/note") {
      const body = await readBody(request);
      const note = await loadModule("bot/lib/note.ts");
      const question = typeof body.message === "string" ? body.message.split("\n")[0] : "";
      const symbol = note.pickResearchSymbol(body.symbol, question);
      if (!symbol) return json(400, { ok: false, error: "Name an NSE symbol, such as SWIGGY or NIFTY." });
      const report = await researchReport(symbol);
      const market = report.market?.result;
      if (!market || market.ok === false) {
        return json(502, { ok: false, error: market?.error || "The quote did not load." });
      }
      return json(200, {
        ok: true,
        symbol,
        source: "desk",
        text: note.researchNote(report, typeof body.message === "string" ? body.message : ""),
      });
    }
    if (request.method === "POST" && url.pathname === "/api/session") {
      if (!agent) return json(503, { ok: false, error: "Written notes need the research agent. The boards on this desk still load." });
      await agent.ensure();
      const body = await readBody(request);
      const message = typeof body.message === "string" ? body.message.trim() : "";
      if (!message) return json(400, { ok: false, error: "Enter a question." });
      const sessionId = typeof body.sessionId === "string" ? body.sessionId : "";
      const target = sessionId
        ? `${agent.url}/v1/session/${encodeURIComponent(sessionId)}`
        : `${agent.url}/v1/session`;
      const payload = { message };
      if (typeof body.continuationToken === "string" && body.continuationToken) {
        payload.continuationToken = body.continuationToken;
      }
      const response = await fetch(target, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(120_000),
      });
      return new Response(await response.text(), {
        status: response.status,
        headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
      });
    }
    if (request.method === "GET" && url.pathname === "/api/stream") {
      if (!agent) return json(503, { ok: false, error: "Written notes need the research agent. The boards on this desk still load." });
      await agent.ensure();
      const sessionId = url.searchParams.get("sessionId") || "";
      const startIndex = url.searchParams.get("startIndex") || "0";
      if (!/^ses_[A-Za-z0-9_-]+$/.test(sessionId)) return json(400, { ok: false, error: "Missing session." });
      if (!/^\d+$/.test(startIndex)) return json(400, { ok: false, error: "Bad start index." });
      const upstream = await fetch(
        `${agent.url}/v1/session/${encodeURIComponent(sessionId)}/stream?startIndex=${startIndex}`,
        { headers: { accept: "application/x-ndjson" } },
      );
      return new Response(upstream.body, {
        status: upstream.status,
        headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-cache" },
      });
    }
    return json(404, { ok: false, error: "Not found." });
  } catch (error) {
    const status = error && typeof error.status === "number" ? error.status : 502;
    return json(status, { ok: false, error: error instanceof Error ? error.message : "Desk request failed." });
  }
}
