// Five chart patterns with the best published chance of a 5% move, traced on the NSE F&O book.
// The rates are Thomas Bulkowski's bull-market studies (thepatternsite.com), not an NSE forecast.
// A hit is a research label. It is not an order.

import { fnoBook } from "./morning";

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export const PATTERN_RULE = 6;
const WING = 4;
const RECENT = 15;
const EXTENDED = 0.08;
const NEAR = 0.04;
const LIST = 5;

export type PatternSide = "Up" | "Down";
export type PatternStatus = "Confirmed" | "Forming";

export type PatternPoint = { index: number; price: number; label?: string };

export type PatternChart = {
  bars: { date: string; high: number; low: number; close: number }[];
  shape: PatternPoint[];
  neckline: { from: number; to: number; fromPrice: number; toPrice: number } | null;
  triggerFrom: number;
  trigger: number;
};

export type PatternHit = {
  symbol: string;
  sector: string;
  close: number;
  status: PatternStatus;
  asOf: string;
  trigger: number;
  distance: number;
  detail: string;
  chart: PatternChart;
};

export type PatternSection = {
  rank: number;
  id: string;
  name: string;
  side: PatternSide;
  reachedFivePercent: number;
  failureRate: number;
  averageMove: string;
  sample: string;
  source: string;
  rule: string;
  matched: number;
  hits: PatternHit[];
  roster: PatternHit[];
};

export type PatternReport = {
  ok: true;
  ready: true;
  ruleVersion: number;
  builtAt: string;
  asOf: string | null;
  scanned: number;
  missed: number;
  patterns: PatternSection[];
  note: string;
};

export type PatternFailure = { ok: false; error: string };

type Bar = { date: string; high: number; low: number; close: number };
type HitDraft = Omit<PatternHit, "chart"> & { score: number; chart?: PatternChart };
type ShapePoint = { at: number; price: number; label?: string };

const CATALOG: Omit<PatternSection, "matched" | "hits" | "roster">[] = [
  {
    rank: 1,
    id: "cup",
    name: "Cup with handle",
    side: "Up",
    reachedFivePercent: 95,
    failureRate: 5,
    averageMove: "Average rise 54% in the study",
    sample: "913 perfect trades",
    source: "https://thepatternsite.com/cup.html",
    rule: "A U-shaped cup of at least 50 sessions and 20% deep, rims within 4%, the low in the middle of the cup, and a handle that gives back 5% to 15% while staying in the upper half. The trigger is a close above the right rim.",
  },
  {
    rank: 2,
    id: "inverse-head-shoulders",
    name: "Inverse head and shoulders",
    side: "Up",
    reachedFivePercent: 89,
    failureRate: 11,
    averageMove: "Average rise 45% in the study",
    sample: "3,197 perfect trades",
    source: "https://thepatternsite.com/hsb.html",
    rule: "Three lows, the middle at least 8% under both shoulders, shoulders within 4%, and the rally between them at least 10% off the head. A close above a falling neckline confirms it. A rising neckline confirms on a close above the right armpit.",
  },
  {
    rank: 3,
    id: "double-bottom",
    name: "Double bottom, Eve and Eve",
    side: "Up",
    reachedFivePercent: 88,
    failureRate: 12,
    averageMove: "Average rise 50% in the study",
    sample: "952 perfect trades",
    source: "https://thepatternsite.com/eedb.html",
    rule: "Two rounded lows, 10 to 40 sessions apart, within 4% of each other, with a peak at least 8% above them. The trigger is a close above that peak.",
  },
  {
    rank: 4,
    id: "head-shoulders",
    name: "Head and shoulders",
    side: "Down",
    reachedFivePercent: 81,
    failureRate: 19,
    averageMove: "Average decline 16% in the study",
    sample: "More than 2,800 perfect trades",
    source: "https://thepatternsite.com/hst.html",
    rule: "Three highs, the middle at least 8% above both shoulders, shoulders within 4%, and the dip between them at least 10% off the head. A close under a rising neckline confirms it. A falling neckline confirms on a close under the right armpit.",
  },
  {
    rank: 5,
    id: "double-top",
    name: "Double top, Eve and Eve",
    side: "Down",
    reachedFivePercent: 80,
    failureRate: 20,
    averageMove: "Average decline 16% in the study",
    sample: "942 perfect trades",
    source: "https://thepatternsite.com/eedt.html",
    rule: "Two rounded highs, 10 to 40 sessions apart, within 4% of each other, with a valley at least 8% under them. The trigger is a close under that valley.",
  },
];

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

