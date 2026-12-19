import { requireIdentity } from "../../../cursor/identity.ts";
import { handleDesk } from "../../../desk/handler.mjs";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

function publishedAgent() {
  const url = process.env.AGENT_URL?.replace(/\/$/, "");
  if (!url) return null;
  return {
    url,
    ensure: async () => {
      const response = await fetch(`${url}/v1/info`, { signal: AbortSignal.timeout(1500) });
      if (!response.ok) throw new Error("The research agent is not responding.");
    },
  };
}

async function guard(request) {
  const path = new URL(request.url).pathname;
  if (path !== "/api/session" && path !== "/api/stream") return null;
  const identity = await requireIdentity(request);
  return identity instanceof Response ? identity : null;
}

export async function GET(request) {
  const denied = await guard(request);
  if (denied) return denied;
  return handleDesk(request, publishedAgent());
}

export async function POST(request) {
  const denied = await guard(request);
  if (denied) return denied;
  return handleDesk(request, publishedAgent());
}
