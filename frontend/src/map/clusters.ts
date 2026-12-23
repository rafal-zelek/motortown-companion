import type { Place } from "./poi";
type Point = { x: number; y: number };
export interface Bubble extends Point {
  anchor: Point;
  places: Place[];
  radius: number;
  halfWidth: number;
  label?: string;
}
const towns = new Set(
  "Aewol Gapa Gwangjin Yeongil Joil Biyang Migeum Namdang Gangjung Ara Daejin Machajin Baram Hupo Sangdo Gu-Jwa Iseungag Jeju Hallim Seongsan Dongsan Nobong Oedo Sinchang".split(
    " ",
  ),
);
function nameOf(p: Place) {
  return p.name.replace(" Fishing Village", "").replace(" DownTown", "");
}
const offsets = [
  [0, 0],
  [0, -1],
  [0, 1],
  [-1, 0],
  [1, 0],
  [-1, -1],
  [1, -1],
  [-1, 1],
  [1, 1],
];
export function isTown(p: Place) {
  return p.k === "area" && (towns.has(nameOf(p)) || nameOf(p) !== p.name);
}
export function clusterPlaces(
  places: Place[],
  enabled: Set<string>,
  project: (p: Place) => Point,
  radius: number,
  measure: (s: string) => number,
  zoom: number,
  car?: Point,
) {
  const bubbles: Bubble[] = [];
  const labels: Place[] = [],
    icons: Place[] = [];
  for (const p of places) {
    if (!enabled.has(p.k)) continue;
    if (p.k === "area" && (isTown(p) || zoom >= 4)) labels.push(p);
    else icons.push(p);
  }
  function place(p: Place, label?: string) {
    const anchor = project(p),
      { x, y } = anchor;
    if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) return;
    const r = label ? 10 : radius,
      w = label ? measure(label) / 2 + 5 : r;
    let near: Bubble | undefined,
      best = Infinity;
    for (const b of bubbles) {
      const d = (x - b.anchor.x) ** 2 + (y - b.anchor.y) ** 2;
      if (label) {
        if (b.label === label && d < 70 ** 2) return;
      } else if (!b.label) {
        if (d < (radius * 2 + 5) ** 2 && b.places[0].k === p.k) {
          b.places.push(p);
          return;
        }
        if (d < best) {
          best = d;
          near = b;
        }
      }
    }
    // Try the true location first, then adjacent slots. Keep crowded places
    // selectable in the nearest group when no nearby slot remains.
    const candidate = {
      x,
      y,
      anchor,
      places: [p],
      radius: r,
      halfWidth: w,
      label,
    };
    for (
      let ring = 1;
      ring <= (label ? 4 : near && best < 85 ** 2 ? 1 : 3);
      ring++
    ) {
      for (const [dx, dy] of offsets) {
        const u = x + dx * (w + 18) * ring,
          v = y + dy * (r + 16) * ring;
        if (
          u < w + 2 ||
          u > innerWidth - w - 2 ||
          v < r + 2 ||
          v > innerHeight - r - 2
        )
          continue;
        if (
          u + w > innerWidth - (innerHeight <= 520 ? 120 : 65) &&
          v - r < (innerHeight <= 520 ? 172 : 335)
        )
          continue;
        if (car && Math.abs(u - car.x) < w + 22 && Math.abs(v - car.y) < r + 24)
          continue;
        if (
          bubbles.some(
            (b) =>
              Math.abs(u - b.x) < w + b.halfWidth + 4 &&
              Math.abs(v - b.y) < r + b.radius + 4,
          )
        )
          continue;
        bubbles.push({ ...candidate, x: u, y: v });
        return;
      }
    }
    if (!label && near) near.places.push(p);
    else bubbles.push(candidate);
  }
  labels.sort((a, b) => Number(isTown(b)) - Number(isTown(a)));
  for (const p of labels) place(p, nameOf(p));
  for (const p of icons) place(p);
  return bubbles;
}
