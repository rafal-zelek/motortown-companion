import type { MarketStatus } from "./client.ts";
import type { Driver, DriverFrame, VehicleDay } from "./drivers.ts";
import { typeIds } from "./cargoChain.ts";
import { namedCargo, typedCargo, type EntityConfig, type Snapshot } from "./economy.ts";
import { companyRoadAccess } from "./companyRoads.ts";
import catalog from "./catalog.json" with { type: "json" };
import graph from "./cargoChain.json" with { type: "json" };

/*
 * A made-up server on the real Jeju map: real sites, recipes and roads; invented stock, orders,
 * prices and trucks. Everything is a function of the time, so the history charts and the live
 * values agree and every device sees the same world. It answers the same requests as Market API.
 */
type Bin = Record<string, number>;
type Xy = { x: number; y: number };
interface RefSite extends Xy {
  name: string;
  inputs: Bin;
  outputs: Bin;
  recipes: { a: Bin; b: Bin; sec: number }[];
}
interface Site extends RefSite {
  id: string;
  type: string;
  configs: EntityConfig[];
}
interface DemoOrder {
  id: number;
  from: Site;
  to: Site;
  key: string;
  total: number;
  km: number;
  base: number;
  climb: number;
  phase: number;
}
export interface RoadPoint {
  xyz: number[];
  edges: number[][];
}

const typeNames: Record<string, string> = { CourierPackage: "Courier Package", SmallPackage: "Box", LargePackage: "Pallet", FinalProduct: "Final Product", MilitarySupply: "Military Supply" };
const cargoType = graph.cargo as Record<string, string>;
const tariffs: Record<string, number> = { SmallPackage: 32, LargePackage: 150, FinalProduct: 130, Container: 720, Log: 380, Wood: 260, Furniture: 85, Food: 30, None: 95 };

function rand(seed: string) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const wave = (seed: string, at: number, minutes: number) =>
  0.5 + 0.5 * Math.sin(2 * Math.PI * (at / (minutes * 60) + rand(seed)));

// Stock is always named cargo, also where the catalogue says "any pallet".
function concrete(bin: Bin, archetype: string, out: boolean) {
  const result = namedCargo(bin);
  for (const [from, to, key] of graph.edges)
    if ((out ? from : to) === archetype && !(key in result) && bin["_T" + cargoType[key]] > 0) result[key] = bin["_T" + cargoType[key]];
  return result;
}

function buildSites() {
  const exact = new Map<string, { x: number; y: number; type: string }>();
  for (const [type, places] of Object.entries(graph.locations))
    for (const [x, y] of places) exact.set(Math.round(x) + "/" + Math.round(y), { x, y, type });
  const sites: Site[] = [];
  for (const [id, ref] of Object.entries(catalog.sites as unknown as Record<string, RefSite>)) {
    const at = [0, 1, -1]
      .flatMap((dx) => [0, 1, -1].map((dy) => exact.get(ref.x + dx + "/" + (ref.y + dy))))
      .find(Boolean);
    if (!at) continue;
    sites.push({
      ...at,
      id,
      name: ref.name,
      recipes: ref.recipes,
      inputs: concrete(ref.inputs, at.type, false),
      outputs: concrete(ref.outputs, at.type, true),
      configs: ref.recipes.map((r, i) => ({ slot: i + 1, seconds: Math.max(20, r.sec), speedMultiplier: 1, inputs: namedCargo(r.a), inputTypes: typedCargo(r.a), outputs: namedCargo(r.b), outputTypes: typedCargo(r.b) })),
    });
  }
  return sites;
}

const sites = buildSites();
const metres = (a: Xy, b: Xy) => Math.hypot(a.x - b.x, a.y - b.y) / 100;

