// Dated copies of each premarket Buy and Sell scan.
// The desk keeps the latest scan separately. These files stay after the next session.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

export type ArchiveRow = {
  symbol: string;
};

export type ArchiveScan = {
  ok?: boolean;
  ready?: boolean;
  sessionDate?: string;
  sessionLabel?: string;
  asOf?: string | null;
  buys?: ArchiveRow[];
  sells?: ArchiveRow[];
};

export type ArchiveEntry = {
  sessionDate: string;
  sessionLabel: string;
  asOf: string | null;
  buys: string[];
  sells: string[];
};

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function archiveFileName(sessionDate: string): string | null {
  return DATE.test(sessionDate) ? `${sessionDate}.json` : null;
}

function symbols(rows: ArchiveRow[] | undefined): string[] {
  return (rows || []).map((row) => row.symbol).filter((symbol) => symbol.length > 0);
}

export function archiveEntry(scan: ArchiveScan): ArchiveEntry | null {
  const sessionDate = typeof scan.sessionDate === "string" ? scan.sessionDate : "";
  if (!archiveFileName(sessionDate) || !Array.isArray(scan.buys) || !Array.isArray(scan.sells)) return null;
  return {
    sessionDate,
    sessionLabel: typeof scan.sessionLabel === "string" && scan.sessionLabel ? scan.sessionLabel : sessionDate,
    asOf: typeof scan.asOf === "string" ? scan.asOf : null,
    buys: symbols(scan.buys),
    sells: symbols(scan.sells),
  };
}

export function writeArchive(dir: string, scan: ArchiveScan): ArchiveEntry | null {
  const entry = archiveEntry(scan);
  const file = entry ? archiveFileName(entry.sessionDate) : null;
  if (!entry || !file) return null;
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, file), JSON.stringify(scan));
  return entry;
}

export function readArchive(dir: string, sessionDate: string): ArchiveScan | null {
  const file = archiveFileName(sessionDate);
  if (!file) return null;
  try {
    const scan = JSON.parse(readFileSync(path.join(dir, file), "utf8")) as ArchiveScan;
    return archiveEntry(scan) ? scan : null;
  } catch {
    return null;
  }
}

export function listArchive(dir: string): ArchiveEntry[] {
  let names: string[] = [];
  try {
    names = readdirSync(dir);
  } catch {
    return [];
  }
  const entries: ArchiveEntry[] = [];
  for (const name of names) {
    if (!name.endsWith(".json")) continue;
    const sessionDate = name.slice(0, -5);
    const scan = readArchive(dir, sessionDate);
    const entry = scan ? archiveEntry(scan) : null;
    if (entry) entries.push(entry);
  }
  entries.sort((a, b) => b.sessionDate.localeCompare(a.sessionDate));
  return entries;
}
