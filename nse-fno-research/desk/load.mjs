import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as candleentry from "./generated/bot_lib_candleentry.mjs";
import * as direction from "./generated/bot_lib_direction.mjs";
import * as growth from "./generated/bot_lib_growth.mjs";
import * as market from "./generated/bot_lib_market.mjs";
import * as note from "./generated/bot_lib_note.mjs";
import * as moneycontrol from "./generated/bot_lib_moneycontrol.mjs";
import * as morning from "./generated/bot_lib_morning.mjs";
import * as optionchain from "./generated/bot_lib_optionchain.mjs";
import * as patterns from "./generated/bot_lib_patterns.mjs";
import * as preopenArchive from "./generated/bot_lib_preopen-archive.mjs";
import * as preopen from "./generated/bot_lib_preopen.mjs";
import * as range from "./generated/bot_lib_range.mjs";
import * as reversal from "./generated/bot_lib_reversal.mjs";
import * as sectors from "./generated/bot_lib_sectors.mjs";
import * as profilesignal from "./generated/bot_lib_profilesignal.mjs";
import * as sar from "./generated/bot_lib_sar.mjs";
import * as stage2 from "./generated/bot_lib_stage2.mjs";
import * as volume from "./generated/bot_lib_volume.mjs";

const built = {
  "bot/lib/candleentry.ts": candleentry,
  "bot/lib/direction.ts": direction,
  "bot/lib/growth.ts": growth,
  "bot/lib/market.ts": market,
  "bot/lib/note.ts": note,
  "bot/lib/moneycontrol.ts": moneycontrol,
  "bot/lib/morning.ts": morning,
  "bot/lib/optionchain.ts": optionchain,
  "bot/lib/patterns.ts": patterns,
  "bot/lib/preopen-archive.ts": preopenArchive,
  "bot/lib/preopen.ts": preopen,
  "bot/lib/range.ts": range,
  "bot/lib/reversal.ts": reversal,
  "bot/lib/sectors.ts": sectors,
  "bot/lib/profilesignal.ts": profilesignal,
  "bot/lib/sar.ts": sar,
  "bot/lib/stage2.ts": stage2,
  "bot/lib/volume.ts": volume,
};

const here = path.dirname(fileURLToPath(import.meta.url));
const projectDir = path.resolve(here, "..");
const modules = new Map();

function cacheFile(rel) {
  return path.join(here, ".cache", rel.replace(/[\\/]/g, "_").replace(/\.ts$/, ".mjs"));
}

export async function loadModule(rel) {
  if (built[rel]) return built[rel];
  const cached = modules.get(rel);
  if (cached) return cached;
  if (process.env.NODE_ENV === "production") {
    throw new Error("The desk modules were not built.");
  }
  const ts = await import("typescript");
  const sourcePath = path.join(projectDir, rel);
  const source = readFileSync(/* turbopackIgnore: true */ sourcePath, "utf8");
  let js = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
    fileName: sourcePath,
  }).outputText;
  const specs = [...js.matchAll(/from\s+["'](\.\/[^"']+)["']/g)].map((match) => match[1]);
  for (const spec of specs) {
    const depRel = path.posix.normalize(path.posix.join(path.posix.dirname(rel), spec));
    const dep = depRel.endsWith(".ts") ? depRel : `${depRel.replace(/\.js$/, "")}.ts`;
    await loadModule(dep);
    const href = pathToFileURL(cacheFile(dep)).href;
    js = js.replaceAll(`"${spec}"`, JSON.stringify(href)).replaceAll(`'${spec}'`, JSON.stringify(href));
  }
  const file = cacheFile(rel);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, js);
  const loaded = await import(pathToFileURL(file).href);
  modules.set(rel, loaded);
  return loaded;
}