function buildOrders() {
  const byType = new Map<string, Site[]>();
  for (const s of sites) byType.set(s.type, [...(byType.get(s.type) ?? []), s]);
  const orders: DemoOrder[] = [];
  for (const [fromType, toType, key] of graph.edges)
    for (const to of byType.get(toType) ?? []) {
      if (!(to.inputs[key] > 0)) continue;
      const home = toType === "Resident";
      if (home && rand(to.id + key) > 0.25) continue;
      const sources = (byType.get(fromType) ?? [])
        .filter((s) => s !== to && s.outputs[key] > 0)
        .sort((a, b) => metres(a, to) - metres(b, to))
        .slice(0, 3);
      for (const from of sources) {
        const seed = from.id + to.id + key;
        if (rand(seed) > (home ? 0.3 : 0.5)) continue;
        const type = cargoType[key] ?? "None";
        const km = (metres(from, to) / 1000) * (1.2 + 0.25 * rand(seed + "road")) + 0.3;
        const total = type === "Container" ? 1 + Math.floor(rand(seed + "n") * 3) : home ? 1 + Math.floor(rand(seed + "n") * 3) : 4 + Math.floor(rand(seed + "n") * 20);
        const tariff = (tariffs[type] ?? 60) * (0.75 + 0.5 * rand(key));
        orders.push({ id: 210000 + orders.length * 7, from, to, key, total, km, climb: Math.round(km * 9 * rand(seed + "climb")), phase: rand(seed + "phase"), base: Math.round(tariff * km * total + 40 * total) });
      }
    }
  return orders;
}
const orders = buildOrders();

const capOf = (s: Site, out: boolean, key: string) => (out ? s.outputs : s.inputs)[key];
function stock(s: Site, out: boolean, key: string, at: number) {
  const cap = capOf(s, out, key), seed = s.id + out + key, r = rand(seed);
  if (!out) {
    const need = Math.max(0, ...s.configs.map((c) => c.inputs[key] ?? 0));
    if (need > 0 && r < 0.2) return Math.floor(need * r * 4);
    return Math.max(need, Math.round(cap * (0.12 + 0.75 * wave(seed, at, 50 + r * 90))));
  }
  if (r < 0.1) return 0;
  if (r > 0.88) return cap;
  return Math.round(cap * (0.08 + 0.8 * wave(seed, at, 35 + r * 80)));
}
function canRun(s: Site, c: EntityConfig, at: number) {
  return Object.entries(c.inputs).every(([k, n]) => stock(s, false, k, at) >= n) &&
    Object.entries(c.inputTypes).every(([t, n]) => Object.keys(s.inputs).some((k) => cargoType[k] === typeIds[Number(t)] && stock(s, false, k, at) >= n)) &&
    Object.entries(c.outputs).every(([k, n]) => !(capOf(s, true, k) > 0) || capOf(s, true, k) - stock(s, true, k, at) >= n);
}
function progress(s: Site, c: EntityConfig, at: number) {
  return canRun(s, c, at) ? (at / c.seconds + rand(s.id + c.slot)) % 1 : 0;
}
const available = (o: DemoOrder, at: number) =>
  Math.min(o.total, Math.floor((o.total + 1) * Math.min(1, 1.25 * (0.5 + 0.5 * Math.sin(2 * Math.PI * (at / 5400 + o.phase))))));

