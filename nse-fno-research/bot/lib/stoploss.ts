// Decides the stop for an open position. It does not talk to the broker.

export const STOP_TAG = "desk-sl";

export type DistanceUnit = "points" | "percent";
export type StopMode = "trail" | "fixed";

export type StopRule = {
  mode: StopMode;
  distance: number;
  unit: DistanceUnit;
  step: number;
  products: string[];
};

export const DEFAULT_RULE: StopRule = {
  mode: "trail",
  distance: 1,
  unit: "percent",
  step: 0.05,
  products: [],
};

export type PositionView = {
  instrumentId: string;
  tradingSymbol: string;
  exchange: string;
  product: string;
  netQuantity: number;
  netAveragePrice: number;
  tickSize: number;
  last: number | null;
};

export type OrderView = {
  brokerOrderId: string;
  instrumentId: string;
  tradingSymbol: string;
  exchange: string;
  product: string;
  transactionType: "BUY" | "SELL";
  quantity: number;
  trigger: number;
  orderTag: string;
  orderType: string;
  status: string;
};

export type PlaceAction = {
  kind: "place";
  key: string;
  symbol: string;
  exchange: string;
  instrumentId: string;
  product: string;
  transactionType: "BUY" | "SELL";
  quantity: number;
  trigger: number;
  reason: string;
};

export type ModifyAction = {
  kind: "modify";
  key: string;
  brokerOrderId: string;
  symbol: string;
  transactionType: "BUY" | "SELL";
  quantity: number;
  trigger: number;
  reason: string;
};

export type CancelAction = {
  kind: "cancel";
  key: string;
  brokerOrderId: string;
  symbol: string;
  reason: string;
};

export type StopAction = PlaceAction | ModifyAction | CancelAction;

export type PlanRow = {
  key: string;
  symbol: string;
  exchange: string;
  product: string;
  side: "long" | "short" | "flat";
  quantity: number;
  average: number;
  last: number | null;
  trigger: number | null;
  workingTrigger: number | null;
  action: "place" | "modify" | "cancel" | "hold" | "skip";
  reason: string;
};

const TERMINAL = new Set(["COMPLETE", "COMPLETED", "REJECTED", "CANCELLED", "CANCELED", "TRADED"]);
const MAX_QTY = 5_000_000;

export function isWorkingStatus(status: string): boolean {
  const norm = status.trim().toUpperCase().replace(/\s+/g, " ");
  if (!norm) return true;
  return !TERMINAL.has(norm);
}

export function positionKey(exchange: string, instrumentId: string, product: string): string {
  return `${exchange}|${instrumentId}|${product}`;
}

export function normalizeRule(input: unknown): { ok: true; rule: StopRule } | { ok: false; error: string } {
  const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const mode = raw.mode === "fixed" ? "fixed" : raw.mode === "trail" ? "trail" : null;
  const unit = raw.unit === "points" ? "points" : raw.unit === "percent" ? "percent" : null;
  const distance = typeof raw.distance === "number" ? raw.distance : Number(raw.distance);
  const step = typeof raw.step === "number" ? raw.step : Number(raw.step);
  if (!mode) return { ok: false, error: "Choose a trailing stop or a fixed stop." };
  if (!unit) return { ok: false, error: "Choose points or percent." };
  if (!Number.isFinite(distance) || distance <= 0) return { ok: false, error: "The stop distance has to be above zero." };
  if (unit === "percent" && distance > 20) return { ok: false, error: "A percent stop is capped at 20." };
  if (unit === "points" && distance > 100_000) return { ok: false, error: "A points stop is capped at 100000." };
  if (!Number.isFinite(step) || step < 0 || step > 10_000) return { ok: false, error: "The step has to be zero or a positive number up to 10000." };
  const products = parseProducts(raw.products);
  if (products === null) return { ok: false, error: "Products are short exchange codes, separated by commas." };
  return { ok: true, rule: { mode, unit, distance, step, products } };
}

function parseProducts(value: unknown): string[] | null {
  const source = Array.isArray(value)
    ? value.map((item) => String(item))
    : typeof value === "string"
      ? value.split(",")
      : [];
  const products = source.map((item) => item.trim().toUpperCase()).filter(Boolean);
  if (products.length > 8) return null;
  if (products.some((item) => !/^[A-Z0-9]{1,16}$/.test(item))) return null;
  return [...new Set(products)];
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : typeof value === "number" && Number.isFinite(value) ? String(value) : "";
}