function istDate(unix: number): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(unix * 1000));
}

function pivots(bars: Bar[]): { highs: number[]; lows: number[] } {
  const highs: number[] = [];
  const lows: number[] = [];
  for (let index = WING; index < bars.length - WING; index += 1) {
    let high = true;
    let low = true;
    for (let side = 1; side <= WING; side += 1) {
      if (bars[index].high <= bars[index - side].high || bars[index].high <= bars[index + side].high) high = false;
      if (bars[index].low >= bars[index - side].low || bars[index].low >= bars[index + side].low) low = false;
    }
    if (high) highs.push(index);
    if (low) lows.push(index);
  }
  return { highs, lows };
}

function eve(bars: Bar[], index: number, field: "high" | "low"): boolean {
  const pivot = bars[index][field];
  if ((bars[index].high - bars[index].low) / pivot > 0.06) return false;
  let near = 0;
  for (let cursor = index - 2; cursor <= index + 2; cursor += 1) {
    if (cursor < 0 || cursor >= bars.length) continue;
    const value = bars[cursor][field];
    const closeEnough = field === "low" ? value <= pivot * 1.025 : value >= pivot * 0.975;
    if (closeEnough) near += 1;
  }
  return near >= 3;
}

function extreme(bars: Bar[], from: number, to: number, field: "high" | "low"): number {
  let at = from;
  for (let index = from; index <= to; index += 1) {
    const better = field === "high" ? bars[index].high > bars[at].high : bars[index].low < bars[at].low;
    if (better) at = index;
  }
  return at;
}

function attachChart(
  hit: HitDraft,
  bars: Bar[],
  start: number,
  shape: ShapePoint[],
  neckline: { a: number; b: number; ap: number; bp: number } | null,
  triggerFrom: number,
): void {
  const from = Math.max(0, start - 4);
  const last = bars.length - from - 1;
  const shift = (index: number) => Math.max(0, Math.min(last, index - from));
  const seen = new Map<number, ShapePoint>();
  for (const point of shape) {
    const prev = seen.get(point.at);
    if (!prev || point.label) seen.set(point.at, point);
  }
  const ordered = [...seen.values()].sort((a, b) => a.at - b.at);
  hit.chart = {
    bars: bars.slice(from).map((bar) => ({
      date: bar.date,
      high: round(bar.high),
      low: round(bar.low),
      close: round(bar.close),
    })),
    shape: ordered.map((point) => ({
      index: shift(point.at),
      price: round(point.price),
      ...(point.label ? { label: point.label } : {}),
    })),
    neckline: neckline
      ? { from: shift(neckline.a), to: shift(neckline.b), fromPrice: round(neckline.ap), toPrice: round(neckline.bp) }
      : null,
    triggerFrom: shift(triggerFrom),
    trigger: hit.trigger,
  };
}

function live(bars: Bar[], confirm: number, trigger: number, side: PatternSide, detail: string, symbol: string, sector: string): HitDraft | null {
  const last = bars.length - 1;
  const close = bars[last].close;
  const distance = round((close / trigger - 1) * 100);
    if (confirm >= 0) {
    if (confirm < last - (RECENT - 1)) return null;
    const reclaimed = side === "Up" ? close <= trigger * 0.98 : close >= trigger * 1.02;
    if (reclaimed) return null;
    const extended = side === "Up" ? close > trigger * (1 + EXTENDED) : close < trigger * (1 - EXTENDED);
    if (extended) return null;
    return {
      symbol,
      sector,
      close: round(close),
      status: "Confirmed",
      asOf: bars[confirm].date,
      trigger: round(trigger),
      distance,
      detail,
      score: confirm,
    };
  }
  const forming = side === "Up" ? close <= trigger && close >= trigger * (1 - NEAR) : close >= trigger && close <= trigger * (1 + NEAR);
  if (!forming) return null;
  return {
    symbol,
    sector,
    close: round(close),
    status: "Forming",
    asOf: bars[last].date,
    trigger: round(trigger),
    distance,
    detail,
    score: -1000 - Math.abs(distance),
  };
}