function snapshot(at: number): Snapshot {
  const Points: Snapshot["Points"] = {};
  for (const s of sites) {
    const bin = (out: boolean) => Object.fromEntries(Object.keys(out ? s.outputs : s.inputs).map((k) => [k, stock(s, out, k, at)]));
    Points[s.id] = {
      X: s.x, Y: s.y, Class: "", Name: s.name, Share: null, In: bin(false), Out: bin(true), InputCap: s.inputs, OutputCap: s.outputs, Production: null,
      Entity: {
        tightSpace: rand(s.id + "tight") < 0.15,
        configs: s.configs,
        statuses: s.configs.map((c) => ({ slot: c.slot, progress: progress(s, c, at), speed: 1 + 0.2 * rand(s.id), flags: 3 })),
      },
    };
  }
  const company = "Hallasan Freight";
  return {
    timestamp: Math.round(at * 1000), State: "ok", PointCount: sites.length, OrderCount: orders.length, ProductionObservedAt: Math.floor(at), Points,
    Orders: orders.map((o) => ({
      ID: o.id, From: o.from.id, To: o.to.id, CargoKey: o.key, Qty: available(o, at), Distance: o.km * 100000, ClimbCm: o.climb * 100, Flags: 0,
      Key: "Cargo type · " + (typeNames[cargoType[o.key]] ?? cargoType[o.key] ?? "None"),
      Contract: { available: available(o, at), total: o.total, basePayment: o.base },
      companyAiLoaded: rand(o.id + "ai") < 0.08 ? true as const : undefined,
    })),
    Ledger: {
      observedAt: Math.floor(at), companyCount: 1, companies: { demo: company },
      receipts: Array.from({ length: 12 }, (_, i) => {
        const n = Math.floor(at / 420) - i;
        return { company: "demo", sequence: String(n % 100000), paid: Math.round(900 + 11000 * rand("receipt" + n)) };
      }),
      playerRewards: Array.from({ length: 6 }, (_, i) => {
        const n = Math.floor(at / 780) - i;
        return { at: n * 780, amounts: [Math.round(700 + 9000 * rand("reward" + n))] };
      }),
    },
  };
}

interface Truck {
  id: string;
  kind: Driver["kind"];
  name: string;
  vehicle: string;
  order: DemoOrder;
  mode: "work" | "stuck" | "idle";
  path?: { x: number; y: number; at: number }[];
}
const trips = orders
  .filter((o) => o.km > 9 && o.km < 45 && companyRoadAccess(o.from.id, o.to.id) === "connected")
  .sort((a, b) => rand(a.id + "trip") - rand(b.id + "trip"));
const fleet = ["Fortem", "Fortem", "Atlas 8x4", "Jemusi", "Titan", "Bongo", "Atlas 6x4", "Longhorn", "Titan", "Jemusi"];
const trucks: Truck[] = fleet.map((vehicle, i): Truck => ({
  id: "ai:DEMO:" + (i + 11), kind: "ai", name: "Hallasan Freight", vehicle: vehicle + " #" + (i + 11), order: trips[i],
  mode: i === 3 ? "stuck" : i === 6 || i === 8 ? "idle" : "work",
}));
trucks.push(
  { id: "player:DEMO1", kind: "player", name: "Mina", vehicle: "Fortem", order: trips[11], mode: "work" },
  { id: "player:DEMO2", kind: "player", name: "Joon", vehicle: "", order: trips[12], mode: "idle" },
);

