// Local research desk. It serves the page and proxies to this agent.
import { createServer } from "node:http";
import { Readable } from "node:stream";
import { deskAgent, stopAgent } from "./agent.mjs";
import { handleDesk } from "./handler.mjs";
import { startDeskJobs } from "./jobs.mjs";

const deskPort = Number(process.env.PORT || process.env.DESK_PORT || 4173);
const deskHost = process.env.PORT ? "0.0.0.0" : "127.0.0.1";
const agent = deskAgent();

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
  const response = await handleDesk(request, agent);
  res.writeHead(response.status, Object.fromEntries(response.headers));
  if (!response.body) {
    res.end();
    return;
  }
  Readable.fromWeb(response.body).pipe(res);
});

server.listen(deskPort, deskHost, () => {
  console.log(`NSE F&O desk  http://${deskHost === "0.0.0.0" ? "127.0.0.1" : deskHost}:${deskPort}`);
  console.log(`Agent         ${agent.url}`);
  startDeskJobs().catch((error) => {
    console.log(`Desk schedule failed. ${error instanceof Error ? error.message : "Unknown error"}`);
  });
});
