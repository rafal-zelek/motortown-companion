import { serverKey } from "./status.ts";
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { deflateRawSync, inflateRawSync } from "node:zlib";
import type { DriverFrame } from "./types.ts";
import type { Snapshot } from "./types.ts";

const intervalSeconds = 30;
const retentionSeconds = 86400;
const kinds = ["overview", "poi", "route", "order", "driver"] as const;
type Kind = typeof kinds[number];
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
  speed: ["Speed", "km/h"], heading: ["Heading", "°"], cargo: ["Cargo on board", "units"],
  dayProfit: ["Net earnings · current game day", "cr"], dayIncome: ["Income · current game day", "cr"],
  dayCost: ["Operating costs · current game day", "cr"], dayDelivered: ["Cargo delivered · current game day", "units"],
  dayPassengers: ["Passengers · current game day", "people"],
  liquid: ["Liquid on board", "volume"], x: ["Position X", "cm"], y: ["Position Y", "cm"],
};
function describe(key: string): [string, string] {
  if (metricInfo[key]) return metricInfo[key];
  const [type, ...parts] = key.split("/");
  const name = parts.join("/");
  if (type === "progress") return [`Production · slot ${name}`, "%"];
  if (type === "rate") return [`Production speed · slot ${name}`, "×"];
  if (type === "fluid") return [`On board · ${name}`, "volume"];
  const prefix = type === "in" ? "Inbound stock" : type === "out" ? "Outbound stock" : "On board";
  return [`${prefix} · ${name}`, "units"];
}
function add(metrics: Metrics, key: string, value: number | undefined) {
  if (typeof value === "number" && Number.isFinite(value)) metrics[key] = value;
}

// Group nearby-in-time observations into compressed rows. An entity query
// decompresses only its shard; no separate DB write for each unchanged SKU.
function shard(id: string) {
  let hash = 0;
  for (let i=0; i<id.length; i++) hash = (Math.imul(hash, 31) + id.charCodeAt(i)) | 0;
  return hash & 31;
}
function sites(frame: Snapshot) {
  const inventory: Entities = new Map(), production: Entities = new Map();
  for (const [id, point] of Object.entries(frame.Points)) {
    const bins: Metrics = {}, slots: Metrics = {};
    for (const [sku, qty] of Object.entries(point.In ?? {})) add(bins, "in/" + sku, qty);
    for (const [sku, qty] of Object.entries(point.Out ?? {})) add(bins, "out/" + sku, qty);
    for (const slot of point.Entity?.statuses ?? []) {
      if (slot.progress >= 0 && slot.progress <= 1) add(slots, "progress/" + slot.slot, slot.progress * 100);
      add(slots, "rate/" + slot.slot, slot.speed);
    }
    inventory.set(id, {...bins, inboundOrders: 0, outboundOrders: 0, inboundAvailable: 0, outboundAvailable: 0});
    if (Object.keys(slots).length) production.set(id, slots);
  }
  return {inventory, production};
}
function countAtSite(metrics: Metrics | undefined, direction: "inbound" | "outbound", qty: number) {
  if (!metrics) return;
  metrics[direction + "Orders"]++;
  const key = direction + "Available";
  if (!Number.isFinite(qty) || qty < 0) delete metrics[key];
  else if (Object.hasOwn(metrics, key)) metrics[key] += qty;
}
function contracts(frame: Snapshot, inventory: Entities) {
  const orders: Entities = new Map(), routes: Entities = new Map();
  const unknownAvailability = new Set<string>();
  let availableOrders = 0;
  for (const o of frame.Orders) {
    if (orders.has(String(o.ID))) continue;
    countAtSite(inventory.get(o.From), "outbound", o.Qty);
    countAtSite(inventory.get(o.To), "inbound", o.Qty);
    const metrics: Metrics = {};
    if (o.Qty >= 0) add(metrics, "available", o.Qty);
    if (o.Qty > 0) availableOrders++;
    add(metrics, "total", o.Contract?.total);
    add(metrics, "base", o.Contract?.basePayment);
    orders.set(String(o.ID), metrics);
    const id = [o.From, o.To, o.CargoKey || o.Key].join("/");
    const route = routes.get(id) ?? {available: 0, orders: 0};
    route.orders++;
    if (Number.isFinite(o.Qty) && o.Qty >= 0) route.available += o.Qty;
    else unknownAvailability.add(id);
    routes.set(id, route);
  }
  for (const id of unknownAvailability) delete routes.get(id)!.available;
  return {orders, routes, availableOrders};
}