function doubleBottom(bars: Bar[], symbol: string, sector: string): HitDraft | null {
  const { lows } = pivots(bars);
  let best: HitDraft | null = null;
  for (let left = 0; left < lows.length; left += 1) {
    for (let right = left + 1; right < lows.length; right += 1) {
      const first = lows[left];
      const second = lows[right];
      const gap = second - first;
      if (gap < 10) continue;
      if (gap > 40) break;
      const lowA = bars[first].low;
      const lowB = bars[second].low;
      if (Math.abs(lowA - lowB) / Math.max(lowA, lowB) > 0.04) continue;
      if (!eve(bars, first, "low") || !eve(bars, second, "low")) continue;
      if (first < 15 || bars[first - 15].close < lowA * 1.05) continue;
      const floor = Math.min(lowA, lowB);
      let pierced = false;
      for (let index = first + 1; index < second; index += 1) {
        if (bars[index].low < floor * 0.99) pierced = true;
      }
      if (pierced) continue;
      const peak = extreme(bars, first + 1, second - 1, "high");
      if (bars[peak].high < Math.max(lowA, lowB) * 1.08) continue;
      const trigger = bars[peak].high;
      let confirm = -1;
      for (let index = second + 1; index < bars.length; index += 1) {
        if (bars[index].close > trigger) {
          confirm = index;
          break;
        }
      }
      const detail = confirm >= 0
        ? `Lows ${round(lowA)} and ${round(lowB)}, peak ${round(trigger)}. Close above the peak on ${bars[confirm].date}.`
        : `Lows ${round(lowA)} and ${round(lowB)}, peak ${round(trigger)}. The peak has not been closed above.`;
      const hit = live(bars, confirm, trigger, "Up", detail, symbol, sector);
      if (hit?.status === "Forming" && bars.length - 1 - second > 25) continue;
      if (hit) {
        attachChart(hit, bars, first, [
          { at: first, price: lowA, label: "Low" },
          { at: peak, price: trigger, label: "Peak" },
          { at: second, price: lowB, label: "Low" },
        ], null, peak);
      }
      if (hit && (!best || hit.score > best.score)) best = hit;
    }
  }
  return best;
}

function doubleTop(bars: Bar[], symbol: string, sector: string): HitDraft | null {
  const { highs } = pivots(bars);
  let best: HitDraft | null = null;
  for (let left = 0; left < highs.length; left += 1) {
    for (let right = left + 1; right < highs.length; right += 1) {
      const first = highs[left];
      const second = highs[right];
      const gap = second - first;
      if (gap < 10) continue;
      if (gap > 40) break;
      const highA = bars[first].high;
      const highB = bars[second].high;
      if (Math.abs(highA - highB) / Math.max(highA, highB) > 0.04) continue;
      if (!eve(bars, first, "high") || !eve(bars, second, "high")) continue;
      if (first < 15 || bars[first - 15].close > highA * 0.95) continue;
      const ceiling = Math.max(highA, highB);
      let pierced = false;
      for (let index = first + 1; index < second; index += 1) {
        if (bars[index].high > ceiling * 1.01) pierced = true;
      }
      if (pierced) continue;
      const valley = extreme(bars, first + 1, second - 1, "low");
      if (bars[valley].low > Math.min(highA, highB) * 0.92) continue;
      const trigger = bars[valley].low;
      let confirm = -1;
      for (let index = second + 1; index < bars.length; index += 1) {
        if (bars[index].close < trigger) {
          confirm = index;
          break;
        }
      }
      const detail = confirm >= 0
        ? `Highs ${round(highA)} and ${round(highB)}, valley ${round(trigger)}. Close under the valley on ${bars[confirm].date}.`
        : `Highs ${round(highA)} and ${round(highB)}, valley ${round(trigger)}. The valley has not been closed under.`;
      const hit = live(bars, confirm, trigger, "Down", detail, symbol, sector);
      if (hit?.status === "Forming" && bars.length - 1 - second > 25) continue;
      if (hit) {
        attachChart(hit, bars, first, [
          { at: first, price: highA, label: "High" },
          { at: valley, price: trigger, label: "Valley" },
          { at: second, price: highB, label: "High" },
        ], null, valley);
      }
      if (hit && (!best || hit.score > best.score)) best = hit;
    }
  }
  return best;
}

