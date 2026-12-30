import { serverKey } from "./status.ts";
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { DriverFrame } from "./types.ts";
import type { Snapshot } from "./types.ts";

const intervalSeconds = 30;
const retentionSeconds = 86400;
const kinds = ["overview", "poi", "order", "driver"] as const;
type Kind = typeof kinds[number];
const windows = ["900", "3600", "21600", "86400"]; // The periods that HistoryChart.vue offers.
const cacheMs = intervalSeconds * 1000;
const cacheBytes = 32 << 20;
type Metrics = Record<string, number>;
type Entities = Map<string, Metrics>;
type Series = {key: string; label: string; unit: string; points: [number, number][]};
const metricInfo: Record<string, [string, string]> = {
  inboundOrders: ["Inbound orders", "orders"], outboundOrders: ["Outbound orders", "orders"],
  inboundAvailable: ["Available inbound cargo", "units"], outboundAvailable: ["Available outbound cargo", "units"],
  sites: ["Sites", "sites"], orders: ["Orders", "orders"],
  availableOrders: ["Orders with cargo available", "orders"],
  available: ["Available cargo", "units"], total: ["Contract quantity", "units"],
  base: ["Base payment", "cr"], companyAi: ["Player-company AI drivers", "drivers"], players: ["Players", "players"],
  speed: ["Speed", "km/h"], cargo: ["Cargo on board", "units"],
  dayProfit: ["Net earnings · current game day", "cr"], dayIncome: ["Income · current game day", "cr"],
  dayCost: ["Operating costs · current game day", "cr"], dayDelivered: ["Cargo delivered · current game day", "units"],
  dayPassengers: ["Passengers · current game day", "people"],
  liquid: ["Liquid on board", "volume"],
};
function describe(key: string): [string, string] {
  if (metricInfo[key]) return metricInfo[key];
  const [type, ...parts] = key.split("/");
  const name = parts.join("/");
  if (type === "progress") return [`Production · slot ${name}`, "%"];
  if (type === "fluid") return [`On board · ${name}`, "volume"];
  const prefix = type === "in" ? "Inbound stock" : type === "out" ? "Outbound stock" : "On board";
  return [`${prefix} · ${name}`, "units"];
}
function add(metrics: Metrics, key: string, value: number | undefined) {
  if (typeof value === "number" && Number.isFinite(value)) metrics[key] = Math.round(value * 100) / 100;
}

function sites(frame: Snapshot) {
  const inventory: Entities = new Map(), production: Entities = new Map(), counts: Entities = new Map();
  for (const [id, point] of Object.entries(frame.Points)) {
    const bins: Metrics = {}, slots: Metrics = {};
    for (const [sku, qty] of Object.entries(point.In ?? {})) add(bins, "in/" + sku, qty);
    for (const [sku, qty] of Object.entries(point.Out ?? {})) add(bins, "out/" + sku, qty);
    for (const slot of point.Entity?.statuses ?? []) {
      if (slot.progress >= 0 && slot.progress <= 1) add(slots, "progress/" + slot.slot, slot.progress * 100);
    }
    if (Object.keys(bins).length) inventory.set(id, bins);
    counts.set(id, {inboundOrders: 0, outboundOrders: 0, inboundAvailable: 0, outboundAvailable: 0});
    if (Object.keys(slots).length) production.set(id, slots);
  }
  return {inventory, production, counts};
}
function countAtSite(metrics: Metrics | undefined, direction: "inbound" | "outbound", qty: number) {
  if (!metrics) return;
  metrics[direction + "Orders"]++;
  const key = direction + "Available";
  if (!Number.isFinite(qty) || qty < 0) delete metrics[key];
  else if (Object.hasOwn(metrics, key)) metrics[key] += qty;
}
function contracts(frame: Snapshot, sites: Entities) {
  const orders: Entities = new Map();
  let availableOrders = 0;
  for (const o of frame.Orders) {
    if (orders.has(String(o.ID))) continue;
    countAtSite(sites.get(o.From), "outbound", o.Qty);
    countAtSite(sites.get(o.To), "inbound", o.Qty);
    const metrics: Metrics = {};
    if (o.Qty >= 0) add(metrics, "available", o.Qty);
    if (o.Qty > 0) availableOrders++;
    add(metrics, "total", o.Contract?.total);
    add(metrics, "base", o.Contract?.basePayment);
    orders.set(String(o.ID), metrics);
  }
  return {orders, availableOrders};
}

