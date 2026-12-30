import type { XY } from "./places.ts";
import { regions } from "./regions.ts";

export type Tone = "plain" | "stop" | "working" | "slowed" | "stopped" | "pickup" | "drop" | "chosen";
export interface SceneSite extends XY {
  id: string;
  name: string;
  tone: Tone;
  /** Labels are placed in this order until they no longer fit. 0 shows a name only on hover. */
  rank: number;
  /** Shown only when zoomed in. */
  minor?: boolean;
}
export interface SceneLine {
  id: string;
  from: XY;
  to: XY;
  strong: boolean;
  text?: string;
  waiting?: boolean;
}
export interface SceneTruck extends XY {
  id: string;
  title: string;
  ai: boolean;
  heading?: number;
  alert: boolean;
  chosen: boolean;
  rank: number;
}
export interface Scene {
  sites: SceneSite[];
  lines: SceneLine[];
  trucks: SceneTruck[];
  /** Bonus text by region name, or nothing to leave the regions out. */
  regions?: Map<string, string>;
}
export interface Hit extends XY {
  kind: "site" | "driver" | "job";
  id: string;
  name?: string;
  path?: Path2D;
}
interface Box { x: number; y: number; w: number; h: number }
interface Bounds { left: number; top: number; right: number; bottom: number }

const colors: Record<Tone, string> = { plain: "#5d6b84", stop: "#5b3bd3", working: "#0b7a57", slowed: "#a15c00", stopped: "#b3203f", pickup: "#5b3bd3", drop: "#5b3bd3", chosen: "#5b3bd3" };
const regionFill = ["#157d76", "#ae7635", "#7f5696", "#4564aa", "#7b8036", "#ae5b71", "#398283"];
const font = "600 13px system-ui, sans-serif";