export class MarketHistory {
  private db: DatabaseSync;
  private insert;
  private query;
  private purge;
  constructor(path: string) {
    if (path !== ":memory:") mkdirSync(dirname(path), {recursive: true, mode: 0o700});
    this.db = new DatabaseSync(path);
    this.db.exec(`PRAGMA journal_mode=WAL;
      PRAGMA synchronous=NORMAL;
      PRAGMA busy_timeout=3000;
      CREATE TABLE IF NOT EXISTS frames (
        kind TEXT NOT NULL, shard INTEGER NOT NULL, at INTEGER NOT NULL,
        source TEXT NOT NULL, payload BLOB NOT NULL,
        PRIMARY KEY(kind, shard, at, source)
      ) WITHOUT ROWID;
      CREATE INDEX IF NOT EXISTS frames_time ON frames(at);`);
    // Existing Vite databases acquire their identity on the first standalone start.
    this.batch(() => {
      this.db.exec("CREATE TABLE IF NOT EXISTS market_identity (id INTEGER PRIMARY KEY CHECK(id=1), server_key TEXT NOT NULL)");
      const identity = serverKey();
      this.db.prepare("INSERT OR IGNORE INTO market_identity VALUES (1, ?)").run(identity);
      if (this.db.prepare("SELECT server_key FROM market_identity WHERE id=1").get()?.server_key !== identity) {
        throw Error("History file belongs to another server");
      }
    });
    this.insert = this.db.prepare("INSERT OR REPLACE INTO frames VALUES (?, ?, ?, ?, ?)");
    this.query = this.db.prepare("SELECT at,source,payload FROM frames WHERE kind=? AND shard=? AND at BETWEEN ? AND ? ORDER BY at");
    this.purge = this.db.prepare("DELETE FROM frames WHERE at < ?");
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
  private save(kind: Kind, source: string, at: number, entities: Entities) {
    if (!Number.isFinite(at)) return;
    const groups = new Map<number, [string, Metrics][]>();
    for (const [id, metrics] of entities) {
      const bucket = shard(id);
      const group = groups.get(bucket) ?? [];
      group.push([id, metrics]);
      groups.set(bucket, group);
    }
    for (const [bucket, group] of groups) {
      const bytes = deflateRawSync(JSON.stringify(Object.fromEntries(group)), {level: 1});
      this.insert.run(kind, bucket, Math.floor(at), source, bytes);
    }
  }
  recordMarket(frame: Snapshot) {
    if (frame.State !== "ok" || !Number.isFinite(frame.timestamp)) return;
    const at = Math.floor(frame.timestamp / 1000);
    const {inventory, production} = sites(frame);
    const {orders, routes, availableOrders} = contracts(frame, inventory);
    this.batch(() => {
      this.save("overview", "market", at, new Map([["server", {
        sites: frame.PointCount, orders: frame.OrderCount, availableOrders,
      }]]));
      this.save("poi", "stock", at, inventory);
      if (frame.ProductionObservedAt !== undefined) this.save("poi", "production", frame.ProductionObservedAt, production);
      this.save("route", "market", at, routes);
      this.save("order", "market", at, orders);
    });
  }
  recordDrivers(frame: DriverFrame) {
    const drivers: Entities = new Map();
    const counts: Metrics = {players: frame.drivers.filter(d => d.kind === "player").length};
    if (frame.coverage === "all") counts.companyAi = frame.drivers.filter(d => d.kind === "ai").length;
    for (const driver of frame.drivers) {
      const metrics: Metrics = {};
      add(metrics, "x", driver.x);
      add(metrics, "y", driver.y);
      add(metrics, "speed", driver.speedKmh);
      add(metrics, "heading", driver.heading);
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
    const from = to - seconds, series = new Map<string, Series>();
    for (const row of this.query.iterate(kind, shard(id), from, to)) {
      if (kind === "driver" && id.startsWith("ai:") && row.source !== "player-fleet") continue;
      const entities = JSON.parse(inflateRawSync(row.payload as Uint8Array).toString()) as Record<string, Metrics>;
      if (!Object.hasOwn(entities, id)) continue;
      for (const [key, value] of Object.entries(entities[id])) {
        if (kind === "overview" && key === "ai") continue; // Earlier samples counted street traffic.
        const [label, unit] = describe(key);
        const item = series.get(key) ?? {key, label, unit, points: []};
        item.points.push([row.at as number, value]);
        series.set(key, item);
      }
    }
    const result = [...series.values()];
    // Dedicated POI metrics (stock and slots) take priority over generic order counts.
    if (kind === "poi") result.sort((a,b) => Number(!a.key.includes("/")) - Number(!b.key.includes("/")));
    return {kind, id, from, to, intervalSeconds, series: result};
  }
  latest() {
    return this.db.prepare("SELECT MAX(at) AS at FROM frames").get()!.at as number | null;
  }
  prune(now = Math.floor(Date.now()/1000)) { this.purge.run(now - retentionSeconds); }
  close() { this.db.close(); }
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
    read(p: URLSearchParams) {
      const kind = p.get("kind") as Kind, id = p.get("id"), seconds = Number(p.get("seconds") ?? 3600);
      if (!kinds.includes(kind) || !id || id.length > 512 || !Number.isInteger(seconds) || seconds < 60 || seconds > retentionSeconds) {
        return undefined;
      }
      return store.read(kind, id, seconds);
    }
  };
}