const schemaVersion = 1;

/** Rows are runs: the values of one entity from `start` to `until`, without a missed sample. The latest run is in entities, earlier ones are in samples. */
export class MarketHistory {
  private db: DatabaseSync;
  private find;
  private extend;
  private add;
  private change;
  private keep;
  private query;
  private purge;
  private forget;
  private newest: number | null;
  constructor(path: string) {
    if (path !== ":memory:") mkdirSync(dirname(path), {recursive: true, mode: 0o700});
    this.db = new DatabaseSync(path);
    this.db.exec(`PRAGMA journal_mode=WAL;
      PRAGMA synchronous=NORMAL;
      PRAGMA busy_timeout=3000;
      PRAGMA cache_size=-32768;
      PRAGMA journal_size_limit=16777216;`);
    this.batch(() => {
      this.db.exec("CREATE TABLE IF NOT EXISTS market_identity (id INTEGER PRIMARY KEY CHECK(id=1), server_key TEXT NOT NULL)");
      const identity = serverKey();
      this.db.prepare("INSERT OR IGNORE INTO market_identity VALUES (1, ?)").run(identity);
      if (this.db.prepare("SELECT server_key FROM market_identity WHERE id=1").get()?.server_key !== identity) {
        throw Error("History file belongs to another server");
      }
    });
    if (this.db.prepare("PRAGMA user_version").get()!.user_version !== schemaVersion) {
      this.batch(() => this.db.exec(`
        DROP TABLE IF EXISTS frames;
        DROP TABLE IF EXISTS samples;
        DROP TABLE IF EXISTS entities;
        CREATE TABLE entities (
          n INTEGER PRIMARY KEY, kind TEXT NOT NULL, id TEXT NOT NULL, source TEXT NOT NULL,
          start INTEGER NOT NULL, until INTEGER NOT NULL, data TEXT NOT NULL,
          UNIQUE(kind, id, source)
        );
        CREATE TABLE samples (
          entity INTEGER NOT NULL, until INTEGER NOT NULL, start INTEGER NOT NULL, data TEXT NOT NULL,
          PRIMARY KEY(entity, until)
        ) WITHOUT ROWID;
        PRAGMA user_version=${schemaVersion};`));
      this.db.exec("VACUUM");
    }
    this.find = this.db.prepare("SELECT n, start, until, data FROM entities WHERE kind=? AND id=? AND source=?");
    this.extend = this.db.prepare("UPDATE entities SET until=? WHERE n=?");
    this.add = this.db.prepare("INSERT INTO entities (kind, id, source, start, until, data) VALUES (?, ?, ?, ?, ?, ?)");
    this.change = this.db.prepare("UPDATE entities SET start=?, until=?, data=? WHERE n=?");
    this.keep = this.db.prepare("INSERT INTO samples (entity, start, until, data) VALUES (?, ?, ?, ?)");
    this.query = this.db.prepare(`SELECT n, start, until, data FROM (
        SELECT n, s.start, s.until, s.data FROM entities JOIN samples s ON s.entity=n WHERE kind=?1 AND id=?2 AND s.until>=?3
        UNION ALL SELECT n, start, until, data FROM entities WHERE kind=?1 AND id=?2 AND until>=?3
      ) WHERE start<=?4 ORDER BY n, until`);
    this.purge = this.db.prepare("DELETE FROM samples WHERE entity IN (SELECT n FROM entities) AND until < ?");
    this.forget = this.db.prepare("DELETE FROM entities WHERE until < ?");
    this.newest = this.db.prepare("SELECT MAX(until) AS at FROM entities").get()!.at as number | null;
  }
  private batch(write: () => void) {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      write();
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }
  private save(kind: Kind, source: string, observedAt: number, entities: Entities) {
    if (!Number.isFinite(observedAt)) return;
    const at = Math.floor(observedAt);
    for (const [id, metrics] of entities) {
      const data = JSON.stringify(metrics);
      const run = this.find.get(kind, id, source) as {n: number; start: number; until: number; data: string} | undefined;
      if (!run) this.add.run(kind, id, source, at, at, data);
      else if (at <= run.until) continue; // The exporter has nothing newer.
      else if (run.data === data && at - run.until < 2 * intervalSeconds) this.extend.run(at, run.n);
      else {
        this.keep.run(run.n, run.start, run.until, run.data);
        this.change.run(at, at, data, run.n);
      }
    }
    if (entities.size) this.newest = Math.max(this.newest ?? at, at);
  }
  recordMarket(frame: Snapshot) {
    if (frame.State !== "ok" || !Number.isFinite(frame.timestamp)) return;
    const at = Math.floor(frame.timestamp / 1000);
    const {inventory, production, counts} = sites(frame);
    const {orders, availableOrders} = contracts(frame, counts);
    this.batch(() => {
      this.save("overview", "market", at, new Map([["server", {
        sites: frame.PointCount, orders: frame.OrderCount, availableOrders,
      }]]));
      this.save("poi", "stock", at, inventory);
      this.save("poi", "orders", at, counts);
      if (frame.ProductionObservedAt !== undefined) this.save("poi", "production", frame.ProductionObservedAt, production);
      this.save("order", "market", at, orders);
    });
  }
  recordDrivers(frame: DriverFrame) {
    const drivers: Entities = new Map();
    const counts: Metrics = {players: frame.drivers.filter(d => d.kind === "player").length};
    if (frame.coverage === "all") counts.companyAi = frame.drivers.filter(d => d.kind === "ai").length;
    for (const driver of frame.drivers) {
      const metrics: Metrics = {};
      add(metrics, "speed", driver.speedKmh);
      const today = driver.days?.find(day => day.ago === 0);
      if (today) {
        add(metrics, "dayIncome", today.income);
        add(metrics, "dayCost", today.cost);
        add(metrics, "dayProfit", today.income - today.cost);
        add(metrics, "dayDelivered", today.delivered);
        add(metrics, "dayPassengers", today.passengers);
      }
      if (driver.cargo && driver.cargo.every(item => Number.isFinite(item.qty) && item.qty >= 0)) {
        metrics.cargo = 0;
        for (const item of driver.cargo) {
          const fluid = item.key.endsWith(" (volume)");
          const key = fluid ? "fluid/" + item.key.slice(0, -" (volume)".length) : "load/" + item.key;
          metrics[key] = (metrics[key] ?? 0) + item.qty;
          if (fluid) metrics.liquid = (metrics.liquid ?? 0) + item.qty;
          else metrics.cargo += item.qty;
        }
      }
      if (Object.keys(metrics).length) drivers.set(driver.id, metrics);
    }
    this.batch(() => {
      this.save("overview", "drivers", frame.observedAt, new Map([["server", counts]]));
      this.save("driver", "player-fleet", frame.observedAt, drivers);
    });
  }
  read(kind: Kind, id: string, seconds: number, to = Math.floor(Date.now()/1000)) {
    const from = to - seconds, step = Math.max(intervalSeconds, Math.round(seconds / 720)), series = new Map<string, Series>();
    const runs = this.query.all(kind, id, from, to) as {n: number; start: number; until: number; data: string}[];
    for (const [i, run] of runs.entries()) {
      // A day has more samples than its chart has pixels: of short runs, the last one in each step is enough.
      const next = runs[i + 1];
      if (step > intervalSeconds && next?.n === run.n && run.until - run.start < step &&
          Math.floor(next.until / step) === Math.floor(run.until / step)) continue;
      const start = Math.max(run.start, from), until = Math.min(run.until, to);
      for (const [key, value] of Object.entries(JSON.parse(run.data) as Metrics)) {
        let item = series.get(key);
        if (!item) {
          const [label, unit] = describe(key);
          series.set(key, item = {key, label, unit, points: []});
        }
        for (let at = start; at < until; at += step) item.points.push([at, value]);
        item.points.push([until, value]);
      }
    }
    const result = [...series.values()];
    // Dedicated POI metrics (stock and slots) take priority over generic order counts.
    if (kind === "poi") result.sort((a,b) => Number(!a.key.includes("/")) - Number(!b.key.includes("/")));
    return {kind, id, from, to, intervalSeconds: step, series: result};
  }
  latest() { return this.newest; }
  /** Frees pages for the next samples, so the file stops growing after a day. */
  prune(now = Math.floor(Date.now()/1000)) {
    this.batch(() => {
      this.purge.run(now - retentionSeconds);
      this.forget.run(now - retentionSeconds);
    });
  }
  close() { this.db.close(); }
}

