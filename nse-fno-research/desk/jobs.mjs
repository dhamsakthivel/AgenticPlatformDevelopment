import { loadModule } from "./load.mjs";
import { readArchive, readCache, seedArchive, writeArchive } from "./store.mjs";

import { runMorning, runPremarket } from "./handler.mjs";

function morningStale(morning, saved, now = new Date()) {
  if (!saved || saved.ruleVersion !== morning.MORNING_RULE) return true;
  if (saved.briefingKey !== morning.briefingKey(now)) return true;
  const slot = morning.briefingSlot(now).getTime();
  return now.getTime() >= slot && Date.parse(saved.builtAt) < slot;
}

function armPremarket(preopen) {
  const next = preopen.nextPremarketAt(new Date());
  const wait = Math.max(1000, next.getTime() - Date.now());
  console.log(`Premarket scan  ${preopen.premarketLabel(next)}`);
  setTimeout(() => {
    runPremarket()
      .then((scan) => {
        if (scan.ok) console.log(`Premarket saved  ${scan.sessionLabel} ${scan.asOf || ""}`.trim());
        else console.log(`Premarket scan failed. ${scan.error}`);
      })
      .catch((error) => {
        console.log(`Premarket scan failed. ${error instanceof Error ? error.message : "Unknown error"}`);
      })
      .finally(() => armPremarket(preopen));
  }, wait);
}

function armMorning(morning) {
  const next = morning.nextMorningAt(new Date());
  const wait = Math.max(1000, next.getTime() - Date.now());
  console.log(`Morning brief  ${morning.morningLabel(next)}`);
  setTimeout(() => {
    runMorning()
      .then((report) => {
        if (report.ok) console.log(`Morning brief saved  ${report.briefingLabel}`);
        else console.log(`Morning brief failed. ${report.error}`);
      })
      .catch((error) => {
        console.log(`Morning brief failed. ${error instanceof Error ? error.message : "Unknown error"}`);
      })
      .finally(() => armMorning(morning));
  }, wait);
}

export async function startDeskJobs() {
  if (globalThis.deskJobsStarted) return;
  globalThis.deskJobsStarted = true;
  await seedArchive();
  const preopen = await loadModule("bot/lib/preopen.ts");
  const savedPremarket = await readCache("preopen");
  if (savedPremarket?.sessionDate && savedPremarket?.buys && savedPremarket?.sells) {
    await writeArchive(savedPremarket);
  }
  const saved = await readCache("preopen");
  const today = preopen.istDateKey(new Date());
  const due = preopen.premarketDue(new Date()) && (saved?.sessionDate !== today || saved?.ruleVersion !== preopen.PREMARKET_RULE || preopen.premarketThin(saved));
  const missingLatest = Boolean(saved?.sessionDate) && !(await readArchive(saved.sessionDate));
  if (due || missingLatest || !saved) {
    runPremarket()
      .then((scan) => {
        if (scan.ok) console.log(`Premarket saved  ${scan.sessionLabel} ${scan.asOf || ""}`.trim());
        else console.log(`Premarket scan failed. ${scan.error}`);
      })
      .catch((error) => {
        console.log(`Premarket scan failed. ${error instanceof Error ? error.message : "Unknown error"}`);
      });
  } else if (!preopen.premarketDue(new Date())) {
    runPremarket()
      .then((scan) => {
        if (scan.ok) console.log(`Premarket archived  ${scan.sessionLabel} ${scan.asOf || ""}`.trim());
        else console.log(`Premarket scan failed. ${scan.error}`);
      })
      .catch((error) => {
        console.log(`Premarket scan failed. ${error instanceof Error ? error.message : "Unknown error"}`);
      });
  }
  armPremarket(preopen);

  const morning = await loadModule("bot/lib/morning.ts");
  const savedMorning = await readCache("morning");
  if (morningStale(morning, savedMorning)) {
    runMorning()
      .then((report) => {
        if (report.ok) console.log(`Morning brief saved  ${report.briefingLabel}`);
        else console.log(`Morning brief failed. ${report.error}`);
      })
      .catch((error) => {
        console.log(`Morning brief failed. ${error instanceof Error ? error.message : "Unknown error"}`);
      });
  }
  armMorning(morning);
}
