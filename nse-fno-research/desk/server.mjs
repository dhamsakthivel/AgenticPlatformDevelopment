// Local research desk. It serves the page and proxies to this agent.
import { spawn } from "node:child_process";
import { createReadStream, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";

const here = path.dirname(fileURLToPath(import.meta.url));
const projectDir = path.resolve(here, "..");
const publicDir = path.join(here, "public");
const deskPort = Number(process.env.DESK_PORT || 4173);
const agentPort = Number(process.env.AGENT_PORT || 3921);
const agentUrl = (process.env.AGENT_URL || `http://127.0.0.1:${agentPort}`).replace(/\/$/, "");

let agentChild = null;
let agentLog = "";
const modules = new Map();

function moduleFile(rel) {
  return path.join(here, ".cache", rel.replace(/[\\/]/g, "_").replace(/\.ts$/, ".mjs"));
}

async function loadModule(rel) {
  const cached = modules.get(rel);
  if (cached) return cached;
  const sourcePath = path.join(projectDir, rel);
  const source = readFileSync(sourcePath, "utf8");
  let js = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
    fileName: sourcePath,
  }).outputText;
  const specs = [...js.matchAll(/from\s+["'](\.\/[^"']+)["']/g)].map((match) => match[1]);
  for (const spec of specs) {
    const depRel = path.posix.normalize(path.posix.join(path.posix.dirname(rel), spec));
    const dep = depRel.endsWith(".ts") ? depRel : `${depRel.replace(/\.js$/, "")}.ts`;
    await loadModule(dep);
    const href = pathToFileURL(moduleFile(dep)).href;
    js = js.replaceAll(`"${spec}"`, JSON.stringify(href)).replaceAll(`'${spec}'`, JSON.stringify(href));
  }
  const file = moduleFile(rel);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, js);
  const loaded = await import(pathToFileURL(file).href);
  modules.set(rel, loaded);
  return loaded;
}

function sendJson(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "content-length": Buffer.byteLength(payload),
  });
  res.end(payload);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > 32_000) {
        reject(Object.assign(new Error("Body is too large."), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(Object.assign(new Error("Send a JSON object."), { status: 400 }));
      }
    });
    req.on("error", reject);
  });
}

async function agentReachable() {
  try {
    const response = await fetch(`${agentUrl}/v1/info`, { signal: AbortSignal.timeout(1500) });
    return response.ok;
  } catch {
    return false;
  }
}

async function ensureAgent() {
  if (await agentReachable()) return;
  if (process.env.AGENT_URL) {
    throw new Error(`The agent at ${agentUrl} is not responding.`);
  }
  if (agentChild) return waitForAgent();
  const cli = path.join(projectDir, "node_modules", "@grok/agent-sdk", "dist", "bin", "agent-serve.js");
  const command = existsSync(cli) ? process.execPath : "npx";
  const args = existsSync(cli)
    ? [cli]
    : ["--yes", "@grok/agent-sdk@0.6.0"];
  args.push(
    "serve",
    "--dir",
    projectDir,
    "--mode",
    "single",
    "--dev",
    "--host",
    "127.0.0.1",
    "--port",
    String(agentPort),
    "--no-playground",
    "--no-docs",
  );
  let spawnError = null;
  agentChild = spawn(command, args, {
    cwd: projectDir,
    stdio: ["ignore", "pipe", "pipe"],
    env: process.env,
    windowsHide: true,
  });
  const remember = (chunk) => {
    agentLog = (agentLog + chunk.toString()).slice(-2000);
  };
  agentChild.stdout.on("data", remember);
  agentChild.stderr.on("data", remember);
  agentChild.on("error", (error) => {
    spawnError = error;
    agentLog = (agentLog + "\n" + error.message).slice(-2000);
    agentChild = null;
  });
  agentChild.on("exit", () => {
    agentChild = null;
  });
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (spawnError) throw new Error(`The agent did not start. ${spawnError.message}`);
    if (await agentReachable()) return;
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
  throw new Error(`The agent did not open its HTTP port in time. ${agentLog.trim()}`.trim());
}

async function waitForAgent() {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (!agentChild && agentLog) {
      throw new Error(`The agent did not start. ${agentLog.trim()}`);
    }
    if (await agentReachable()) return;
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
  throw new Error(`The agent did not open its HTTP port in time. ${agentLog.trim()}`.trim());
}