/** Every visitor gets the same answer, so a chart is read once per sample. Reads are synchronous: parallel requests share the first. */
function cachedReads(store: MarketHistory) {
  const cache = new Map<string, {until: number; body: Buffer}>(); // Oldest first.
  let bytes = 0;
  return (p: URLSearchParams) => {
    const names = [...p.keys()];
    const kind = p.get("kind") as Kind, id = p.get("id"), seconds = p.get("seconds") ?? "3600";
    if (new Set(names).size !== names.length || names.some(name => !["kind", "id", "seconds"].includes(name)) ||
        !kinds.includes(kind) || !id || id.length > 512 || !windows.includes(seconds)) {
      return undefined;
    }
    const key = [kind, seconds, id].join("|");
    for (const [old, {until, body}] of cache) {
      if (until > Date.now() && bytes <= cacheBytes) break;
      bytes -= body.length;
      cache.delete(old);
    }
    const hit = cache.get(key);
    if (hit) return hit.body;
    const history = store.read(kind, id, Number(seconds));
    const body = Buffer.from(JSON.stringify(history));
    if (history.series.length) { // Invented ids must not push out the charts.
      cache.set(key, {until: Date.now() + cacheMs, body});
      bytes += body.length;
    }
    return body;
  };
}

function defaultPath() {
  return join(process.env.XDG_DATA_HOME || join(homedir(), ".local", "share"), "motortown-companion", "market-" + serverKey() + ".sqlite");
}
export function startHistory(market: () => Promise<Snapshot>, drivers: () => Promise<DriverFrame>) {
  const store = new MarketHistory(process.env.MOTORTOWN_HISTORY_DB || defaultPath());
  let stopped = false;
  function collect<T>(load: () => Promise<T>, save: (frame: T) => void) {
    let busy = false;
    return async () => {
      if (busy || stopped) return;
      busy = true;
      try {
        const frame = await load();
        if (!stopped) save(frame);
      } catch { console.warn("Market history sample skipped"); }
      finally { busy = false; }
    };
  }
  const sampleMarket = collect(market, frame => store.recordMarket(frame));
  const sampleDrivers = collect(drivers, frame => { if (frame) store.recordDrivers(frame); });
  function tick() {
    void sampleMarket();
    void sampleDrivers();
    try { store.prune(); }
    catch { console.warn("Market history retention failed"); }
  }
  tick();
  const timer = setInterval(tick, intervalSeconds * 1000);
  timer.unref();
  return {
    close() {
      stopped = true;
      clearInterval(timer);
      store.close();
    },
    latest: () => store.latest(),
    read: cachedReads(store),
  };
}
