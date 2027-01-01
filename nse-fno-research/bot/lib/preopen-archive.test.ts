import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { archiveFileName, listArchive, readArchive, writeArchive } from "./preopen-archive.ts";

assert.equal(archiveFileName("2026-12-18"), "2026-12-18.json");
assert.equal(archiveFileName("18-12-2026"), null);
assert.equal(archiveFileName("../preopen-latest"), null);

const dir = mkdtempSync(path.join(tmpdir(), "preopen-archive-"));

const thursday = writeArchive(dir, {
  ok: true,
  ready: true,
  sessionDate: "2026-12-17",
  sessionLabel: "17 Dec 2026",
  asOf: "17-Dec-2026 09:09:17",
  buys: [{ symbol: "CGPOWER" }, { symbol: "UPL" }],
  sells: [{ symbol: "INFY" }],
});
const friday = writeArchive(dir, {
  ok: true,
  ready: true,
  sessionDate: "2026-12-18",
  sessionLabel: "18 Dec 2026",
  asOf: "18-Dec-2026 09:09:02",
  buys: [{ symbol: "NATIONALUM" }],
  sells: [{ symbol: "PREMIERENE" }, { symbol: "M&M" }],
});

assert.ok(thursday);
assert.ok(friday);
assert.equal(writeArchive(dir, { sessionDate: "Friday", buys: [], sells: [] }), null);

const listed = listArchive(dir);
assert.deepEqual(
  listed.map((entry) => entry.sessionDate),
  ["2026-12-18", "2026-12-17"],
);
assert.deepEqual(listed[0]?.buys, ["NATIONALUM"]);
assert.deepEqual(listed[0]?.sells, ["PREMIERENE", "M&M"]);
assert.deepEqual(listed[1]?.buys, ["CGPOWER", "UPL"]);

const saved = readArchive(dir, "2026-12-17");
assert.equal(saved?.sessionLabel, "17 Dec 2026");
assert.equal(readArchive(dir, "2026-12-16"), null);
assert.equal(readArchive(dir, "not-a-date"), null);

const rewritten = writeArchive(dir, {
  ok: true,
  ready: true,
  sessionDate: "2026-12-18",
  sessionLabel: "18 Dec 2026",
  asOf: "18-Dec-2026 09:09:02",
  buys: [{ symbol: "UNIONBANK" }],
  sells: [{ symbol: "TATAELXSI" }],
});
assert.deepEqual(rewritten?.buys, ["UNIONBANK"]);
assert.equal(JSON.parse(readFileSync(path.join(dir, "2026-12-18.json"), "utf8")).buys[0].symbol, "UNIONBANK");
assert.equal(listArchive(dir).length, 2);

console.log("preopen archive tests passed");