function shoulders(
  bars: Bar[],
  points: number[],
  field: "high" | "low",
  side: PatternSide,
  symbol: string,
  sector: string,
): HitDraft | null {
  let best: HitDraft | null = null;
  for (let left = 0; left < points.length; left += 1) {
    for (let head = left + 1; head < points.length; head += 1) {
      const leftSpan = points[head] - points[left];
      if (leftSpan < 8) continue;
      if (leftSpan > 40) break;
      for (let right = head + 1; right < points.length; right += 1) {
        const rightSpan = points[right] - points[head];
        if (rightSpan < 8) continue;
        if (rightSpan > 40) break;
        if (Math.max(leftSpan, rightSpan) / Math.min(leftSpan, rightSpan) > 2) continue;
        const ls = points[left];
        const hd = points[head];
        const rs = points[right];
        const leftPx = bars[ls][field];
        const headPx = bars[hd][field];
        const rightPx = bars[rs][field];
        const prominent = field === "low"
          ? headPx <= leftPx * 0.92 && headPx <= rightPx * 0.92
          : headPx >= leftPx * 1.08 && headPx >= rightPx * 1.08;
        if (!prominent) continue;
        if (Math.abs(leftPx - rightPx) / Math.max(leftPx, rightPx) > 0.04) continue;
        if (ls < 15) continue;
        const prior = bars[ls - 15].close;
        const trend = field === "low" ? prior >= leftPx * 1.05 : prior <= leftPx * 0.95;
        if (!trend) continue;
        const leftArm = extreme(bars, ls + 1, hd - 1, field === "low" ? "high" : "low");
        const rightArm = extreme(bars, hd + 1, rs - 1, field === "low" ? "high" : "low");
        const armA = bars[leftArm][field === "low" ? "high" : "low"];
        const armB = bars[rightArm][field === "low" ? "high" : "low"];
        const lifted = field === "low"
          ? armA >= headPx * 1.1 && armB >= headPx * 1.1
          : armA <= headPx * 0.9 && armB <= headPx * 0.9;
        if (!lifted) continue;
        const rising = armB > armA;
        let confirm = -1;
        let trigger = armB;
        for (let index = rs + 1; index < bars.length; index += 1) {
          const span = rightArm - leftArm;
          const neckline = span === 0 ? armB : armA + ((armB - armA) * (index - leftArm)) / span;
          const level = field === "low"
            ? (rising ? armB : neckline)
            : (rising ? neckline : armB);
          const through = field === "low" ? bars[index].close > level : bars[index].close < level;
          if (through) {
            confirm = index;
            trigger = level;
            break;
          }
        }
        if (confirm < 0) {
          const last = bars.length - 1;
          const span = rightArm - leftArm;
          const neckline = span === 0 ? armB : armA + ((armB - armA) * (last - leftArm)) / span;
          trigger = field === "low" ? (rising ? armB : neckline) : (rising ? neckline : armB);
        }
        const neck = field === "low"
          ? (rising ? "The neckline rises, so the trigger is the right armpit" : "The trigger is the falling neckline")
          : (rising ? "The trigger is the rising neckline" : "The neckline falls, so the trigger is the right armpit");
        const detail = confirm >= 0
          ? `Shoulders ${round(leftPx)} and ${round(rightPx)}, head ${round(headPx)}. ${neck} at ${round(trigger)}. Confirmed on ${bars[confirm].date}.`
          : `Shoulders ${round(leftPx)} and ${round(rightPx)}, head ${round(headPx)}. ${neck} at ${round(trigger)}. That close has not printed.`;
        const hit = live(bars, confirm, trigger, side, detail, symbol, sector);
        if (hit?.status === "Forming" && bars.length - 1 - rs > 25) continue;
        if (hit) {
          const end = confirm >= 0 ? confirm : bars.length - 1;
          const span = rightArm - leftArm;
          const neckEnd = span === 0 ? armB : armA + ((armB - armA) * (end - leftArm)) / span;
          const usesArmpit = field === "low" ? rising : !rising;
          attachChart(hit, bars, ls, [
            { at: ls, price: leftPx, label: "Shoulder" },
            { at: leftArm, price: armA, label: "Neck" },
            { at: hd, price: headPx, label: "Head" },
            { at: rightArm, price: armB, label: "Neck" },
            { at: rs, price: rightPx, label: "Shoulder" },
          ], { a: leftArm, b: end, ap: armA, bp: neckEnd }, usesArmpit ? rightArm : end);
        }
        if (hit && (!best || hit.score > best.score)) best = hit;
      }
    }
  }
  return best;
}