async function proxyStream(req, res, sessionId, startIndex) {
  const upstream = await fetch(
    `${agentUrl}/v1/session/${encodeURIComponent(sessionId)}/stream?startIndex=${startIndex}`,
    { headers: { accept: "application/x-ndjson" } },
  );
  res.writeHead(upstream.status, {
    "content-type": "application/x-ndjson; charset=utf-8",
    "cache-control": "no-cache",
  });
  if (!upstream.body) {
    res.end();
    return;
  }
  const reader = upstream.body.getReader();
  req.on("close", () => {
    reader.cancel().catch(() => {});
  });
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!res.write(Buffer.from(value))) {
      await new Promise((resolve) => res.once("drain", resolve));
    }
  }
  res.end();
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url || "/", "http://127.0.0.1");
    if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/index.html")) {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
      createReadStream(path.join(publicDir, "index.html")).pipe(res);
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/health") {
      sendJson(res, 200, { ok: true });
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/scan") {
      const chain = await loadModule("bot/lib/optionchain.ts");
      const scan = await chain.oiPatternScan(url.searchParams.get("fresh") === "1");
      sendJson(res, scan.ok === false ? 502 : 200, scan);
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/morning") {
      const morning = await loadModule("bot/lib/morning.ts");
      const nextRunLabel = morning.morningLabel(morning.nextMorningAt(new Date()));
      if (url.searchParams.get("fresh") === "1") {
        const report = await runMorning();
        sendJson(res, report.ok === false ? 502 : 200, { ...report, nextRunLabel });
        return;
      }
      const saved = readMorning();
      if (saved && saved.ruleVersion !== morning.MORNING_RULE) {
        const report = await runMorning();
        sendJson(res, report.ok === false ? 502 : 200, { ...report, nextRunLabel });
        return;
      }
      if (!saved) {
        sendJson(res, 200, {
          ok: true,
          ready: false,
          nextRunLabel,
          note: "The morning brief runs at 08:45 IST on weekdays, before the pre-open. It stays on this desk after that.",
        });
        return;
      }
      sendJson(res, 200, { ...saved, nextRunLabel });
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/direction") {
      if (url.searchParams.get("fresh") === "1") {
        const report = await runDirection();
        sendJson(res, report.ok === false ? 502 : 200, report);
        return;
      }
      const saved = readDirection();
      const direction = await loadModule("bot/lib/direction.ts");
      if (!saved || saved.ruleVersion !== direction.DIRECTION_RULE || saved.sessions?.at(-1) !== direction.expectedSession(new Date())) {
        const report = await runDirection();
        sendJson(res, report.ok === false ? 502 : 200, report);
        return;
      }
      sendJson(res, 200, saved);
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/patterns") {
      if (url.searchParams.get("fresh") === "1") {
        const report = await runPatterns();
        sendJson(res, report.ok === false ? 502 : 200, report);
        return;
      }
      const saved = readPatterns();
      const patterns = await loadModule("bot/lib/patterns.ts");
      if (!saved || saved.ruleVersion !== patterns.PATTERN_RULE || rangeStale(saved)) {
        const report = await runPatterns();
        sendJson(res, report.ok === false ? 502 : 200, report);
        return;
      }
      sendJson(res, 200, saved);
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/growth") {
      if (url.searchParams.get("fresh") === "1") {
        const report = await runGrowth();
        sendJson(res, report.ok === false ? 502 : 200, report);
        return;
      }
      const saved = readGrowth();
      const growth = await loadModule("bot/lib/growth.ts");
      if (!saved || saved.ruleVersion !== growth.GROWTH_RULE || rangeStale(saved)) {
        const report = await runGrowth();
        sendJson(res, report.ok === false ? 502 : 200, report);
        return;
      }
      sendJson(res, 200, saved);
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/mcx") {
      if (url.searchParams.get("fresh") === "1") {
        const report = await runMcx();
        sendJson(res, report.ok === false ? 502 : 200, report);
        return;
      }
      const saved = readMcx();
      const mcx = await loadModule("bot/lib/mcx.ts");
      if (!saved || saved.ruleVersion !== mcx.MCX_RULE || mcxStale(saved)) {
        const report = await runMcx();
        sendJson(res, report.ok === false ? 502 : 200, report);
        return;
      }
      sendJson(res, 200, saved);
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/sectors") {
      if (url.searchParams.get("fresh") === "1") {
        const report = await runSectors();
        sendJson(res, report.ok === false ? 502 : 200, report);
        return;
      }
      const saved = readSectors();
      const sectors = await loadModule("bot/lib/sectors.ts");
      if (!saved || saved.ruleVersion !== sectors.SECTOR_RULE || rangeStale(saved)) {
        const report = await runSectors();
        sendJson(res, report.ok === false ? 502 : 200, report);
        return;
      }
      sendJson(res, 200, saved);
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/orb") {
      const orb = await loadModule("bot/lib/orb.ts");
      const nextRunLabel = orb.orbLabel(orb.nextOrbAt(new Date()));
      if (url.searchParams.get("fresh") === "1") {
        const report = await runOrb();
        sendJson(res, report.ok === false ? 502 : 200, { ...report, nextRunLabel });
        return;
      }
      const saved = readOrb();
      if (saved?.ready && saved.ruleVersion === orb.ORB_RULE) {
        sendJson(res, 200, { ...saved, nextRunLabel });
        return;
      }
      sendJson(res, 200, {
        ok: true,
        ready: false,
        nextRunLabel,
        note: "The opening-range scan runs at 09:26 IST on weekdays, once the first 10 minutes have closed. The result stays on this desk after that.",
      });
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/profile") {
      const profile = await loadModule("bot/lib/profile.ts");
      const nextRunLabel = profile.profileLabel(profile.nextProfileAt(new Date()));
      if (url.searchParams.get("fresh") === "1") {
        const report = await runProfile();
        sendJson(res, report.ok === false ? 502 : 200, { ...report, nextRunLabel });
        return;
      }
      const saved = readProfile();
      if (saved?.ready && saved.ruleVersion === profile.PROFILE_RULE) {
        sendJson(res, 200, { ...saved, nextRunLabel });
        return;
      }
      sendJson(res, 200, {
        ok: true,
        ready: false,
        nextRunLabel,
        note: "The market-profile scan runs at 15:35 IST on weekdays, after the cash session. The result stays on this desk after that.",
      });
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/signal") {
      if (url.searchParams.get("fresh") === "1") {
        const report = await runSignal();
        sendJson(res, report.ok === false ? 502 : 200, report);
        return;
      }
      const saved = readSignal();
      const profile = readProfile();
      const signal = await loadModule("bot/lib/signal.ts");
      if (saved?.ready && saved.ruleVersion === signal.SIGNAL_RULE && saved.sessionDate === profile?.sessionDate) {
        sendJson(res, 200, saved);
        return;
      }
      if (!profile?.ready) {
        sendJson(res, 200, {
          ok: true,
          ready: false,
          note: "The signal waits for the market profile. That scan runs at 15:35 IST on weekdays, after the cash session.",
        });
        return;
      }
      const report = await runSignal();
      sendJson(res, report.ok === false ? 502 : 200, report);
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/strength") {
      const report = await runStrength(url.searchParams.get("fresh") === "1");
      sendJson(res, report.ok === false ? 502 : 200, report);
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/levels") {
      const report = await runLevels(url.searchParams.get("fresh") === "1");
      sendJson(res, report.ok === false ? 502 : 200, report);
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/danger") {
      if (url.searchParams.get("fresh") === "1") {
        const report = await runDanger();
        sendJson(res, report.ok === false ? 502 : 200, report);
        return;
      }
      const saved = readDanger();
      const danger = await loadModule("bot/lib/danger.ts");
      if (!saved || saved.ruleVersion !== danger.DANGER_RULE || dangerStale(saved)) {
        const report = await runDanger();
        sendJson(res, report.ok === false ? 502 : 200, report);
        return;
      }
      sendJson(res, 200, saved);
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/range") {
      if (url.searchParams.get("fresh") === "1") {
        const report = await runRange();
        sendJson(res, report.ok === false ? 502 : 200, report);
        return;
      }
      const saved = readRange();
      const range = await loadModule("bot/lib/range.ts");
      if (!saved || saved.ruleVersion !== range.RANGE_RULE || rangeStale(saved)) {
        const report = await runRange();
        sendJson(res, report.ok === false ? 502 : 200, report);
        return;
      }
      sendJson(res, 200, saved);
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/preopen") {
      const preopen = await loadModule("bot/lib/preopen.ts");
      const nextRunLabel = preopen.premarketLabel(preopen.nextPremarketAt(new Date()));
      if (url.searchParams.get("fresh") === "1") {
        const scan = await runPremarket();
        sendJson(res, scan.ok === false ? 502 : 200, { ...scan, nextRunLabel });
        return;
      }
      const saved = readPremarket();
      if (saved?.buys && saved?.sells) {
        sendJson(res, 200, { ...preopen.attachSectors(saved), nextRunLabel });
        return;
      }
      if (!saved) {
        sendJson(res, 200, {
          ok: true,
          ready: false,
          nextRunLabel,
          note: "The premarket scan runs at 09:10 IST on weekdays. The result stays on this desk after that.",
        });
        return;
      }
      sendJson(res, 200, { ...saved, nextRunLabel });
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/research") {
      const body = await readBody(req);
      const symbol = typeof body.symbol === "string" ? body.symbol.trim() : "";
      if (!symbol) {
        sendJson(res, 400, { ok: false, error: "Enter a symbol." });
        return;
      }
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
      const screenPromise = "ok" in resolved
        ? Promise.resolve(resolved)
        : stage.stageScreenFor(resolved);
      const chainPromise = "ok" in resolved
        ? Promise.resolve(resolved)
        : chain.optionChainFor(resolved);
      const volumePromise = volume.volumeDecision(symbol);
      const [technicals, results, brief, screen, optionChain, volumeReport] = await Promise.all([
        market.marketTechnicals(symbol),
        market.publishedResults(symbol),
        briefPromise,
        screenPromise,
        chainPromise,
        volumePromise,
      ]);
      sendJson(res, 200, {
        ok: true,
        market: { result: technicals },
        results: { result: results },
        brief,
        screen,
        optionChain,
        volume: volumeReport,
      });
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/session") {
      await ensureAgent();
      const body = await readBody(req);
      const message = typeof body.message === "string" ? body.message.trim() : "";
      if (!message) {
        sendJson(res, 400, { ok: false, error: "Enter a question." });
        return;
      }
      const sessionId = typeof body.sessionId === "string" ? body.sessionId : "";
      const target = sessionId
        ? `${agentUrl}/v1/session/${encodeURIComponent(sessionId)}`
        : `${agentUrl}/v1/session`;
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
      const text = await response.text();
      res.writeHead(response.status, {
        "content-type": "application/json; charset=utf-8",
        "cache-control": "no-store",
      });
      res.end(text);
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/stream") {
      await ensureAgent();
      const sessionId = url.searchParams.get("sessionId") || "";
      const startIndex = url.searchParams.get("startIndex") || "0";
      if (!/^ses_[A-Za-z0-9_-]+$/.test(sessionId)) {
        sendJson(res, 400, { ok: false, error: "Missing session." });
        return;
      }
      if (!/^\d+$/.test(startIndex)) {
        sendJson(res, 400, { ok: false, error: "Bad start index." });
        return;
      }
      await proxyStream(req, res, sessionId, startIndex);
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/stops") {
      const snapshot = url.searchParams.get("live") === "1" ? await refreshStops(false) : publicStops();
      sendJson(res, 200, snapshot);
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/stops/session") {
      const body = await readBody(req);
      const appCode = typeof body.appCode === "string" ? body.appCode.trim() : "";
      if (!/^[A-Za-z0-9_-]{4,80}$/.test(appCode)) {
        sendJson(res, 400, { ok: false, error: "Enter the Alice Blue app code." });
        return;
      }
      const store = readStops();
      const secret = typeof body.apiSecret === "string" ? body.apiSecret.trim() : "";
      if (secret) store.apiSecret = secret;
      if (!store.apiSecret) {
        sendJson(res, 400, { ok: false, error: "Enter the Alice Blue API secret." });
        return;
      }
      store.appCode = appCode;
      writeStops(store);
      sendJson(res, 200, publishStops(store, { rows: stopRows, asOf: stopAsOf, error: stopError }));
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/alice/callback") {
      const authCode = url.searchParams.get("authCode") || url.searchParams.get("authcode") || "";
      const userId = url.searchParams.get("userId") || url.searchParams.get("userid") || "";
      const back = "/?view=stops";
      if (!authCode || !userId) {
        res.writeHead(302, { location: `${back}&error=${encodeURIComponent("Alice Blue did not return a sign-in code.")}` });
        res.end();
        return;
      }
      const store = readStops();
      if (!store.apiSecret) {
        res.writeHead(302, { location: `${back}&error=${encodeURIComponent("Save the app code and API secret before signing in.")}` });
        res.end();
        return;
      }
      try {
        const alice = await loadModule("bot/lib/aliceblue.ts");
        const session = await alice.createSession({ userId, authCode, apiSecret: store.apiSecret });
        store.userId = userId;
        store.authCode = authCode;
        store.userSession = session.userSession;
        store.clientId = session.clientId;
        pushStopLog(store, `Signed in as ${session.clientId}.`);
        writeStops(store);
        res.writeHead(302, { location: back });
        res.end();
      } catch (error) {
        const message = error instanceof Error ? error.message : "Alice Blue did not open a session.";
        res.writeHead(302, { location: `${back}&error=${encodeURIComponent(message.slice(0, 160))}` });
        res.end();
      }
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/stops/rules") {
      const body = await readBody(req);
      const stops = await loadModule("bot/lib/stoploss.ts");
      const parsed = stops.normalizeRule(body);
      if (!parsed.ok) {
        sendJson(res, 400, parsed);
        return;
      }
      const store = readStops();
      const armed = body.armed === true;
      const send = body.send === true;
      if ((armed || send) && !store.userSession) {
        sendJson(res, 400, { ok: false, error: "Sign in to Alice Blue before arming the stop." });
        return;
      }
      store.rule = parsed.rule;
      store.armed = armed;
      store.send = armed && send;
      pushStopLog(store, store.armed ? (store.send ? "Armed. The desk will send stop changes." : "Armed. The desk will watch and will not send orders.") : "The stop agent is off.");
      writeStops(store);
      const snapshot = await refreshStops(false);
      armStopLoop();
      sendJson(res, 200, snapshot);
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/stops/tick") {
      sendJson(res, 200, await refreshStops(true));
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/stops/disconnect") {
      const body = await readBody(req);
      const store = readStops();
      store.userSession = "";
      store.authCode = "";
      store.userId = "";
      store.clientId = "";
      store.armed = false;
      store.send = false;
      if (body.forget === true) {
        store.appCode = "";
        store.apiSecret = "";
      }
      pushStopLog(store, body.forget === true ? "Alice Blue credentials removed from this desk." : "Signed out of Alice Blue. The stop agent is off.");
      writeStops(store);
      armStopLoop();
      sendJson(res, 200, publishStops(store, { rows: [], asOf: null, error: null }));
      return;
    }
    sendJson(res, 404, { ok: false, error: "Not found." });
  } catch (error) {
    const status = error && typeof error.status === "number" ? error.status : 502;
    sendJson(res, status, { ok: false, error: error instanceof Error ? error.message : "Desk request failed." });
  }
});

