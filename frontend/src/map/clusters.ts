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
// Buckets markers so that a new one is compared only with its neighbours.
function grid(cell: number) {
  const cells = new Map<string, number[]>();
  return {
    add(x: number, y: number, i: number) {
      const key = Math.floor(x / cell) + "," + Math.floor(y / cell);
      const list = cells.get(key);
      if (list) list.push(i);
      else cells.set(key, [i]);
    },
    // Everything within one cell of the point, oldest first.
    near(x: number, y: number) {
      const found: number[] = [];
      for (let u = -1; u <= 1; u++)
        for (let v = -1; v <= 1; v++)
          found.push(
            ...(cells.get(
              Math.floor(x / cell) + u + "," + (Math.floor(y / cell) + v),
            ) ?? []),
          );
      return found.sort((a, b) => a - b);
    },
  };
}
// Groups and places markers on a flat, north-up plane of world coordinates
// scaled to pixels. Nothing here depends on where the camera looks, so panning
// and turning cannot change the result; only zoom and the filters can.
export function layoutPlaces(
  places: Place[],
  enabled: Set<string>,
  scale: number,
  radius: number,
  measure: (s: string) => number,
  zoom: number,
) {
  const bubbles: Bubble[] = [];
  const anchors = grid(128),
    spots = grid(192);
  const labels: Place[] = [],
    icons: Place[] = [];
  for (const p of places) {
    if (!enabled.has(p.k)) continue;
    if (p.k === "area" && (isTown(p) || zoom >= 4)) labels.push(p);
    else icons.push(p);
  }
  function add(bubble: Bubble) {
    anchors.add(bubble.anchor.x, bubble.anchor.y, bubbles.length);
    spots.add(bubble.x, bubble.y, bubbles.length);
    bubbles.push(bubble);
  }
  function place(p: Place, label?: string) {
    const x = p.x * scale,
      y = p.y * scale,
      anchor = { x, y };
    const r = label ? 10 : radius,
      w = label ? measure(label) / 2 + 5 : r;
    let near: Bubble | undefined,
      best = Infinity;
    for (const i of anchors.near(x, y)) {
      const b = bubbles[i];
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
          spots.near(u, v).some((i) => {
            const b = bubbles[i];
            return (
              Math.abs(u - b.x) < w + b.halfWidth + 4 &&
              Math.abs(v - b.y) < r + b.radius + 4
            );
          })
        )
          continue;
        add({ ...candidate, x: u, y: v });
        return;
      }
    }
    if (!label && near) near.places.push(p);
    else add(candidate);
  }
  labels.sort((a, b) => Number(isTown(b)) - Number(isTown(a)));
  for (const p of labels) place(p, nameOf(p));
  for (const p of icons) place(p);
  return bubbles;
}