function num(value: unknown): number | null {
  const parsed = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
  return Number.isFinite(parsed) ? parsed : null;
}

export function mapPosition(raw: unknown): PositionView | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  const instrumentId = text(row.instrumentId);
  const exchange = text(row.exchange);
  const product = text(row.product);
  const netQuantity = num(row.netQuantity);
  if (!instrumentId || !exchange || !product || netQuantity === null) return null;
  const tick = num(row.ticksize) ?? num(row.tickSize);
  return {
    instrumentId,
    tradingSymbol: text(row.tradingSymbol) || instrumentId,
    exchange,
    product,
    netQuantity,
    netAveragePrice: num(row.netAveragePrice) ?? 0,
    tickSize: tick && tick > 0 ? tick : 0.05,
    last: null,
  };
}

export function mapOrder(raw: unknown): OrderView | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  const side = text(row.transactionType).toUpperCase();
  const instrumentId = text(row.instrumentId);
  const exchange = text(row.exchange);
  const product = text(row.product);
  const brokerOrderId = text(row.brokerOrderId);
  const quantity = num(row.quantity);
  if ((side !== "BUY" && side !== "SELL") || !instrumentId || !exchange || !product || !brokerOrderId || quantity === null) {
    return null;
  }
  return {
    brokerOrderId,
    instrumentId,
    tradingSymbol: text(row.tradingSymbol) || instrumentId,
    exchange,
    product,
    transactionType: side,
    quantity,
    trigger: num(row.slTriggerPrice) ?? 0,
    orderTag: text(row.orderTag),
    orderType: text(row.orderType),
    status: text(row.orderStatus),
  };
}

function managed(product: string, rule: StopRule): boolean {
  if (!rule.products.length) return true;
  return rule.products.includes(product.toUpperCase());
}

function isStopType(orderType: string): boolean {
  const kind = orderType.toUpperCase().replace(/[\s_-]/g, "");
  return kind === "SL" || kind === "SLM" || kind === "STOPLOSS" || kind === "STOPLOSSMARKET";
}

function roundTick(price: number, tick: number, toward: "down" | "up"): number {
  const steps = price / tick;
  const count = toward === "down" ? Math.floor(steps + 1e-8) : Math.ceil(steps - 1e-8);
  const places = Math.min(4, (tick.toString().split(".")[1] || "").length);
  return Number((count * tick).toFixed(places));
}

function targetStop(position: PositionView, rule: StopRule): { trigger: number | null; reason: string } {
  if (position.last === null || !(position.last > 0)) {
    return { trigger: null, reason: "No last price, so no stop was placed." };
  }
  const basis = rule.mode === "fixed" ? position.netAveragePrice : position.last;
  if (!(basis > 0)) return { trigger: null, reason: "The average price is missing, so no fixed stop was placed." };
  const distance = rule.unit === "percent" ? (basis * rule.distance) / 100 : rule.distance;
  if (!(distance > 0)) return { trigger: null, reason: "The stop distance is empty." };
  const raw = position.netQuantity > 0 ? basis - distance : basis + distance;
  const trigger = roundTick(raw, position.tickSize > 0 ? position.tickSize : 0.05, position.netQuantity > 0 ? "down" : "up");
  if (!(trigger > 0) || (position.netQuantity > 0 ? trigger >= position.last : trigger <= position.last)) {
    return { trigger: null, reason: "The stop would sit through the last price, so nothing was placed." };
  }
  return { trigger, reason: "" };
}

function tightens(long: boolean, current: number, next: number, step: number): boolean {
  if (long) return next >= current + Math.max(step, 0) - 1e-9;
  return next <= current - Math.max(step, 0) + 1e-9;
}

function tighter(long: boolean, left: number, right: number): boolean {
  return long ? left > right : left < right;
}