const orbFile = path.join(here, ".cache", "orb-latest.json");
let orbRun = null;

function readOrb() {
  try {
    return JSON.parse(readFileSync(orbFile, "utf8"));
  } catch {
    return null;
  }
}

function writeOrb(body) {
  mkdirSync(path.dirname(orbFile), { recursive: true });
  writeFileSync(orbFile, JSON.stringify(body));
}

async function runOrb() {
  if (orbRun) return orbRun;
  orbRun = (async () => {
    const orb = await loadModule("bot/lib/orb.ts");
    const report = await orb.orbReport();
    if (report.ok) writeOrb({ ...report, savedAt: new Date().toISOString() });
    return report;
  })().finally(() => {
    orbRun = null;
  });
  return orbRun;
}

function armOrb(orb) {
  const next = orb.nextOrbAt(new Date());
  const wait = Math.max(1000, next.getTime() - Date.now());
  console.log(`Opening range  ${orb.orbLabel(next)}`);
  setTimeout(() => {
    runOrb()
      .then((report) => {
        if (report.ok) console.log(`Opening range saved  ${report.sessionLabel}`.trim());
        else console.log(`Opening range failed. ${report.error}`);
      })
      .catch((error) => {
        console.log(`Opening range failed. ${error instanceof Error ? error.message : "Unknown error"}`);
      })
      .finally(() => armOrb(orb));
  }, wait);
}

