// Local research desk. It serves the page and proxies to this agent.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { createServer } from "node:http";
import path from "node:path";
import { Readable } from "node:stream";
import { fileURLToPath } from "node:url";
import { handleDesk } from "./handler.mjs";
import { startDeskJobs } from "./jobs.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const projectDir = path.resolve(here, "..");
const deskPort = Number(process.env.PORT || process.env.DESK_PORT || 4173);
const deskHost = process.env.PORT ? "0.0.0.0" : "127.0.0.1";
const agentPort = Number(process.env.AGENT_PORT || 3921);
const agentUrl = (process.env.AGENT_URL || `http://127.0.0.1:${agentPort}`).replace(/\/$/, "");

let agentChild = null;
let agentLog = "";

async function agentReachable() {
  try {
    const response = await fetch(`${agentUrl}/v1/info`, { signal: AbortSignal.timeout(1500) });
    return response.ok;
  } catch {
    return false;
  }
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

async function ensureAgent() {
  if (await agentReachable()) return;
  if (process.env.AGENT_URL) {
    throw new Error(`The agent at ${agentUrl} is not responding.`);
  }
  if (agentChild) return waitForAgent();
  const cli = path.join(projectDir, "node_modules", "@grok/agent-sdk", "dist", "bin", "agent-serve.js");
  const command = existsSync(cli) ? process.execPath : "npx";
  const args = existsSync(cli) ? [cli] : ["--yes", "@grok/agent-sdk@0.6.0"];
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

const server = createServer(async (req, res) => {
  const host = req.headers.host || `127.0.0.1:${deskPort}`;
  const url = `http://${host}${req.url || "/"}`;
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = chunks.length ? Buffer.concat(chunks) : undefined;
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (Array.isArray(value)) value.forEach((item) => headers.append(key, item));
    else if (value) headers.set(key, value);
  }
  const request = new Request(url, {
    method: req.method,
    headers,
    body: req.method === "GET" || req.method === "HEAD" ? undefined : body,
  });
  const response = await handleDesk(request, { url: agentUrl, ensure: ensureAgent });
  res.writeHead(response.status, Object.fromEntries(response.headers));
  if (!response.body) {
    res.end();
    return;
  }
  Readable.fromWeb(response.body).pipe(res);
});

server.listen(deskPort, deskHost, () => {
  console.log(`NSE F&O desk  http://${deskHost === "0.0.0.0" ? "127.0.0.1" : deskHost}:${deskPort}`);
  console.log(`Agent         ${agentUrl}`);
  startDeskJobs().catch((error) => {
    console.log(`Desk schedule failed. ${error instanceof Error ? error.message : "Unknown error"}`);
  });
});