export function planStops(positions: PositionView[], orders: OrderView[], rule: StopRule): { rows: PlanRow[]; actions: StopAction[] } {
  const rows: PlanRow[] = [];
  const actions: StopAction[] = [];
  const open = new Map<string, PositionView>();
  const keep = new Set<string>();
  for (const position of positions) {
    if (!managed(position.product, rule) || position.netQuantity === 0) continue;
    const key = positionKey(position.exchange, position.instrumentId, position.product);
    if (!Number.isInteger(position.netQuantity) || Math.abs(position.netQuantity) > MAX_QTY) {
      keep.add(key);
      rows.push({
        key,
        symbol: position.tradingSymbol,
        exchange: position.exchange,
        product: position.product,
        side: position.netQuantity > 0 ? "long" : "short",
        quantity: Math.abs(position.netQuantity),
        average: position.netAveragePrice,
        last: position.last,
        trigger: null,
        workingTrigger: null,
        action: "skip",
        reason: "The position size is not a whole number this desk will send.",
      });
      continue;
    }
    open.set(key, position);
  }

  const working = orders.filter((order) => isWorkingStatus(order.status));
  const consumed = new Set<string>();

  for (const [key, position] of open) {
    const long = position.netQuantity > 0;
    const protective: "BUY" | "SELL" = long ? "SELL" : "BUY";
    const quantity = Math.abs(position.netQuantity);
    const ours = working.filter(
      (order) =>
        positionKey(order.exchange, order.instrumentId, order.product) === key &&
        order.transactionType === protective &&
        order.orderTag === STOP_TAG,
    );
    const foreign = working.filter(
      (order) =>
        positionKey(order.exchange, order.instrumentId, order.product) === key &&
        order.transactionType === protective &&
        order.orderTag !== STOP_TAG &&
        isStopType(order.orderType),
    );
    for (const order of ours) consumed.add(order.brokerOrderId);
    const { trigger, reason } = targetStop(position, rule);
    const base = {
      key,
      symbol: position.tradingSymbol,
      exchange: position.exchange,
      product: position.product,
      side: long ? "long" as const : "short" as const,
      quantity,
      average: position.netAveragePrice,
      last: position.last,
    };
    if (trigger === null) {
      rows.push({
        ...base,
        trigger: null,
        workingTrigger: ours[0]?.trigger ?? foreign[0]?.trigger ?? null,
        action: ours.length ? "hold" : "skip",
        reason: ours.length ? "The last price is through the stop. The working stop stays." : reason,
      });
      continue;
    }
    if (!ours.length && foreign.length) {
      rows.push({
        ...base,
        trigger,
        workingTrigger: foreign[0].trigger,
        action: "skip",
        reason: "A stop is already working on this position. The desk leaves orders it did not place.",
      });
      continue;
    }
    if (!ours.length) {
      const action: PlaceAction = {
        kind: "place",
        key,
        symbol: position.tradingSymbol,
        exchange: position.exchange,
        instrumentId: position.instrumentId,
        product: position.product,
        transactionType: protective,
        quantity,
        trigger,
        reason: long ? "Long position with no stop. Place a sell stop." : "Short position with no stop. Place a buy stop.",
      };
      actions.push(action);
      rows.push({ ...base, trigger, workingTrigger: null, action: "place", reason: action.reason });
      continue;
    }
    const keeper = ours.reduce((best, order) => (tighter(long, order.trigger, best.trigger) ? order : best));
    for (const extra of ours) {
      if (extra.brokerOrderId === keeper.brokerOrderId) continue;
      const cancel: CancelAction = {
        kind: "cancel",
        key,
        brokerOrderId: extra.brokerOrderId,
        symbol: position.tradingSymbol,
        reason: "A second desk stop is working. Cancel the extra one.",
      };
      actions.push(cancel);
      rows.push({ ...base, trigger, workingTrigger: extra.trigger, action: "cancel", reason: cancel.reason });
    }
    const move = tightens(long, keeper.trigger, trigger, rule.step);
    const qtyChanged = keeper.quantity !== quantity;
    if (move || qtyChanged) {
      const action: ModifyAction = {
        kind: "modify",
        key,
        brokerOrderId: keeper.brokerOrderId,
        symbol: position.tradingSymbol,
        transactionType: protective,
        quantity,
        trigger: move ? trigger : keeper.trigger,
        reason: move ? "The stop tightens with the trade." : "The stop quantity follows the open position.",
      };
      actions.push(action);
      rows.push({
        ...base,
        trigger: action.trigger,
        workingTrigger: keeper.trigger,
        action: "modify",
        reason: action.reason,
      });
      continue;
    }
    rows.push({
      ...base,
      trigger: keeper.trigger,
      workingTrigger: keeper.trigger,
      action: "hold",
      reason: "The working stop already covers this position.",
    });
  }

  for (const order of working) {
    if (order.orderTag !== STOP_TAG || consumed.has(order.brokerOrderId)) continue;
    if (!managed(order.product, rule)) continue;
    const key = positionKey(order.exchange, order.instrumentId, order.product);
    if (keep.has(key)) continue;
    const cancel: CancelAction = {
      kind: "cancel",
      key,
      brokerOrderId: order.brokerOrderId,
      symbol: order.tradingSymbol,
      reason: "The position is flat or the stop is on the wrong side. Cancel the leftover desk stop.",
    };
    actions.push(cancel);
    rows.push({
      key,
      symbol: order.tradingSymbol,
      exchange: order.exchange,
      product: order.product,
      side: "flat",
      quantity: order.quantity,
      average: 0,
      last: null,
      trigger: null,
      workingTrigger: order.trigger,
      action: "cancel",
      reason: cancel.reason,
    });
  }

  return { rows, actions };
}