/** Shortest way along the road graph, so that demo trucks stay on the roads. */
function roadPath(nodes: RoadPoint[], from: Xy, to: Xy) {
  const nearest = (p: Xy) => nodes.reduce((best, n, i) => {
    const d = Math.hypot(n.xyz[0] - p.x, n.xyz[1] - p.y);
    return n.edges.length && d < best.d ? { i, d } : best;
  }, { i: 0, d: Infinity }).i;
  const start = nearest(from), goal = nearest(to);
  const cost = new Map([[start, 0]]), previous = new Map<number, number>();
  const heap: [number, number][] = [[0, start]];
  const push = (item: [number, number]) => {
    let i = heap.push(item) - 1;
    for (let up = (i - 1) >> 1; i > 0 && heap[up][0] > heap[i][0]; i = up, up = (i - 1) >> 1) [heap[up], heap[i]] = [heap[i], heap[up]];
  };
  const pop = () => {
    const top = heap[0], last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      for (let i = 0; ;) {
        let child = 2 * i + 1;
        if (child >= heap.length) break;
        if (child + 1 < heap.length && heap[child + 1][0] < heap[child][0]) child++;
        if (heap[child][0] >= heap[i][0]) break;
        [heap[child], heap[i]] = [heap[i], heap[child]];
        i = child;
      }
    }
    return top;
  };
  while (heap.length) {
    const [d, i] = pop();
    if (i === goal) break;
    if (d > cost.get(i)!) continue;
    for (const [j] of nodes[i].edges) {
      const next = d + Math.hypot(nodes[i].xyz[0] - nodes[j].xyz[0], nodes[i].xyz[1] - nodes[j].xyz[1]);
      if (next < (cost.get(j) ?? Infinity)) {
        cost.set(j, next);
        previous.set(j, i);
        push([next, j]);
      }
    }
  }
  if (!previous.has(goal)) return;
  const line: { x: number; y: number }[] = [];
  for (let i: number | undefined = goal; i !== undefined; i = previous.get(i)) line.push({ x: nodes[i].xyz[0], y: nodes[i].xyz[1] });
  return measure(line.reverse());
}
function measure(line: Xy[]) {
  let at = 0;
  return line.map((p, i) => ({ ...p, at: (at += i ? metres(p, line[i - 1]) : 0) }));
}

let roads: Promise<unknown> | undefined;
function prepareTrucks(load: () => Promise<RoadPoint[]>) {
  return (roads ??= load().then((nodes) => {
    for (const t of trucks) t.path = roadPath(nodes, t.order.from, t.order.to);
  }).catch(() => undefined));
}
function drive(t: Truck, at: number) {
  const path = t.path ?? measure([t.order.from, t.order.to]);
  const length = path.at(-1)!.at, pace = 13 + 5 * rand(t.id);
  const pause = 90, leg = length / pace + pause;
  const clock = (at + rand(t.id + "start") * 2 * leg) % (2 * leg);
  const back = clock >= leg;
  const run = Math.min(1, (clock % leg) / (leg - pause));
  const moving = t.mode === "work" && run < 1;
  const share = t.mode === "idle" ? 0 : t.mode === "stuck" ? 0.42 : back ? 1 - run : run;
  const target = share * length;
  const i = Math.max(1, path.findIndex((p) => p.at >= target));
  const a = path[i - 1], b = path[i] ?? a, part = b.at > a.at ? (target - a.at) / (b.at - a.at) : 0;
  const turn = Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI + (back ? 180 : 0);
  return {
    x: a.x + (b.x - a.x) * part, y: a.y + (b.y - a.y) * part, heading: turn,
    speedKmh: moving ? pace * 3.6 * (0.8 + 0.3 * wave(t.id + "speed", at, 1.3)) : 0,
    loaded: t.mode === "stuck" || (t.mode === "work" && !back),
  };
}
function days(t: Truck, at: number): VehicleDay[] {
  const today = Math.floor(at / 4320);
  return [6, 5, 4, 3, 2, 1, 0].map((ago) => {
    const r = rand(t.id + (today - ago)), share = ago ? 1 : (at % 4320) / 4320;
    const lazy = t.mode === "work" ? 1 : ago > 1 ? 0.7 : 0;
    return { ago, income: Math.round((4000 + 15000 * r) * lazy * share), cost: Math.round((900 + 2400 * r) * share), delivered: Math.round((4 + 24 * r) * lazy * share), passengers: 0 };
  });
}
function driverFrame(at: number): DriverFrame {
  return {
    observedAt: Math.floor(at), coverage: "all",
    drivers: trucks.map((t) => {
      const { loaded, ...position } = drive(t, at);
      if (!t.vehicle) return { id: t.id, kind: t.kind, name: t.name, x: position.x, y: position.y };
      return { id: t.id, kind: t.kind, name: t.name, vehicle: t.vehicle, ...position, cargo: loaded ? [{ key: t.order.key, qty: Math.min(12, t.order.total) }] : [], days: t.kind === "ai" ? days(t, at) : undefined };
    }),
  };
}