async function startOrb() {
  const orb = await loadModule("bot/lib/orb.ts");
  const saved = readOrb();
  const today = orb.istDateKey(new Date());
  if (orb.orbDue(new Date()) && (saved?.sessionDate !== today || saved?.ruleVersion !== orb.ORB_RULE)) {
    runOrb()
      .then((report) => {
        if (report.ok) console.log(`Opening range saved  ${report.sessionLabel}`.trim());
        else console.log(`Opening range failed. ${report.error}`);
      })
      .catch((error) => {
        console.log(`Opening range failed. ${error instanceof Error ? error.message : "Unknown error"}`);
      });
  }
  armOrb(orb);
}

const profileFile = path.join(here, ".cache", "profile-latest.json");
let profileRun = null;

function readProfile() {
  try {
    return JSON.parse(readFileSync(profileFile, "utf8"));
  } catch {
    return null;
  }
}

function writeProfile(body) {
  mkdirSync(path.dirname(profileFile), { recursive: true });
  writeFileSync(profileFile, JSON.stringify(body));
}

async function runProfile() {
  if (profileRun) return profileRun;
  profileRun = (async () => {
    const profile = await loadModule("bot/lib/profile.ts");
    const report = await profile.profileReport();
    if (report.ok) {
      writeProfile({ ...report, savedAt: new Date().toISOString() });
      runSignal().catch((error) => {
        console.log(`Signal failed. ${error instanceof Error ? error.message : "Unknown error"}`);
      });
    }
    return report;
  })().finally(() => {
    profileRun = null;
  });
  return profileRun;
}

