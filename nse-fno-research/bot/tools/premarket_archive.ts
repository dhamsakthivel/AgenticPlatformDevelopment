import { prompt } from "@grok/agent-sdk";
import { defineTool } from "@grok/agent-sdk/tools";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as z from "zod/v4";
import { listArchive, readArchive } from "../lib/preopen-archive.js";

const archiveDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "desk", ".cache", "preopen");

export default defineTool({
  description: prompt`
    Read the saved NSE F&O premarket Buy and Sell lists.
    Call with no date to list the sessions that were archived.
    Call with sessionDate as YYYY-MM-DD to return that session's top buys and top sells, including bid, ask, and the previous close.
    Quote only the rows the tool returns. Do not invent a session that is not archived.
    Do not turn the lists into a recommendation.
  `,
  inputSchema: z.object({
    sessionDate: z.string().optional(),
  }),
  effect: "read",
  async execute({ sessionDate }) {
    if (!sessionDate) {
      const sessions = listArchive(archiveDir);
      return {
        ok: true as const,
        sessions,
        note: sessions.length
          ? "Each row is a saved premarket scan. Pass sessionDate to read the Buy and Sell lists."
          : "No premarket scan has been archived yet.",
      };
    }
    const scan = readArchive(archiveDir, sessionDate);
    if (!scan) {
      return { ok: false as const, error: `No premarket scan is archived for ${sessionDate}.` };
    }
    return { ok: true as const, scan };
  },
});
