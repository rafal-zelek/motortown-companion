// Pure search and naming helpers; tests/place_names.mjs runs them in plain Node.
import type { Place } from "./poi";

// The game's internal ids spell towns differently from its own map labels.
const spelling: [RegExp, string][] = (
  [
    ["SeoGuiPo", "Seoguipo"],
    ["SinChang", "Sinchang"],
    ["SungSan", "Seongsan"],
    ["Gujaw", "Gu-Jwa"],
    ["G[uU][jJ]wa", "Gu-Jwa"],
    ["PyoSun", "Pyosun"],
    ["JoCheon", "Jocheon"],
    ["CheonJin", "Cheonjin"],
    ["GangJung", "Gangjung"],
    ["JungMoon", "Jungmun"],
    ["NokSan", "Noksan"],
    ["JeoJi", "Jeoji"],
    ["Jeje", "Jeju"],
    ["DownTown", "Downtown"],
    ["DealerShip", "Dealership"],
    ["HambergerStore", "HamburgerStore"],
    ["FishingVil", "FishingVillage"],
  ] as const
).map(([from, to]) => [RegExp(from, "g"), to]);

// "Industry · SinChang GasStation" -> "Sinchang Gas Station". Curated names
// (no category prefix, not a house id) are returned unchanged.
export function title(p: Pick<Place, "k" | "name">) {
  const internal = p.name.includes(" · ") || p.k === "house";
  if (!internal) return p.name;
  let name = p.name.split(" · ").at(-1)!.replace(/_/g, " ");
  for (const [from, to] of spelling) name = name.replace(from, to);
  return name
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/([A-Z])([A-Z][a-z])/g, "$1 $2")
    .replace(/([A-Za-z]{3})(\d+)\b/g, "$1 $2");
}

export function distanceText(m: number) {
  return m >= 1000
    ? (m / 1000).toFixed(1) + "\u00a0km"
    : Math.round(m) + "\u00a0m";
}

const metres = (p: Place, x: number, y: number) =>
  Math.hypot(p.x - x, p.y - y) / 100;

export interface Result {
  p: Place;
  title: string;
  near?: string;
  side?: string;
  meters?: number;
}

export function findPlaces(
  places: Place[],
  {
    query = "",
    kind = "",
    from,
    towns = [],
    kindName = () => "",
  }: {
    query?: string;
    kind?: string;
    from?: number[];
    towns?: Place[];
    kindName?: (kind: string) => string;
  },
): Result[] {
  const wanted = query.trim().toLowerCase();
  const results: Result[] = [];
  for (const p of places) {
    if (kind && p.k !== kind) continue;
    const readable = title(p);
    if (
      !(readable + "\n" + p.name + "\n" + kindName(p.k))
        .toLowerCase()
        .includes(wanted)
    )
      continue;
    results.push({
      p,
      title: readable,
      meters: from && metres(p, from[0], from[1]),
    });
  }
  if (from) results.sort((a, b) => a.meters! - b.meters!);
  const twins = new Map<string, Result[]>();
  for (const r of results) {
    let town: Place | undefined;
    for (const t of towns)
      if (!town || metres(t, r.p.x, r.p.y) < metres(town, r.p.x, r.p.y))
        town = t;
    const near = town?.name.replace(/ (Fishing Village|DownTown)$/, "");
    if (near && !r.title.includes(near)) r.near = near;
    const key = r.p.k + "\n" + r.title;
    twins.set(key, [...(twins.get(key) ?? []), r]);
  }
  // Same name on both sides of a road: the town and distance read the same, so
  // say which one is which.
  for (const group of twins.values()) {
    for (const r of group) {
      const other = group.find(
        (o) => o !== r && metres(o.p, r.p.x, r.p.y) < 300,
      );
      if (!other) continue;
      const dx = r.p.x - other.p.x,
        dy = r.p.y - other.p.y;
      // Game coordinates grow east and south.
      r.side =
        Math.abs(dx) > Math.abs(dy)
          ? (dx > 0 ? "east" : "west") + " side"
          : (dy > 0 ? "south" : "north") + " side";
    }
  }
  return results;
}
