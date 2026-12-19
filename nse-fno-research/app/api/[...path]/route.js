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

export async function GET(request) {
  return handleDesk(request, publishedAgent());
}

export async function POST(request) {
  return handleDesk(request, publishedAgent());
}
