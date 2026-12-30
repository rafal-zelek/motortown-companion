import siteAccess from "./siteAccess.json" with { type: "json" };
import type { Driver } from "./drivers.ts";
import type { Snapshot } from "./economy.ts";

export interface XY {
  x: number;
  y: number;
}
export const isHome = (name: string) => /^Resident\b/.test(name);

/** Readable, unique site names. The game reuses a few names; those get a number. */
export function siteNames(points: Snapshot["Points"]) {
  const groups = new Map<string, string[]>();
  for (const id of Object.keys(points).sort()) {
    const p = points[id];
    const name = p.Name?.trim() || p.Class.replace(/_C$/, "").replace(/_/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").trim() || "Unnamed site";
    groups.set(name, [...(groups.get(name) ?? []), id]);
  }
  return new Map([...groups].flatMap(([name, ids]) => ids.map((id, i): [string, string] => [id, ids.length > 1 ? `${name} (${i + 1})` : name])));
}

const surfaces: Record<string, string> = { paved: "Paved road", dirt: "Dirt road", gravel: "Gravel road", offroad: "Off-road track" };
export function roadAt(id: string) {
  const access = (siteAccess as unknown as Record<string, [string, number, number] | undefined>)[id];
  return access && typeof access[0] === "string" ? surfaces[access[0]] ?? access[0] : undefined;
}

export type DriverState = "stuck" | "waiting" | "driving" | "foot" | "parked";
/** AI trucks that stand still on the road need attention first; players are only shown. */
export function driverState(d: Driver, nearestKm: number): DriverState {
  if (!d.vehicle) return "foot";
  if (d.speedKmh === undefined || d.speedKmh >= 3) return "driving";
  if (d.kind === "player") return "parked";
  return nearestKm > 0.3 && d.cargo?.length ? "stuck" : "waiting";
}
export const driverOrder: DriverState[] = ["stuck", "waiting", "driving", "parked", "foot"];

export function nearestSite(at: XY, sites: { id: string; name: string; x: number; y: number }[]) {
  let best: { id: string; name: string; km: number } | undefined;
  for (const s of sites) {
    const km = Math.hypot(s.x - at.x, s.y - at.y) / 100000;
    if (!best || km < best.km) best = { id: s.id, name: s.name, km };
  }
  return best;
}