function cup(bars: Bar[], symbol: string, sector: string): HitDraft | null {
  const { highs } = pivots(bars);
  let best: HitDraft | null = null;
  for (const left of highs) {
    for (const right of highs) {
      const width = right - left;
      if (width < 50) continue;
      if (width > 180) break;
      if (right > bars.length - 8) continue;
      const leftPx = bars[left].high;
      const rightPx = bars[right].high;
      if (Math.abs(leftPx - rightPx) / Math.max(leftPx, rightPx) > 0.04) continue;
      const lowAt = extreme(bars, left + 1, right - 1, "low");
      if (lowAt < left + width * 0.3 || lowAt > left + width * 0.7) continue;
      const cupLow = bars[lowAt].low;
      const rim = Math.min(leftPx, rightPx);
      if (cupLow > rim * 0.8) continue;
      let tall = false;
      for (let index = left + 1; index < right; index += 1) {
        if (bars[index].high > Math.max(leftPx, rightPx) * 1.01) tall = true;
      }
      if (tall) continue;
      const depth = rim - cupLow;
      const floor = cupLow + depth * 0.2;
      let rounded = 0;
      for (let index = left; index <= right; index += 1) {
        if (bars[index].low <= floor) rounded += 1;
      }
      if (rounded < 5) continue;
      const handleEnd = Math.min(bars.length - 1, right + 15);
      if (handleEnd < right + 5) continue;
      let handleLowAt = right + 1;
      let handleStop = handleEnd;
      for (let index = right + 1; index <= handleEnd; index += 1) {
        if (bars[index].low < bars[handleLowAt].low) handleLowAt = index;
        if (index >= right + 5 && bars[index].close > rightPx) {
          handleStop = index;
          break;
        }
      }
      if (handleLowAt >= handleStop) continue;
      const handleDrop = (rightPx - bars[handleLowAt].low) / rightPx;
      if (handleDrop < 0.05 || handleDrop > 0.15) continue;
      const halfway = cupLow + depth / 2;
      if (bars[handleLowAt].low < halfway) continue;
      let trigger = rightPx;
      for (let index = right; index <= handleLowAt; index += 1) trigger = Math.max(trigger, bars[index].high);
      let confirm = -1;
      for (let index = handleLowAt + 1; index < bars.length; index += 1) {
        if (bars[index].close > trigger) {
          confirm = index;
          break;
        }
      }
      const detail = confirm >= 0
        ? `Cup low ${round(cupLow)}, right rim ${round(rightPx)}, handle low ${round(bars[handleLowAt].low)}. Close above ${round(trigger)} on ${bars[confirm].date}.`
        : `Cup low ${round(cupLow)}, right rim ${round(rightPx)}, handle low ${round(bars[handleLowAt].low)}. A close above ${round(trigger)} has not printed.`;
      const hit = live(bars, confirm, trigger, "Up", detail, symbol, sector);
      if (hit?.status === "Forming" && bars.length - 1 - handleLowAt > 20) continue;
      if (hit) {
        const shape: ShapePoint[] = [{ at: left, price: leftPx, label: "Rim" }];
        for (let step = 1; step < 5; step += 1) {
          const at = Math.round(left + ((right - left) * step) / 5);
          if (at !== lowAt && at !== right) shape.push({ at, price: bars[at].low });
        }
        shape.push(
          { at: lowAt, price: cupLow, label: "Cup" },
          { at: right, price: rightPx, label: "Rim" },
          { at: handleLowAt, price: bars[handleLowAt].low, label: "Handle" },
        );
        attachChart(hit, bars, left, shape, null, right);
      }
      if (hit && (!best || hit.score > best.score)) best = hit;
    }
  }
  return best;
}