function armProfile(profile) {
  const next = profile.nextProfileAt(new Date());
  const wait = Math.max(1000, next.getTime() - Date.now());
  console.log(`Market profile  ${profile.profileLabel(next)}`);
  setTimeout(() => {
    runProfile()
      .then((report) => {
        if (report.ok) console.log(`Market profile saved  ${report.sessionLabel}`.trim());
        else console.log(`Market profile failed. ${report.error}`);
      })
      .catch((error) => {
        console.log(`Market profile failed. ${error instanceof Error ? error.message : "Unknown error"}`);
      })
      .finally(() => armProfile(profile));
  }, wait);
}

async function startProfile() {
  const profile = await loadModule("bot/lib/profile.ts");
  const saved = readProfile();
  const today = profile.istDateKey(new Date());
  if (profile.profileDue(new Date()) && (saved?.sessionDate !== today || saved?.ruleVersion !== profile.PROFILE_RULE)) {
    runProfile()
      .then((report) => {
        if (report.ok) console.log(`Market profile saved  ${report.sessionLabel}`.trim());
        else console.log(`Market profile failed. ${report.error}`);
      })
      .catch((error) => {
        console.log(`Market profile failed. ${error instanceof Error ? error.message : "Unknown error"}`);
      });
  }
  armProfile(profile);
}

const signalFile = path.join(here, ".cache", "signal-latest.json");
let signalRun = null;

function readSignal() {
  try {
    return JSON.parse(readFileSync(signalFile, "utf8"));
  } catch {
    return null;
  }
}

function writeSignal(body) {
  mkdirSync(path.dirname(signalFile), { recursive: true });
  writeFileSync(signalFile, JSON.stringify(body));
}

async function runSignal() {
  if (signalRun) return signalRun;
  signalRun = (async () => {
    const profile = readProfile();
    if (!profile?.ready) return { ok: false, error: "The market profile is not ready, so the signal has no value area." };
    let direction = readDirection();
    const directionMod = await loadModule("bot/lib/direction.ts");
    if (!direction?.book || direction.ruleVersion !== directionMod.DIRECTION_RULE) {
      direction = await runDirection();
    }
    if (!direction?.book) {
      return direction?.ok === false ? direction : { ok: false, error: "The futures open interest did not load." };
    }
    const signal = await loadModule("bot/lib/signal.ts");
    const report = await signal.signalReport(profile, direction.book);
    if (report.ok) writeSignal({ ...report, savedAt: new Date().toISOString() });
    return report;
  })().finally(() => {
    signalRun = null;
  });
  return signalRun;
}

const levelsFile = path.join(here, ".cache", "levels-latest.json");
let levelsRun = null;

function readLevels() {
  try {
    return JSON.parse(readFileSync(levelsFile, "utf8"));
  } catch {
    return null;
  }
}

function writeLevels(body) {
  mkdirSync(path.dirname(levelsFile), { recursive: true });
  writeFileSync(levelsFile, JSON.stringify(body));
}

async function runLevels(force) {
  if (levelsRun) return levelsRun;
  levelsRun = (async () => {
    const saved = readLevels();
    const levels = await loadModule("bot/lib/levels.ts");
    if (!force && saved?.ready && saved.ruleVersion === levels.LEVELS_RULE) return saved;
    if (!force) {
      return {
        ok: true,
        ready: false,
        note: "Short and buy levels read the nearest option chain for every F&O name. Run the board to build them.",
      };
    }
    const report = await levels.levelsReport();
    if (report.ok) writeLevels(report);
    return report;
  })().finally(() => {
    levelsRun = null;
  });
  return levelsRun;
}

const strengthFile = path.join(here, ".cache", "strength-latest.json");
let strengthRun = null;
const STRENGTH_FRESH_MS = 45_000;

function readStrength() {
  try {
    return JSON.parse(readFileSync(strengthFile, "utf8"));
  } catch {
    return null;
  }
}

function writeStrength(body) {
  mkdirSync(path.dirname(strengthFile), { recursive: true });
  writeFileSync(strengthFile, JSON.stringify(body));
}

async function runStrength(force) {
  if (strengthRun) return strengthRun;
  strengthRun = (async () => {
    const saved = readStrength();
    const strength = await loadModule("bot/lib/strength.ts");
    const age = saved?.builtAt ? Date.now() - Date.parse(saved.builtAt) : Infinity;
    if (!force && saved?.ready && saved.ruleVersion === strength.STRENGTH_RULE && age < STRENGTH_FRESH_MS) return saved;
    const report = await strength.strengthReport();
    if (report.ok) writeStrength(report);
    return report;
  })().finally(() => {
    strengthRun = null;
  });
  return strengthRun;
}

const premarketFile = path.join(here, ".cache", "preopen-latest.json");
let premarketRun = null;

function readPremarket() {
  try {
    return JSON.parse(readFileSync(premarketFile, "utf8"));
  } catch {
    return null;
  }
}

function writePremarket(body) {
  mkdirSync(path.dirname(premarketFile), { recursive: true });
  writeFileSync(premarketFile, JSON.stringify(body));
}

async function runPremarket() {
  if (premarketRun) return premarketRun;
  premarketRun = (async () => {
    const preopen = await loadModule("bot/lib/preopen.ts");
    const scan = await preopen.premarketScan();
    if (scan.ok) writePremarket({ ...scan, savedAt: new Date().toISOString() });
    return scan;
  })().finally(() => {
    premarketRun = null;
  });
  return premarketRun;
}

