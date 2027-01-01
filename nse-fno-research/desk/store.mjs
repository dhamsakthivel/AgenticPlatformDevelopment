import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { sql, usesPostgres } from "./db.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const cacheDir = path.join(here, ".cache");
const archiveDir = path.join(cacheDir, "preopen");
const seedDir = path.join(here, "seed", "preopen");
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const files = {
  preopen: path.join(cacheDir, "preopen-latest.json"),
  morning: path.join(cacheDir, "morning-latest.json"),
  range: path.join(cacheDir, "range-latest.json"),
  patterns: path.join(cacheDir, "patterns-latest.json"),
  growth: path.join(cacheDir, "growth-latest.json"),
  sectors: path.join(cacheDir, "sectors-latest.json"),
  direction: path.join(cacheDir, "direction-latest.json"),
  profile: path.join(cacheDir, "profile-latest.json"),
  sar: path.join(cacheDir, "sar-latest.json"),
};

function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

function writeJson(file, body) {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(body));
}

export async function readCache(key) {
  if (!usesPostgres() && process.env.DESK_STORE !== "database") return readJson(files[key]);
  const rows = await sql("select payload from desk_cache where cache_key = $1", [key]);
  return rows[0]?.payload ?? null;
}

export async function writeCache(key, body) {
  if (!usesPostgres() && process.env.DESK_STORE !== "database") {
    writeJson(files[key], body);
    return;
  }
  await sql(
    `insert into desk_cache (cache_key, payload, saved_at)
     values ($1, $2::jsonb, now())
     on conflict (cache_key) do update set payload = excluded.payload, saved_at = now()`,
    [key, JSON.stringify(body)],
  );
}

function archiveEntry(scan) {
  const sessionDate = typeof scan?.sessionDate === "string" ? scan.sessionDate : "";
  if (!DATE.test(sessionDate) || !Array.isArray(scan.buys) || !Array.isArray(scan.sells)) return null;
  return {
    sessionDate,
    sessionLabel: typeof scan.sessionLabel === "string" && scan.sessionLabel ? scan.sessionLabel : sessionDate,
    asOf: typeof scan.asOf === "string" ? scan.asOf : null,
    buys: scan.buys.map((row) => row.symbol).filter((symbol) => typeof symbol === "string" && symbol.length > 0),
    sells: scan.sells.map((row) => row.symbol).filter((symbol) => typeof symbol === "string" && symbol.length > 0),
  };
}

export async function writeArchive(scan) {
  const entry = archiveEntry(scan);
  if (!entry) return null;
  if (!usesPostgres() && process.env.DESK_STORE !== "database") {
    writeJson(path.join(archiveDir, `${entry.sessionDate}.json`), scan);
    return entry;
  }
  await sql(
    `insert into premarket_archive (session_date, payload, saved_at)
     values ($1, $2::jsonb, now())
     on conflict (session_date) do update set payload = excluded.payload, saved_at = now()`,
    [entry.sessionDate, JSON.stringify(scan)],
  );
  return entry;
}

export async function readArchive(sessionDate) {
  if (!DATE.test(sessionDate)) return null;
  if (!usesPostgres() && process.env.DESK_STORE !== "database") {
    const scan = readJson(path.join(archiveDir, `${sessionDate}.json`));
    return archiveEntry(scan) ? scan : null;
  }
  const rows = await sql("select payload from premarket_archive where session_date = $1", [sessionDate]);
  const scan = rows[0]?.payload ?? null;
  return archiveEntry(scan) ? scan : null;
}

export async function listArchive() {
  if (!usesPostgres() && process.env.DESK_STORE !== "database") {
    let names = [];
    try {
      names = readdirSync(archiveDir);
    } catch {
      return [];
    }
    const entries = [];
    for (const name of names) {
      if (!name.endsWith(".json")) continue;
      const scan = await readArchive(name.slice(0, -5));
      const entry = scan ? archiveEntry(scan) : null;
      if (entry) entries.push(entry);
    }
    entries.sort((a, b) => b.sessionDate.localeCompare(a.sessionDate));
    return entries;
  }
  const rows = await sql("select payload from premarket_archive order by session_date desc");
  return rows.map((row) => archiveEntry(row.payload)).filter(Boolean);
}

export async function seedArchive() {
  if (!existsSync(seedDir)) return;
  for (const name of readdirSync(seedDir)) {
    if (!name.endsWith(".json")) continue;
    const sessionDate = name.slice(0, -5);
    if (await readArchive(sessionDate)) continue;
    const scan = readJson(path.join(seedDir, name));
    if (scan) await writeArchive(scan);
  }
}
