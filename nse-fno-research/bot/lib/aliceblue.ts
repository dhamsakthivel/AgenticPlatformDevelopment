import { createHash } from "node:crypto";
import type { CancelAction, ModifyAction, PlaceAction, QuoteBook, StopBroker } from "./stoploss.js";
import { STOP_TAG } from "./stoploss.js";

const BASE = "https://a3.aliceblueonline.com";

export class SessionEnded extends Error {
  constructor() {
    super("Alice Blue session ended. Sign in again.");
    this.name = "SessionEnded";
  }
}

export function checksum(userId: string, authCode: string, apiSecret: string): string {
  return createHash("sha256").update(`${userId}${authCode}${apiSecret}`).digest("hex");
}

export function cleanBrokerMessage(value: unknown): string {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text || text.includes("eyJ") || text.length > 240) return "Alice Blue rejected the request.";
  return text;
}

type FetchLike = typeof fetch;

export async function createSession(
  input: { userId: string; authCode: string; apiSecret: string },
  fetchImpl: FetchLike = fetch,
): Promise<{ userSession: string; clientId: string }> {
  const response = await fetchImpl(`${BASE}/open-api/od/v1/vendor/getUserDetails`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({ checkSum: checksum(input.userId, input.authCode, input.apiSecret) }),
    signal: AbortSignal.timeout(15_000),
  });
  const body = await readJson(response);
  const stat = String(body.stat || "");
  if (!response.ok || stat.toLowerCase() === "not_ok" || typeof body.userSession !== "string" || !body.userSession) {
    throw new Error(cleanBrokerMessage(body.emsg || body.message) || "Alice Blue did not open a session.");
  }
  return {
    userSession: body.userSession,
    clientId: typeof body.clientId === "string" && body.clientId ? body.clientId : input.userId,
  };
}

export function createBroker(userSession: string, fetchImpl: FetchLike = fetch): StopBroker {
  async function call(method: "GET" | "POST", path: string, payload?: unknown): Promise<Record<string, unknown>> {
    const response = await fetchImpl(`${BASE}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${userSession}`,
        accept: "application/json",
        "content-type": "application/json",
      },
      body: payload === undefined ? undefined : JSON.stringify(payload),
      signal: AbortSignal.timeout(15_000),
    });
    if (response.status === 401 || response.status === 403) throw new SessionEnded();
    const body = await readJson(response);
    const status = String(body.status || body.stat || "");
    if (!response.ok || status.toLowerCase() === "not_ok") {
      throw new Error(cleanBrokerMessage(body.message || body.emsg) || "Alice Blue rejected the request.");
    }
    return body;
  }

  return {
    async positions() {
      const body = await call("GET", "/open-api/od/v1/positions");
      return Array.isArray(body.result) ? body.result : [];
    },
    async orders() {
      const body = await call("GET", "/open-api/od/v1/orders/book");
      return Array.isArray(body.result) ? body.result : [];
    },
    async quotes(items): Promise<QuoteBook> {
      const book: QuoteBook = {};
      if (!items.length) return book;
      const body = await call(
        "POST",
        "/open-api/od/ChartAPIService/chart/get/multi/ohlc",
        items.map((item) => ({ exchange: item.exchange, token: item.instrumentId })),
      );
      const rows = Array.isArray(body.result) ? body.result : [];
      for (const row of rows) {
        if (!row || typeof row !== "object") continue;
        const quote = row as Record<string, unknown>;
        const exchange = typeof quote.e === "string" ? quote.e : "";
        const token = quote.tk === undefined || quote.tk === null ? "" : String(quote.tk);
        const last = typeof quote.ltp === "number" ? quote.ltp : Number(quote.ltp);
        if (exchange && token) book[`${exchange}|${token}`] = Number.isFinite(last) && last > 0 ? last : null;
      }
      return book;
    },
    async place(action: PlaceAction) {
      const body = await call("POST", "/open-api/od/v1/orders/placeorder", [
        {
          exchange: action.exchange,
          instrumentId: action.instrumentId,
          transactionType: action.transactionType,
          quantity: action.quantity,
          product: action.product,
          orderComplexity: "REGULAR",
          orderType: "SLM",
          validity: "DAY",
          price: 0,
          slTriggerPrice: action.trigger,
          disclosedQuantity: 0,
          orderTag: STOP_TAG,
        },
      ]);
      const result = Array.isArray(body.result) ? body.result[0] : null;
      const id = result && typeof result === "object" ? (result as Record<string, unknown>).brokerOrderId : "";
      if (typeof id !== "string" || !id) throw new Error("Alice Blue did not return an order id.");
      return id;
    },
    async modify(action: ModifyAction) {
      await call("POST", "/open-api/od/v1/orders/modify", {
        brokerOrderId: action.brokerOrderId,
        quantity: action.quantity,
        orderType: "SLM",
        slTriggerPrice: action.trigger,
        price: 0,
        validity: "DAY",
        disclosedQuantity: 0,
        trailingSlAmount: 0,
      });
    },
    async cancel(action: CancelAction) {
      await call("POST", "/open-api/od/v1/orders/cancel", { brokerOrderId: action.brokerOrderId });
    },
  };
}

async function readJson(response: Response): Promise<Record<string, unknown>> {
  try {
    const body = await response.json();
    return body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}