export type QuoteBook = Record<string, number | null>;

export type StopBroker = {
  positions: () => Promise<unknown[]>;
  orders: () => Promise<unknown[]>;
  quotes: (items: { exchange: string; instrumentId: string }[]) => Promise<QuoteBook>;
  place: (action: PlaceAction) => Promise<string>;
  modify: (action: ModifyAction) => Promise<void>;
  cancel: (action: CancelAction) => Promise<void>;
};

export type CycleResult = {
  ok: true;
  rows: PlanRow[];
  results: Array<{ action: string; symbol: string; trigger: number | null; sent: boolean; detail: string }>;
  error: string | null;
};

export async function runStopCycle(
  broker: StopBroker,
  rule: StopRule,
  send: boolean,
  recent: Map<string, number>,
  now = Date.now(),
): Promise<CycleResult> {
  const [rawPositions, rawOrders] = await Promise.all([broker.positions(), broker.orders()]);
  const positions = rawPositions.map(mapPosition).filter((row): row is PositionView => row !== null);
  const orders = rawOrders.map(mapOrder).filter((row): row is OrderView => row !== null);
  const quoted = positions.filter((position) => position.netQuantity !== 0 && managed(position.product, rule));
  const quotes = quoted.length
    ? await broker.quotes(quoted.map((position) => ({ exchange: position.exchange, instrumentId: position.instrumentId })))
    : {};
  for (const position of quoted) {
    const last = quotes[`${position.exchange}|${position.instrumentId}`];
    position.last = typeof last === "number" && last > 0 ? last : null;
  }
  const plan = planStops(positions, orders, rule);
  const tradable = plan.actions.filter((action) => action.kind === "place" || action.kind === "modify" || action.kind === "cancel");
  if (tradable.length > 25) {
    return {
      ok: true,
      rows: plan.rows,
      results: [],
      error: "More than 25 stop changes in one pass. Nothing was sent.",
    };
  }
  const results: CycleResult["results"] = [];
  for (const action of plan.actions) {
    if (!send) {
      results.push({
        action: action.kind,
        symbol: action.symbol,
        trigger: "trigger" in action ? action.trigger : null,
        sent: false,
        detail: action.reason,
      });
      continue;
    }
    if (action.kind === "place") {
      const placedAt = recent.get(action.key);
      if (placedAt !== undefined && now - placedAt < 20_000) {
        results.push({
          action: "hold",
          symbol: action.symbol,
          trigger: action.trigger,
          sent: false,
          detail: "Waiting for the new stop to show in the order book.",
        });
        continue;
      }
      await broker.place(action);
      recent.set(action.key, now);
      results.push({ action: "place", symbol: action.symbol, trigger: action.trigger, sent: true, detail: action.reason });
      continue;
    }
    if (action.kind === "modify") {
      await broker.modify(action);
      results.push({ action: "modify", symbol: action.symbol, trigger: action.trigger, sent: true, detail: action.reason });
      continue;
    }
    await broker.cancel(action);
    results.push({ action: "cancel", symbol: action.symbol, trigger: null, sent: true, detail: action.reason });
  }
  for (const [key, placedAt] of recent) {
    const visible = orders.some(
      (order) =>
        order.orderTag === STOP_TAG &&
        positionKey(order.exchange, order.instrumentId, order.product) === key &&
        isWorkingStatus(order.status),
    );
    if (visible || now - placedAt > 60_000) recent.delete(key);
  }
  return { ok: true, rows: plan.rows, results, error: null };
}