function armPremarket(preopen) {
  const next = preopen.nextPremarketAt(new Date());
  const wait = Math.max(1000, next.getTime() - Date.now());
  console.log(`Premarket scan  ${preopen.premarketLabel(next)}`);
  setTimeout(() => {
    runPremarket()
      .then((scan) => {
        if (scan.ok) console.log(`Premarket saved  ${scan.sessionLabel} ${scan.asOf || ""}`.trim());
        else console.log(`Premarket scan failed. ${scan.error}`);
      })
      .catch((error) => {
        console.log(`Premarket scan failed. ${error instanceof Error ? error.message : "Unknown error"}`);
      })
      .finally(() => armPremarket(preopen));
  }, wait);
}

async function startPremarket() {
  const preopen = await loadModule("bot/lib/preopen.ts");
  const saved = readPremarket();
  const today = preopen.istDateKey(new Date());
  if (preopen.premarketDue(new Date()) && (saved?.sessionDate !== today || saved?.ruleVersion !== preopen.PREMARKET_RULE)) {
    runPremarket()
      .then((scan) => {
        if (scan.ok) console.log(`Premarket saved  ${scan.sessionLabel} ${scan.asOf || ""}`.trim());
        else console.log(`Premarket scan failed. ${scan.error}`);
      })
      .catch((error) => {
        console.log(`Premarket scan failed. ${error instanceof Error ? error.message : "Unknown error"}`);
      });
  }
  armPremarket(preopen);
}

const morningFile = path.join(here, ".cache", "morning-latest.json");
let morningRun = null;

function readMorning() {
  try {
    return JSON.parse(readFileSync(morningFile, "utf8"));
  } catch {
    return null;
  }
}

function writeMorning(body) {
  mkdirSync(path.dirname(morningFile), { recursive: true });
  writeFileSync(morningFile, JSON.stringify(body));
}

async function runMorning() {
  if (morningRun) return morningRun;
  morningRun = (async () => {
    const morning = await loadModule("bot/lib/morning.ts");
    const report = await morning.morningReport();
    if (report.ok) writeMorning({ ...report, savedAt: new Date().toISOString() });
    return report;
  })().finally(() => {
    morningRun = null;
  });
  return morningRun;
}

const dangerFile = path.join(here, ".cache", "danger-latest.json");
let dangerRun = null;

function readDanger() {
  try {
    return JSON.parse(readFileSync(dangerFile, "utf8"));
  } catch {
    return null;
  }
}

function writeDanger(body) {
  mkdirSync(path.dirname(dangerFile), { recursive: true });
  writeFileSync(dangerFile, JSON.stringify(body));
}

function dangerStale(saved) {
  const built = Date.parse(saved.builtAt);
  return !Number.isFinite(built) || Date.now() - built > 15 * 60 * 1000;
}

async function runDanger() {
  if (dangerRun) return dangerRun;
  dangerRun = (async () => {
    const danger = await loadModule("bot/lib/danger.ts");
    const report = await danger.dangerReport();
    if (report.ok) writeDanger({ ...report, savedAt: new Date().toISOString() });
    return report;
  })().finally(() => {
    dangerRun = null;
  });
  return dangerRun;
}

const rangeFile = path.join(here, ".cache", "range-latest.json");
let rangeRun = null;

function readRange() {
  try {
    return JSON.parse(readFileSync(rangeFile, "utf8"));
  } catch {
    return null;
  }
}

function writeRange(body) {
  mkdirSync(path.dirname(rangeFile), { recursive: true });
  writeFileSync(rangeFile, JSON.stringify(body));
}

function rangeStale(saved) {
  const built = Date.parse(saved.builtAt);
  return !Number.isFinite(built) || Date.now() - built > 6 * 60 * 60 * 1000;
}

async function runRange() {
  if (rangeRun) return rangeRun;
  rangeRun = (async () => {
    const range = await loadModule("bot/lib/range.ts");
    const report = await range.yearRangeReport();
    if (report.ok) writeRange({ ...report, savedAt: new Date().toISOString() });
    return report;
  })().finally(() => {
    rangeRun = null;
  });
  return rangeRun;
}

const patternFile = path.join(here, ".cache", "patterns-latest.json");
let patternRun = null;

function readPatterns() {
  try {
    return JSON.parse(readFileSync(patternFile, "utf8"));
  } catch {
    return null;
  }
}

function writePatterns(body) {
  mkdirSync(path.dirname(patternFile), { recursive: true });
  writeFileSync(patternFile, JSON.stringify(body));
}

async function runPatterns() {
  if (patternRun) return patternRun;
  patternRun = (async () => {
    const patterns = await loadModule("bot/lib/patterns.ts");
    const report = await patterns.patternReport();
    if (report.ok) writePatterns({ ...report, savedAt: new Date().toISOString() });
    return report;
  })().finally(() => {
    patternRun = null;
  });
  return patternRun;
}

const growthFile = path.join(here, ".cache", "growth-latest.json");
let growthRun = null;

function readGrowth() {
  try {
    return JSON.parse(readFileSync(growthFile, "utf8"));
  } catch {
    return null;
  }
}

function writeGrowth(body) {
  mkdirSync(path.dirname(growthFile), { recursive: true });
  writeFileSync(growthFile, JSON.stringify(body));
}

async function runGrowth() {
  if (growthRun) return growthRun;
  growthRun = (async () => {
    const growth = await loadModule("bot/lib/growth.ts");
    const report = await growth.growthReport();
    if (report.ok) writeGrowth({ ...report, savedAt: new Date().toISOString() });
    return report;
  })().finally(() => {
    growthRun = null;
  });
  return growthRun;
}

const mcxFile = path.join(here, ".cache", "mcx-latest.json");
let mcxRun = null;

function readMcx() {
  try {
    return JSON.parse(readFileSync(mcxFile, "utf8"));
  } catch {
    return null;
  }
}

