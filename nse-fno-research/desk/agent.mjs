// Starts the local research agent, or checks AGENT_URL when that is set.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const projectDir = path.resolve(here, "..");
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

export async function ensureAgent() {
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

export function stopAgent() {
  if (agentChild && !agentChild.killed) agentChild.kill("SIGTERM");
}

export function deskAgent() {
  return { url: agentUrl, ensure: ensureAgent };
}
