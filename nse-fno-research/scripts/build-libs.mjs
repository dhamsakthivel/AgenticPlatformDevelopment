import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const projectDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const libDir = path.join(projectDir, "bot", "lib");
const outDir = path.join(projectDir, "desk", "generated");

function outName(rel) {
  return rel.replace(/[\\/]/g, "_").replace(/\.ts$/, ".mjs");
}

mkdirSync(outDir, { recursive: true });

for (const name of readdirSync(libDir)) {
  if (!name.endsWith(".ts") || name.endsWith(".test.ts")) continue;
  const rel = path.posix.join("bot/lib", name);
  const sourcePath = path.join(projectDir, rel);
  let js = ts.transpileModule(readFileSync(sourcePath, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
    fileName: sourcePath,
  }).outputText;
  const specs = [...js.matchAll(/from\s+["'](\.\/[^"']+)["']/g)].map((match) => match[1]);
  for (const spec of specs) {
    const depRel = path.posix.normalize(path.posix.join("bot/lib", spec));
    const dep = depRel.endsWith(".ts") ? depRel : `${depRel.replace(/\.js$/, "")}.ts`;
    const href = `./${outName(dep)}`;
    js = js.replaceAll(`"${spec}"`, JSON.stringify(href)).replaceAll(`'${spec}'`, JSON.stringify(href));
  }
  writeFileSync(path.join(outDir, outName(rel)), js);
}

console.log(`built ${readdirSync(outDir).length} desk modules`);