function writeMcx(body) {
  mkdirSync(path.dirname(mcxFile), { recursive: true });
  writeFileSync(mcxFile, JSON.stringify(body));
}

function mcxStale(saved) {
  const built = Date.parse(saved.builtAt);
  return !Number.isFinite(built) || Date.now() - built > 3 * 60 * 1000;
}

async function runMcx() {
  if (mcxRun) return mcxRun;
  mcxRun = (async () => {
    const mcx = await loadModule("bot/lib/mcx.ts");
    const report = await mcx.mcxReport();
    if (report.ok) writeMcx({ ...report, savedAt: new Date().toISOString() });
    return report;
  })().finally(() => {
    mcxRun = null;
  });
  return mcxRun;
}

const sectorFile = path.join(here, ".cache", "sectors-latest.json");
let sectorRun = null;

function readSectors() {
  try {
    return JSON.parse(readFileSync(sectorFile, "utf8"));
  } catch {
    return null;
  }
}

function writeSectors(body) {
  mkdirSync(path.dirname(sectorFile), { recursive: true });
  writeFileSync(sectorFile, JSON.stringify(body));
}

async function runSectors() {
  if (sectorRun) return sectorRun;
  sectorRun = (async () => {
    const sectors = await loadModule("bot/lib/sectors.ts");
    const report = await sectors.sectorReport();
    if (report.ok) writeSectors({ ...report, savedAt: new Date().toISOString() });
    return report;
  })().finally(() => {
    sectorRun = null;
  });
  return sectorRun;
}

const directionFile = path.join(here, ".cache", "direction-latest.json");
let directionRun = null;

function readDirection() {
  try {
    return JSON.parse(readFileSync(directionFile, "utf8"));
  } catch {
    return null;
  }
}

function writeDirection(body) {
  mkdirSync(path.dirname(directionFile), { recursive: true });
  writeFileSync(directionFile, JSON.stringify(body));
}

async function runDirection() {
  if (directionRun) return directionRun;
  directionRun = (async () => {
    const direction = await loadModule("bot/lib/direction.ts");
    const report = await direction.directionReport();
    if (report.ok) writeDirection({ ...report, savedAt: new Date().toISOString() });
    return report;
  })().finally(() => {
    directionRun = null;
  });
  return directionRun;
}

function morningStale(morning, saved, now = new Date()) {
  if (!saved || saved.ruleVersion !== morning.MORNING_RULE) return true;
  if (saved.briefingKey !== morning.briefingKey(now)) return true;
  const slot = morning.briefingSlot(now).getTime();
  return now.getTime() >= slot && Date.parse(saved.builtAt) < slot;
}

function armMorning(morning) {
  const next = morning.nextMorningAt(new Date());
  const wait = Math.max(1000, next.getTime() - Date.now());
  console.log(`Morning brief  ${morning.morningLabel(next)}`);
  setTimeout(() => {
    runMorning()
      .then((report) => {
        if (report.ok) console.log(`Morning brief saved  ${report.briefingLabel}`);
        else console.log(`Morning brief failed. ${report.error}`);
      })
      .catch((error) => {
        console.log(`Morning brief failed. ${error instanceof Error ? error.message : "Unknown error"}`);
      })
      .finally(() => armMorning(morning));
  }, wait);
}

async function startMorning() {
  const morning = await loadModule("bot/lib/morning.ts");
  const saved = readMorning();
  if (morningStale(morning, saved)) {
    runMorning()
      .then((report) => {
        if (report.ok) console.log(`Morning brief saved  ${report.briefingLabel}`);
        else console.log(`Morning brief failed. ${report.error}`);
      })
      .catch((error) => {
        console.log(`Morning brief failed. ${error instanceof Error ? error.message : "Unknown error"}`);
      });
  }
  armMorning(morning);
}

function stopAgent() {
  if (agentChild && !agentChild.killed) agentChild.kill("SIGTERM");
}

process.on("SIGINT", () => {
  stopAgent();
  process.exit(0);
});
process.on("SIGTERM", () => {
  stopAgent();
  process.exit(0);
});

const stopsFile = path.join(here, ".cache", "alice-session.json");
const stopsPublicFile = path.join(here, ".cache", "stops-public.json");
const recentStops = new Map();
let stopChain = Promise.resolve();
let stopTimer = null;
let stopRows = [];
let stopAsOf = null;
let stopError = null;
let stopSignature = "";

function emptyStops() {
  return {
    appCode: "",
    apiSecret: "",
    userId: "",
    authCode: "",
    userSession: "",
    clientId: "",
    armed: false,
    send: false,
    rule: { mode: "trail", distance: 1, unit: "percent", step: 0.05, products: [] },
    log: [],
  };
}

function readStops() {
  try {
    const saved = JSON.parse(readFileSync(stopsFile, "utf8"));
    const base = emptyStops();
    const rule = { ...base.rule, ...(saved.rule || {}) };
    if (rule.mode !== "fixed") rule.mode = "trail";
    if (rule.unit !== "points") rule.unit = "percent";
    if (!(Number(rule.distance) > 0)) rule.distance = base.rule.distance;
    if (!(Number(rule.step) >= 0)) rule.step = base.rule.step;
    rule.products = Array.isArray(rule.products) ? rule.products.filter((item) => typeof item === "string") : [];
    return {
      ...base,
      ...saved,
      appCode: typeof saved.appCode === "string" ? saved.appCode : "",
      apiSecret: typeof saved.apiSecret === "string" ? saved.apiSecret : "",
      userSession: typeof saved.userSession === "string" ? saved.userSession : "",
      rule,
      log: Array.isArray(saved.log) ? saved.log.slice(-40) : [],
      armed: saved.armed === true && Boolean(saved.userSession),
      send: saved.send === true && saved.armed === true && Boolean(saved.userSession),
    };
  } catch {
    return emptyStops();
  }
}

