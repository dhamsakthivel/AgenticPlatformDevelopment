import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { prompt } from "@grok/agent-sdk";
import { defineTool } from "@grok/agent-sdk/tools";
import * as z from "zod/v4";

const snapshotPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../desk/.cache/stops-public.json");

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function numberOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

export default defineTool({
  description: prompt`
    Read the Alice Blue stop book kept by the research desk.
    Use when the user asks where a stop is, whether the stop agent is armed, or what it would do with an open position.
    Quote the rows and the as-of time. This tool does not place, modify, or cancel orders.
  `,
  inputSchema: z.object({}),
  effect: "read",
  async execute() {
    try {
      const snapshot = record(JSON.parse(readFileSync(snapshotPath, "utf8")));
      if (!snapshot) return { ok: false as const, error: "The stop book is empty." };
      const rule = record(snapshot.rule);
      const rows = Array.isArray(snapshot.rows)
        ? snapshot.rows.flatMap((item) => {
            const row = record(item);
            if (!row) return [];
            return [{
              symbol: text(row.symbol),
              side: text(row.side),
              product: text(row.product),
              quantity: numberOrNull(row.quantity),
              average: numberOrNull(row.average),
              last: numberOrNull(row.last),
              trigger: numberOrNull(row.trigger),
              workingTrigger: numberOrNull(row.workingTrigger),
              action: text(row.action),
              reason: text(row.reason),
            }];
          })
        : [];
      const log = Array.isArray(snapshot.log)
        ? snapshot.log.flatMap((item) => {
            const line = record(item);
            if (!line) return [];
            return [{ at: text(line.at), text: text(line.text) }];
          }).slice(-8)
        : [];
      return {
        ok: true as const,
        asOf: text(snapshot.asOf) || null,
        connected: snapshot.connected === true,
        armed: snapshot.armed === true,
        send: snapshot.send === true,
        rule: rule
          ? {
              mode: text(rule.mode),
              unit: text(rule.unit),
              distance: numberOrNull(rule.distance),
              step: numberOrNull(rule.step),
              products: Array.isArray(rule.products) ? rule.products.filter((item): item is string => typeof item === "string") : [],
            }
          : null,
        rows,
        log,
        note: "The desk places a stop only when Stops is armed and Send is on. This reading does not send an order.",
      };
    } catch {
      return {
        ok: false as const,
        error: "The stop book is not on this desk yet. Open Stops in the research desk and refresh the book.",
      };
    }
  },
});
