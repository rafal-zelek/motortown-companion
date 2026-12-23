import { Camera } from "./camera";
import { world } from "../game-profile";
import { pois, terrain } from "../map-content";
import { kinds, type Place } from "./poi";
import { edges } from "../navigation";
import type { Frame } from "../connection/live";
interface RoadNode {
  id: number;
  xyz: number[];
  speed: number;
  edges: number[][];
}
interface Pin {
  x: number;
  y: number;
  place: Place;
}
const groups = Object.keys(kinds).flatMap((k) => pois.filter((p) => p.k === k));
export function renderer(el: HTMLCanvasElement, c: Camera, draw: () => void) {
  const ctx = el.getContext("2d", { alpha: false })!;
  const land = document.createElement("canvas");
  land.width = land.height = 4096;
  const img = new Image();
  img.onload = () => {
    land.getContext("2d")!.drawImage(img, 0, 0, 4096, 4096);
    URL.revokeObjectURL(img.src);
    draw();
  };
  img.src = URL.createObjectURL(new Blob([terrain], { type: "image/svg+xml" }));
  const cells = new Map<string, { x: number; y: number; paths: Path2D[] }>();
  let pins: Pin[] = [];
  async function load() {
    const response = await fetch("/api/graph");
    if (!response.ok) throw Error("Open the session link from Companion");
    const nodes: RoadNode[] = (await response.json()).nodes;
    for (const n of nodes) {
      const [x, y] = n.xyz;
      const i = Math.floor(x / 50000),
        j = Math.floor(y / 50000),
        key = i + "," + j;
      if (!cells.has(key))
        cells.set(key, {
          x: i * 50000 + 25000,
          y: j * 50000 + 25000,
          paths: [new Path2D(), new Path2D(), new Path2D()],
        });
      const path =
        cells.get(key)!.paths[n.speed >= 2200 ? 2 : n.speed >= 1350 ? 1 : 0];
      for (const [id, , , flags] of n.edges) {
        const [u, v] = nodes[id].xyz;
        path.moveTo(x, y);
        path.lineTo(u, v);
        if (flags) edges[n.id + ":" + id] = flags;
      }
    }
    draw();
  }
  function paint(
    a: Frame | undefined,
    pose: { x: number; y: number; yaw: number } | undefined,
    enabled: Set<string>,
  ) {
    const w = innerWidth,
      h = innerHeight,
      dpr = Math.min(devicePixelRatio, 2);
    if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) {
      el.width = Math.round(w * dpr);
      el.height = Math.round(h * dpr);
    }
    const m = c.matrix(),
      s = c.scale;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#ace2f7";
    ctx.fillRect(0, 0, w, h);
    ctx.save();
    ctx.transform(m.a, m.b, m.c, m.d, m.e, m.f);
    ctx.drawImage(land, world.minX, world.minY, world.size, world.size);
    const range = Math.hypot(w / 2, h * c.anchor) / s + 90000;
    const visible = [...cells.values()].filter(
      (cell) =>
        Math.abs(cell.x - c.x) < range && Math.abs(cell.y - c.y) < range,
    );
    ctx.lineJoin = ctx.lineCap = "round";
    for (let i = 0; i < 3; i++) {
      ctx.lineWidth =
        (Math.max(1.3, Math.min(8, c.zoom * 1.6 - 3.5)) * (0.72 + 0.22 * i)) /
        s;
      ctx.strokeStyle = ["#fffefa", "#ffffff", "#ffd677"][i];
      for (const cell of visible) ctx.stroke(cell.paths[i]);
    }
    if (a?.points_cm?.length) {
      ctx.beginPath();
      if (pose) ctx.moveTo(pose.x, pose.y);
      for (const [x, y] of a.points_cm) ctx.lineTo(x, y);
      ctx.lineWidth = 10 / s;
      ctx.strokeStyle = "#5429ca";
      ctx.stroke();
      ctx.lineWidth = 5 / s;
      ctx.strokeStyle = "#a381ff";
      ctx.stroke();
    }
    ctx.restore();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    pins = [];
    const occupied = new Set<number>();
    for (const p of groups) {
      const [, color, symbol, min] = kinds[p.k];
      if (!enabled.has(p.k) || min > c.zoom + 0.01) continue;
      const x = p.x * m.a + p.y * m.c + m.e,
        y = p.x * m.b + p.y * m.d + m.f;
      if (x < -16 || y < -16 || x > w + 16 || y > h + 16) continue;
      const key = Math.floor(x / 25) * 100000 + Math.floor(y / 25);
      if (
        occupied.has(key) ||
        pins.some((pin) => Math.abs(pin.x - x) < 23 && Math.abs(pin.y - y) < 23)
      )
        continue;
      occupied.add(key);
      pins.push({ x, y, place: p });
      const area = p.k === "area";
      ctx.font = "bold 12px system-ui";
      ctx.beginPath();
      if (area)
        ctx.roundRect(
          x - ctx.measureText(p.name).width / 2 - 5,
          y - 10,
          ctx.measureText(p.name).width + 10,
          20,
          5,
        );
      else ctx.arc(x, y, 11, 0, Math.PI * 2);
      ctx.fillStyle = area ? "#0c2237" : color;
      ctx.fill();
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = area ? color : "#071f2c";
      ctx.fillText(area ? p.name : symbol, x, y);
    }
    if (a?.target) {
      const p = m.transformPoint({ x: a.target[0], y: a.target[1] });
      ctx.beginPath();
      ctx.arc(p.x, p.y, 8, 0, Math.PI * 2);
      ctx.fillStyle = "#ff7652";
      ctx.fill();
      ctx.strokeStyle = "white";
      ctx.lineWidth = 3;
      ctx.stroke();
    }
    if (pose) {
      const p = m.transformPoint(pose);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(pose.yaw + c.angle);
      ctx.beginPath();
      ctx.moveTo(20, 0);
      ctx.lineTo(-14, -14);
      ctx.lineTo(-8, 0);
      ctx.lineTo(-14, 14);
      ctx.closePath();
      ctx.fillStyle = "#00bcea";
      ctx.fill();
      ctx.strokeStyle = "white";
      ctx.lineWidth = 3;
      ctx.lineJoin = "round";
      ctx.stroke();
      ctx.restore();
    }
  }
  return {
    load,
    paint,
    hit(x: number, y: number) {
      return pins.find((p) => Math.hypot(x - p.x, y - p.y) < 17)?.place;
    },
  };
}