function writeStops(store) {
  mkdirSync(path.dirname(stopsFile), { recursive: true });
  writeFileSync(stopsFile, JSON.stringify(store), { mode: 0o600 });
}

function pushStopLog(store, text) {
  store.log.push({ at: new Date().toISOString(), text });
  store.log = store.log.slice(-40);
}

function publicStops() {
  const store = readStops();
  return {
    ok: true,
    connected: Boolean(store.userSession),
    clientId: store.clientId || null,
    userId: store.userId || null,
    appSaved: Boolean(store.appCode),
    appCode: store.appCode || "",
    secretSaved: Boolean(store.apiSecret),
    redirectUrl: `http://127.0.0.1:${deskPort}/api/alice/callback`,
    loginUrl: store.appCode ? `https://ant.aliceblueonline.com/?appcode=${encodeURIComponent(store.appCode)}` : null,
    armed: store.armed === true,
    send: store.send === true,
    rule: store.rule,
    rows: stopRows,
    log: store.log,
    asOf: stopAsOf,
    error: stopError,
    note: "A long gets a sell stop. A short gets a buy stop. The stop only tightens. On places the SL-M and trails the trigger. Off makes no further change. A stop already working at Alice Blue stays until the position is closed or you cancel it there.",
  };
}

function publishStops(store, patch) {
  stopRows = patch.rows;
  stopAsOf = patch.asOf;
  stopError = patch.error;
  const body = publicStops();
  mkdirSync(path.dirname(stopsPublicFile), { recursive: true });
  writeFileSync(stopsPublicFile, JSON.stringify(body));
  return body;
}

function refreshStops(maySend) {
  const run = stopChain.then(() => runStopPass(maySend));
  stopChain = run.then(() => {}, () => {});
  return run;
}

async function runStopPass(maySend) {
  const store = readStops();
  if (!store.userSession) {
    stopRows = [];
    return publishStops(store, { rows: [], asOf: null, error: null });
  }
  try {
    const alice = await loadModule("bot/lib/aliceblue.ts");
    const stops = await loadModule("bot/lib/stoploss.ts");
    const broker = alice.createBroker(store.userSession);
    const send = Boolean(maySend && store.armed && store.send);
    const cycle = await stops.runStopCycle(broker, store.rule, send, recentStops);
    const lines = [];
    for (const result of cycle.results) {
      const verb = result.sent
        ? { place: "Placed", modify: "Moved", cancel: "Cancelled" }[result.action]
        : { place: "Would place", modify: "Would move", cancel: "Would cancel" }[result.action];
      if (!verb) {
        if (result.detail && result.detail.startsWith("Waiting")) lines.push(`${result.symbol}: ${result.detail}`);
        continue;
      }
      const price = result.trigger ? ` @ ${result.trigger}` : "";
      lines.push(`${verb} ${result.symbol}${price}. ${result.detail}`);
    }
    if (cycle.error) lines.push(cycle.error);
    const signature = lines.join("|");
    if (signature && signature !== stopSignature) {
      stopSignature = signature;
      for (const line of lines) pushStopLog(store, line);
      writeStops(store);
    }
    return publishStops(store, { rows: cycle.rows, asOf: new Date().toISOString(), error: cycle.error });
  } catch (error) {
    const message = error instanceof Error ? error.message : "The stop pass failed.";
    if (error && error.name === "SessionEnded") {
      store.userSession = "";
      store.authCode = "";
      store.armed = false;
      store.send = false;
      pushStopLog(store, message);
      writeStops(store);
      armStopLoop();
    } else if (message !== stopError) {
      pushStopLog(store, message);
      writeStops(store);
    }
    return publishStops(store, { rows: stopRows, asOf: new Date().toISOString(), error: message });
  }
}

function armStopLoop() {
  if (stopTimer) clearInterval(stopTimer);
  stopTimer = null;
  const store = readStops();
  if (!store.armed || !store.userSession) return;
  console.log(store.send ? "Stop agent armed. Orders can be sent." : "Stop agent armed. Watching only.");
  refreshStops(true).catch((error) => {
    console.log(`Stop pass failed. ${error instanceof Error ? error.message : "Unknown error"}`);
  });
  stopTimer = setInterval(() => {
    refreshStops(true).catch((error) => {
      console.log(`Stop pass failed. ${error instanceof Error ? error.message : "Unknown error"}`);
    });
  }, 10_000);
}

server.listen(deskPort, "127.0.0.1", () => {
  console.log(`NSE F&O desk  http://127.0.0.1:${deskPort}`);
  console.log(`Agent         ${agentUrl}`);
  armStopLoop();
  startPremarket().catch((error) => {
    console.log(`Premarket schedule failed. ${error instanceof Error ? error.message : "Unknown error"}`);
  });
  startOrb().catch((error) => {
    console.log(`Opening range schedule failed. ${error instanceof Error ? error.message : "Unknown error"}`);
  });
  startProfile().catch((error) => {
    console.log(`Market profile schedule failed. ${error instanceof Error ? error.message : "Unknown error"}`);
  });
  if (readProfile()?.ready) {
    runSignal()
      .then((report) => {
        if (report.ok) console.log(`Signal saved  ${report.sessionLabel}`.trim());
        else console.log(`Signal failed. ${report.error}`);
      })
      .catch((error) => {
        console.log(`Signal failed. ${error instanceof Error ? error.message : "Unknown error"}`);
      });
  }
  startMorning().catch((error) => {
    console.log(`Morning schedule failed. ${error instanceof Error ? error.message : "Unknown error"}`);
  });
});
