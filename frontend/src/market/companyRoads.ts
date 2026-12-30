import index from "./companyRoads.json" with { type: "json" };

// Jeju, dedicated server build 0.7.21. See scripts/import-company-roads.py.
const blocked = new Set(index.blocked);
const sites: Record<string,number> = index.sites;

export function companyRoadAccess(from:string, to:string): "blocked" | "connected" | "unmapped" | "disconnected" {
  const pickup = from.toLowerCase(), dropoff = to.toLowerCase();
  if (blocked.has(pickup) || blocked.has(dropoff)) return "blocked";
  const a = sites[pickup], b = sites[dropoff];
  if (a === undefined || b === undefined) return "unmapped";
  return index.reachable[a].includes(b) ? "connected" : "disconnected";
}