function traceOne(bars: Bar[], symbol: string, sector: string): Map<string, HitDraft> {
  const found = new Map<string, HitDraft>();
  const pairs: [string, HitDraft | null][] = [
    ["cup", cup(bars, symbol, sector)],
    ["inverse-head-shoulders", shoulders(bars, pivots(bars).lows, "low", "Up", symbol, sector)],
    ["double-bottom", doubleBottom(bars, symbol, sector)],
    ["head-shoulders", shoulders(bars, pivots(bars).highs, "high", "Down", symbol, sector)],
    ["double-top", doubleTop(bars, symbol, sector)],
  ];
  for (const [id, hit] of pairs) {
    if (hit) found.set(id, hit);
  }
  return found;
}

async function dailyBars(symbol: string): Promise<Bar[] | null> {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(`${symbol}.NS`)}?interval=1d&range=1y&includePrePost=false`;
  const response = await fetch(url, {
    headers: { "user-agent": USER_AGENT, accept: "application/json" },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) return null;
  const body = await response.json() as {
    chart?: { result?: Array<{ timestamp?: number[]; indicators?: { quote?: Array<Record<string, Array<number | null>>> } }> };
  };
  const result = body.chart?.result?.[0];
  const times = result?.timestamp;
  const quote = result?.indicators?.quote?.[0];
  if (!times || !quote) return null;
  const bars: Bar[] = [];
  for (let index = 0; index < times.length; index += 1) {
    const high = quote.high?.[index];
    const low = quote.low?.[index];
    const close = quote.close?.[index];
    if (typeof high !== "number" || typeof low !== "number" || typeof close !== "number") continue;
    bars.push({ date: istDate(times[index]), high, low, close });
  }
  return bars.length >= 80 ? bars : null;
}

async function pool<T>(items: T[], limit: number, task: (item: T) => Promise<void>): Promise<void> {
  let cursor = 0;
  async function worker(): Promise<void> {
    while (cursor < items.length) {
      const item = items[cursor];
      cursor += 1;
      await task(item);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()));
}

function orderedHits(hits: HitDraft[]): PatternHit[] {
  return [...hits]
    .filter((hit): hit is HitDraft & { chart: PatternChart } => hit.chart !== undefined)
    .sort((a, b) => b.score - a.score)
    .map(({ score: _score, ...hit }) => hit);
}

export async function patternReport(): Promise<PatternReport | PatternFailure> {
  try {
    const book = fnoBook();
    const found = new Map<string, HitDraft[]>(CATALOG.map((pattern) => [pattern.id, []]));
    let missed = 0;
    let asOf: string | null = null;
    await pool(book, 8, async (name) => {
      try {
        const bars = await dailyBars(name.symbol);
        if (!bars) {
          missed += 1;
          return;
        }
        asOf = bars[bars.length - 1].date;
        for (const [id, hit] of traceOne(bars, name.symbol, name.sector)) {
          found.get(id)?.push(hit);
        }
      } catch {
        missed += 1;
      }
    });
    if (missed === book.length) return { ok: false, error: "No daily charts came back for the F&O book." };
    const patterns: PatternSection[] = CATALOG.map((pattern) => {
      const hits = orderedHits(found.get(pattern.id) ?? []);
      return { ...pattern, matched: hits.length, hits: hits.slice(0, LIST), roster: hits };
    });
    return {
      ok: true,
      ready: true,
      ruleVersion: PATTERN_RULE,
      builtAt: new Date().toISOString(),
      asOf,
      scanned: book.length,
      missed,
      patterns,
      note: "The percentage is the share of Bulkowski's bull-market trades that moved at least 5% in the breakout direction before reversing. The average move runs to the extreme before a 20% reversal, on perfect trades, without costs. The study is US equities. A listed name matches the shape on the NSE F&O book. Confirmed means that close printed in the last 15 sessions, the last close has not given the trigger back by more than 2%, and the move has not already run more than 8% past the trigger. Forming means the shape is complete and the last close is within 4% of the trigger. It is a research label, not an order.",
    };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Pattern scan failed." };
  }
}
