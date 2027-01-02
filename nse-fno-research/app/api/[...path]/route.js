import { requireIdentity } from "../../../cursor/identity.ts";
import { deskAgent } from "../../../desk/agent.mjs";
import { handleDesk } from "../../../desk/handler.mjs";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 300;

async function guard(request) {
  const path = new URL(request.url).pathname;
  if (path !== "/api/session" && path !== "/api/stream" && path !== "/api/note") return null;
  const identity = await requireIdentity(request);
  return identity instanceof Response ? identity : null;
}

export async function GET(request) {
  const denied = await guard(request);
  if (denied) return denied;
  return handleDesk(request, deskAgent());
}

export async function POST(request) {
  const denied = await guard(request);
  if (denied) return denied;
  return handleDesk(request, deskAgent());
}
