import points from "./points.json";

type Goods = Record<string, number>;
export interface Recipe {
  inputs: Goods;
  outputs: Goods;
  seconds: number | null;
}
export interface Site {
  name: string;
  x: number;
  y: number;
  inputs: Goods;
  outputs: Goods;
  recipes: Recipe[];
}
export interface Stock {
  site: Site;
  source: boolean;
  id: string;
  cap: number;
  units: number;
  gap: number;
}
const sites = points as unknown as Site[];
export const goods = [
  ...new Set(
    sites.flatMap((s) => [...Object.keys(s.inputs), ...Object.keys(s.outputs)]),
  ),
].sort();
export const km = (a: Site, b: Site) =>
  Math.hypot(a.x - b.x, a.y - b.y) / 100000;

// Stable scenario, independent of navigation and actual game inventories.
export function inventory(item: string, changes: Goods) {
  const rows: Stock[] = [];
  for (const [i, site] of sites.entries())
    for (const source of [true, false]) {
      const cap = (source ? site.outputs : site.inputs)[item];
      if (!cap) continue;
      const id = [i, item, source].join("/");
      let seed = 0;
      for (const c of id) seed = (seed * 31 + c.charCodeAt(0)) >>> 0;
      const units =
        changes[id] ??
        Math.round(
          cap * (source ? 0.65 + (seed % 35) / 100 : (seed % 44) / 100),
        );
      const gap = source
        ? Math.max(0, units - Math.floor(cap / 2))
        : Math.max(0, Math.ceil(cap / 2) - units);
      rows.push({ site, source, id, cap, units, gap });
    }
  return rows.sort((a, b) => b.gap - a.gap);
}

export function match(rows: Stock[], selected?: Stock) {
  const pairs = rows
    .filter((a) => a.source && a.gap)
    .flatMap((a) =>
      rows
        .filter(
          (b) =>
            !b.source &&
            b.gap &&
            b.site !== a.site &&
            (!selected || a.id === selected.id || b.id === selected.id),
        )
        .map((b) => ({
          a,
          b,
          qty: Math.min(a.gap, b.gap),
          distance: km(a.site, b.site),
        })),
    );
  return pairs.sort((a, b) => b.qty - a.qty || a.distance - b.distance)[0];
}