function metrics(kind: string, id: string, at: number): Record<string, [string, string, number]> {
  if (kind === "overview") return {
    availableOrders: ["Orders with cargo available", "orders", orders.filter((o) => available(o, at) > 0).length],
    companyAi: ["Player-company AI drivers", "drivers", fleet.length],
    players: ["Players", "players", 2],
  };
  if (kind === "poi") {
    const s = sites.find((p) => p.id === id);
    if (!s) return {};
    return Object.fromEntries([
      ...[false, true].flatMap((out) => Object.keys(out ? s.outputs : s.inputs).map((k) => [(out ? "out/" : "in/") + k, [(out ? "Outbound" : "Inbound") + " stock · " + k, "units", stock(s, out, k, at)]])),
      ...s.configs.map((c) => ["progress/" + c.slot, ["Production · slot " + c.slot, "%", progress(s, c, at) * 100]]),
    ]);
  }
  if (kind === "order" || kind === "route") {
    const o = orders.find((p) => (kind === "order" ? String(p.id) : [p.from.id, p.to.id, p.key].join("/")) === id);
    return o ? { available: ["Available cargo", "units", available(o, at)] } : {};
  }
  const t = trucks.find((p) => p.id === id);
  if (!t?.vehicle) return {};
  const today = days(t, at).at(-1)!;
  return {
    ...(t.kind === "ai" ? { dayProfit: ["Net earnings · current game day", "cr", today.income - today.cost] } : {}),
    speed: ["Speed", "km/h", Math.round(drive(t, at).speedKmh)],
  } as Record<string, [string, string, number]>;
}
function history(params: URLSearchParams, now: number) {
  const kind = params.get("kind") ?? "", id = params.get("id") ?? "", seconds = Number(params.get("seconds") ?? 3600);
  const to = Math.floor(now), from = to - seconds, intervalSeconds = 30;
  const series = new Map<string, { key: string; label: string; unit: string; points: [number, number][] }>();
  const step = Math.max(intervalSeconds, Math.round(seconds / 720));
  for (let at = from - (from % step) + step; at <= to; at += step)
    for (const [key, [label, unit, value]] of Object.entries(metrics(kind, id, at))) {
      if (!series.has(key)) series.set(key, { key, label, unit, points: [] });
      series.get(key)!.points.push([at, value]);
    }
  return { kind, id, from, to, intervalSeconds: step, series: [...series.values()] };
}

const towns = [["Ara", 2.4, 4, 6], ["Gwangjin", 1.1, 0, 0], ["Gangjung", 3, 2.5, 4.5], ["Jeju", 5.2, 6, 9], ["Hallim", 0.4, 0, 0], ["Seongsan", 1.8, 1, 2.5], ["Gapa", 0, 0, 0]] as const;

export function demoStatus(now = Date.now() / 1000): MarketStatus {
  const reading = { available: true, observedAt: Math.floor(now) };
  return { protocolVersion: 1, serverId: "demo-jeju", observedAt: Math.floor(now), capabilities: { official: reading, production: reading, shipping: reading, players: reading, companyFleet: reading, history: reading } };
}

/** Answers a Market API path such as `dedicated` or `history?kind=…`. */
export async function demoReply(path: string, loadRoads: () => Promise<RoadPoint[]>, now = Date.now() / 1000): Promise<unknown> {
  const url = new URL(path, "http://demo/");
  switch (url.pathname) {
    case "/status": return demoStatus(now);
    case "/dedicated": return snapshot(now);
    case "/regions": return towns.map(([name, population, production, pay]) => ({ name, population_bonus: population + "%", production_bonus: production + "%", payment_bonus: pay + "%" }));
    case "/history": return history(url.searchParams, now);
    case "/drivers":
      await prepareTrucks(loadRoads);
      return driverFrame(now);
  }
}