function marker(ctx: CanvasRenderingContext2D, x: number, y: number, tone: Tone) {
  ctx.fillStyle = colors[tone];
  ctx.strokeStyle = "#fff";
  ctx.lineWidth = tone === "plain" ? 1.2 : 2;
  ctx.beginPath();
  // Shape repeats the colour: circle works, triangle is slowed, square is stopped.
  if (tone === "slowed") {
    ctx.moveTo(x, y - 9); ctx.lineTo(x + 9, y + 7); ctx.lineTo(x - 9, y + 7); ctx.closePath();
  } else if (tone === "stopped") ctx.roundRect(x - 8, y - 8, 16, 16, 3);
  else ctx.arc(x, y, tone === "plain" ? 3.5 : tone === "working" || tone === "stop" ? 6 : 12, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  const mark = tone === "stopped" ? "!" : tone === "pickup" ? "A" : tone === "drop" ? "B" : "";
  if (mark) {
    ctx.fillStyle = "#fff";
    ctx.font = "800 13px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(mark, x, y + 0.5);
    ctx.textAlign = "left";
  } else if (tone === "chosen") {
    ctx.fillStyle = "#fff";
    ctx.beginPath();
    ctx.arc(x, y, 4.5, 0, Math.PI * 2);
    ctx.fill();
  }
}

export function paintScene(ctx: CanvasRenderingContext2D, scene: Scene, m: DOMMatrix, zoom: number, view: Bounds, hovered?: Hit): Hit[] {
  const hits: Hit[] = [], taken: Box[] = [], labels: { x: number; y: number; text: string; rank: number; dark: boolean }[] = [];
  const at = (p: XY) => ({ x: m.a * p.x + m.c * p.y + m.e, y: m.b * p.x + m.d * p.y + m.f });
  const inside = (p: XY, pad = 0) => p.x > view.left - pad && p.x < view.right + pad && p.y > view.top - pad && p.y < view.bottom + pad;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.lineJoin = "round";

  regions.forEach((region, i) => {
    if (scene.regions) {
      ctx.beginPath();
      region.ring.forEach(([x, y], n) => { const p = at({ x, y }); if (n) ctx.lineTo(p.x, p.y); else ctx.moveTo(p.x, p.y); });
      ctx.closePath();
      ctx.globalAlpha = 0.2;
      ctx.fillStyle = regionFill[i];
      ctx.fill();
      ctx.globalAlpha = 0.7;
      ctx.strokeStyle = "#525762";
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    const p = at(region.center);
    if (scene.regions) {
      labels.push({ ...p, text: region.name + " · " + (scene.regions.get(region.name) ?? "bonus not reported"), rank: 90, dark: false });
      return;
    }
    if (zoom > 5.5) return;
    ctx.textAlign = "center";
    ctx.strokeStyle = "#ffffffd9";
    ctx.lineWidth = 4;
    ctx.font = "700 14px system-ui, sans-serif";
    ctx.fillStyle = "#3b4760";
    ctx.strokeText(region.name, p.x, p.y);
    ctx.fillText(region.name, p.x, p.y);
    const w = ctx.measureText(region.name).width;
    taken.push({ x: p.x - w / 2, y: p.y - 9, w, h: 18 });
    ctx.textAlign = "left";
  });

  for (const line of [...scene.lines].sort((a, b) => Number(a.strong) - Number(b.strong))) {
    const a = at(line.from), b = at(line.to), dx = b.x - a.x, dy = b.y - a.y;
    const c = { x: (a.x + b.x) / 2 - dy * 0.12, y: (a.y + b.y) / 2 + dx * 0.12 };
    const path = new Path2D();
    path.moveTo(a.x, a.y);
    path.quadraticCurveTo(c.x, c.y, b.x, b.y);
    const hover = hovered?.id === line.id;
    ctx.setLineDash(line.waiting ? [7, 6] : []);
    if (line.strong || hover) {
      ctx.globalAlpha = 1;
      ctx.strokeStyle = "#fff";
      ctx.lineWidth = 8;
      ctx.stroke(path);
    }
    ctx.globalAlpha = line.strong || hover ? 1 : 0.42;
    ctx.strokeStyle = ctx.fillStyle = line.waiting ? "#a15c00" : "#5b3bd3";
    ctx.lineWidth = line.strong || hover ? 4 : 2;
    ctx.stroke(path);
    ctx.setLineDash([]);
    if (Math.hypot(dx, dy) > 40) {
      const t = 0.62, u = 1 - t;
      const p = { x: u * u * a.x + 2 * u * t * c.x + t * t * b.x, y: u * u * a.y + 2 * u * t * c.y + t * t * b.y };
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(Math.atan2(u * (c.y - a.y) + t * (b.y - c.y), u * (c.x - a.x) + t * (b.x - c.x)));
      const s = line.strong ? 1.5 : 1;
      ctx.beginPath();
      ctx.moveTo(8 * s, 0); ctx.lineTo(-5 * s, -5.5 * s); ctx.lineTo(-5 * s, 5.5 * s);
      ctx.fill();
      ctx.restore();
      if (line.text) labels.push({ x: p.x, y: p.y, text: line.text, rank: 80, dark: false });
    }
    ctx.globalAlpha = 1;
    hits.push({ kind: "job", id: line.id, x: 0, y: 0, path });
  }

  const size: Record<Tone, number> = { plain: 0, stop: 1, working: 1, slowed: 2, stopped: 3, pickup: 5, drop: 5, chosen: 6 };
  for (const site of [...scene.sites].sort((a, b) => size[a.tone] - size[b.tone])) {
    if (site.minor && zoom < 5) continue;
    const p = at(site);
    if (!inside(p, 14)) continue;
    marker(ctx, p.x, p.y, site.tone);
    hits.push({ kind: "site", id: site.id, name: site.name, ...p });
    if (site.tone !== "plain") taken.push({ x: p.x - 9, y: p.y - 9, w: 18, h: 18 });
    const rank = hovered?.kind === "site" && hovered.id === site.id ? 200 : site.rank || (zoom > 5.6 ? 1 : 0);
    if (rank) labels.push({ ...p, text: site.name, rank, dark: rank >= 100 });
  }
  for (const truck of [...scene.trucks].sort((a, b) => a.rank - b.rank)) {
    const p = at(truck);
    if (!inside(p, 14)) continue;
    const color = truck.alert ? "#b3203f" : truck.ai ? "#1b2b4b" : "#0a62b8", r = truck.chosen ? 13 : 10;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.fillStyle = color;
    ctx.strokeStyle = truck.chosen ? "#ffd84d" : "#fff";
    ctx.lineWidth = truck.chosen ? 3.5 : 2;
    if (truck.heading !== undefined) {
      ctx.save();
      ctx.rotate((truck.heading * Math.PI) / 180 + Math.atan2(m.b, m.a));
      ctx.beginPath();
      ctx.moveTo(r + 8, 0); ctx.lineTo(r - 3, -7); ctx.lineTo(r - 3, 7); ctx.closePath();
      ctx.stroke(); ctx.fill();
      ctx.restore();
    }
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke(); ctx.fill();
    ctx.fillStyle = "#fff";
    if (truck.ai) { ctx.fillRect(-5.5, -3.5, 7, 7); ctx.fillRect(2.5, -1.5, 3.5, 5); }
    else { ctx.beginPath(); ctx.arc(0, -2.5, 2.8, 0, Math.PI * 2); ctx.arc(0, 5.5, 5, Math.PI, 0); ctx.fill(); }
    ctx.restore();
    hits.push({ kind: "driver", id: truck.id, name: truck.title, ...p });
    taken.push({ x: p.x - r, y: p.y - r, w: 2 * r, h: 2 * r });
    const rank = hovered?.kind === "driver" && hovered.id === truck.id ? 201 : truck.rank;
    if (rank) labels.push({ ...p, text: truck.title, rank, dark: rank >= 100 });
  }

  ctx.font = font;
  let left = view.right - view.left < 700 ? 8 : 26;
  for (const { x, y, text, rank, dark } of labels.sort((a, b) => b.rank - a.rank)) {
    if (left <= 0 && rank < 50) break;
    const w = Math.ceil(ctx.measureText(text).width) + 14, h = 22, gap = 13;
    // Names never cover the map buttons in the top right corner.
    const spot = [[x + gap, y - h / 2], [x - gap - w, y - h / 2], [x - w / 2, y - gap - h], [x - w / 2, y + gap]]
      .map(([bx, by]) => rank < 100 ? [bx, by] : [Math.max(view.left + 4, Math.min(view.right - w - 4, bx)), Math.max(view.top + 4, Math.min(view.bottom - h - 4, by))])
      .find(([bx, by]) => bx >= view.left + 2 && bx + w <= view.right - 2 && by >= view.top + 2 && by + h <= view.bottom - 2 &&
        !(bx + w > view.right - 66 && by < 225) &&
        !taken.some((t) => bx < t.x + t.w && bx + w > t.x && by < t.y + t.h && by + h > t.y));
    if (!spot) continue;
    left--;
    const [bx, by] = spot;
    taken.push({ x: bx, y: by, w, h });
    ctx.beginPath();
    ctx.roundRect(bx, by, w, h, 7);
    ctx.fillStyle = dark ? "#3d2a94" : "#fffffff2";
    ctx.fill();
    ctx.fillStyle = dark ? "#fff" : "#19243a";
    ctx.fillText(text, bx + 7, by + h / 2 + 0.5);
  }
  return hits;
}

let probe: CanvasRenderingContext2D | undefined;
export function hitScene(hits: Hit[], x: number, y: number, reach: number): Hit | undefined {
  let best: Hit | undefined, near = reach;
  for (const hit of hits) {
    if (hit.path) continue;
    const d = Math.hypot(hit.x - x, hit.y - y);
    if (d <= near) { best = hit; near = d; }
  }
  if (best) return best;
  probe ??= document.createElement("canvas").getContext("2d")!;
  probe.lineWidth = reach;
  return [...hits].reverse().find((hit) => hit.path && probe!.isPointInStroke(hit.path, x, y));
}
