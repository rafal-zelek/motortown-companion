import { cargoTypeOf, typeIds } from "./cargoChain.ts";
import { companyRoadAccess } from "./companyRoads.ts";
import { label, trailersFor, type Order, type Snapshot } from "./economy.ts";
import type { SiteHealth } from "./opportunities.ts";
import type { XY } from "./places.ts";

export interface Job {
  id: number;
  order: Order;
  from: string;
  to: string;
  fromName: string;
  toName: string;
  cargo: string;
  /** Units the job still offers. */
  offered: number;
  /** Units of this cargo at the pickup. Undefined when the server does not say. */
  stock?: number;
  /** Units one trip can take now. */
  load: number;
  /** Quoted base pay for the whole job, and the part of it that this load earns. */
  fullPay?: number;
  pay?: number;
  km: number;
  /** False when the distance is a straight line, because the server gives no route. */
  routed: boolean;
  /** Straight line from the chosen start to the pickup. */
  approachKm?: number;
  minutes: number;
  perHour?: number;
  climb?: number;
  trailers: string[];
  aiRoad: ReturnType<typeof companyRoadAccess>;
  tightStops: ("pickup" | "drop-off")[];
  tightUnknown: boolean;
  /** 3 restarts a stopped site, 2 helps a slowed one, 1 makes room at a full pickup. */
  need: 0 | 1 | 2 | 3;
}

/** A rough trip: 5 minutes to load and unload, then 40 km/h. */
export const tripMinutes = (km: number) => 5 + km * 1.5;
const straightKm = (a: XY, b: XY) => Math.hypot(a.x - b.x, a.y - b.y) / 100000;

function helps(job: { key?: string; type: string }, health: SiteHealth | undefined): 0 | 2 | 3 {
  if (!health || (health.state !== "stopped" && health.state !== "slowed")) return 0;
  const wanted = health.recipes.some((r) => r.missing.some((m) =>
    job.key ? m.key === job.key || (m.type !== undefined && typeIds[Number(m.type)] === cargoTypeOf(job.key)) : m.key === job.type));
  return !wanted ? 0 : health.state === "stopped" ? 3 : 2;
}

export interface JobOptions {
  name: (id: string) => string;
  health: Map<string, SiteHealth>;
  /** Units the player's truck holds. */
  capacity?: number;
  start?: XY;
}
export function listJobs(frame: Snapshot, { name, health, capacity, start }: JobOptions): Job[] {
  return frame.Orders.flatMap((order): Job[] => {
    const a = frame.Points[order.From], b = frame.Points[order.To];
    if (!a || !b || !(order.Qty > 0)) return [];
    const stock = order.CargoKey ? a.Out?.[order.CargoKey] : undefined;
    const ready = stock === undefined ? order.Qty : Math.min(order.Qty, stock);
    const load = capacity ? Math.min(ready, capacity) : ready;
    const fullPay = order.Contract?.basePayment, total = order.Contract?.total || order.Qty;
    const pay = fullPay === undefined ? undefined : (fullPay * Math.min(load, total)) / total;
    const routed = order.Distance > 0;
    const km = routed ? order.Distance / 100000 : straightKm({ x: a.X, y: a.Y }, { x: b.X, y: b.Y });
    const approachKm = start && straightKm(start, { x: a.X, y: a.Y });
    const minutes = tripMinutes(km + (approachKm ?? 0));
    const tight = [a.Entity?.tightSpace, b.Entity?.tightSpace];
    const helped = helps({ key: order.CargoKey, type: order.Key }, health.get(order.To));
    const crowded = health.get(order.From)?.recipes.some((r) => r.full.some((f) => f.key === order.CargoKey));
    return [{
      id: order.ID, order, from: order.From, to: order.To, fromName: name(order.From), toName: name(order.To),
      cargo: label(order.CargoKey || order.Key), offered: order.Qty, stock, load, fullPay, pay, km, routed, approachKm, minutes,
      perHour: pay === undefined || !load ? undefined : (pay * 60) / minutes,
      climb: order.ClimbCm === undefined ? undefined : order.ClimbCm / 100,
      trailers: trailersFor(order.CargoKey), aiRoad: companyRoadAccess(order.From, order.To),
      tightStops: (["pickup", "drop-off"] as const).filter((_, i) => tight[i]), tightUnknown: tight.includes(undefined),
      need: helped || (crowded ? 1 : 0),
    }];
  });
}

export const jobSorts = {
  hour: "Best pay per hour",
  pay: "Highest pay",
  near: "Closest pickup",
  short: "Shortest trip",
  need: "Most needed",
} as const;
export type JobSort = keyof typeof jobSorts;
export function sortJobs(jobs: Job[], by: JobSort) {
  const hour = (j: Job) => j.perHour ?? -1;
  const score: Record<JobSort, (a: Job, b: Job) => number> = {
    hour: (a, b) => hour(b) - hour(a),
    pay: (a, b) => (b.pay ?? -1) - (a.pay ?? -1),
    near: (a, b) => (a.approachKm ?? Infinity) - (b.approachKm ?? Infinity) || hour(b) - hour(a),
    short: (a, b) => a.km - b.km,
    need: (a, b) => b.need - a.need || hour(b) - hour(a),
  };
  return [...jobs].sort((a, b) => score[by](a, b) || a.id - b.id);
}

export interface JobFilter {
  search: string;
  cargo: string;
  trailer: string;
  maxKm: number;
  readyOnly: boolean;
  aiOnly: boolean;
  easyOnly: boolean;
}
export const cargoKeyOf = (job: Job) => job.order.CargoKey || job.order.Key;
export function filterJobs(jobs: Job[], f: JobFilter) {
  const words = f.search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return jobs.filter((j) => {
    const text = [j.cargo, j.fromName, j.toName, "#" + j.id].join(" ").toLowerCase();
    return words.every((w) => text.includes(w)) &&
      (!f.cargo || cargoKeyOf(j) === f.cargo) &&
      // Without the exact cargo the trailer is unknown; do not hide such jobs.
      (!f.trailer || !j.trailers.length || j.trailers.includes(f.trailer)) &&
      (!f.maxKm || j.km <= f.maxKm) &&
      (!f.readyOnly || j.load > 0) &&
      (!f.aiOnly || j.aiRoad === "connected") &&
      (!f.easyOnly || !j.tightStops.length);
  });
}
