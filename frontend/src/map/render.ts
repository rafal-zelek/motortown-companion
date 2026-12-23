import { h, render } from "vue";
import { Camera } from "./camera";
import { drawTerrain } from "./terrain";
import { pois } from "../map-content";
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
  const overlay = el.getContext("2d")!;
  const ground = document.createElement("canvas");
  ground.className = "ground";
  el.before(ground);
  const cells = new Map<string, { x: number; y: number; paths: Path2D[] }>();
  const icons = new Map<string, HTMLImageElement>();
  const host = document.createElement("div");
  for (const [key, [, , icon]] of Object.entries(kinds)) {
    const image = new Image();
    render(h(icon, { size: 48, color: "#102435", strokeWidth: 2.4 }), host);
    image.onload = () => {
      icons.set(key, image);
      draw();
    };
    image.src =
      "data:image/svg+xml;charset=utf-8," + encodeURIComponent(host.innerHTML);
  }
  render(null, host);
  let pins: Pin[] = [];
  let nodes: RoadNode[] = [];
  function estimate(x: number, y: number) {
    let best = 2500 ** 2,
      limit = 0;
    for (const n of nodes) {
      const dx = x - n.xyz[0],
        dy = y - n.xyz[1];
      if (Math.abs(dx) > 55000 || Math.abs(dy) > 55000) continue;
      for (const [id] of n.edges) {
        const b = nodes[id].xyz,
          u = b[0] - n.xyz[0],
          v = b[1] - n.xyz[1];
        const t = Math.max(
          0,
          Math.min(1, (dx * u + dy * v) / (u * u + v * v || 1)),
        );
        const d = (dx - t * u) ** 2 + (dy - t * v) ** 2;
        if (d < best) {
          best = d;
          limit = Math.round(n.speed * 0.036);
        }
      }
    }
    return limit;
  }
  async function load() {
    const response = await fetch("/jeju.json");
    if (!response.ok) throw Error("Could not load Jeju roads");
    nodes = (await response.json()).nodes;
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
    const ctx = c.tilt.plane(ground);
    ctx.save();
    ctx.transform(m.a, m.b, m.c, m.d, m.e, m.f);
    drawTerrain(ctx);
    const far = c.tilt.inverse(0, 0);
    const range = Math.hypot(w / 2 - far.x, h * c.anchor - far.y) / s + 90000;
    const thickness = 1 + c.tilt.amount * 0.9;
    const visible = [...cells.values()].filter(
      (cell) =>
        Math.abs(cell.x - c.x) < range && Math.abs(cell.y - c.y) < range,
    );
    ctx.lineJoin = ctx.lineCap = "round";
    for (let i = 0; i < 3; i++) {
      ctx.lineWidth =
        (Math.max(1.3, Math.min(8, c.zoom * 1.6 - 3.5)) *
          thickness *
          (0.72 + 0.22 * i)) /
        s;
      ctx.strokeStyle = ["#fffefa", "#ffffff", "#ffd677"][i];
      for (const cell of visible) ctx.stroke(cell.paths[i]);
    }
    if (a?.points_cm?.length) {
      ctx.beginPath();
      if (pose) ctx.moveTo(pose.x, pose.y);
      for (const [x, y] of a.points_cm) ctx.lineTo(x, y);
      ctx.lineWidth = (11 * thickness) / s;
      ctx.strokeStyle = "#5429ca";
      ctx.stroke();
      ctx.lineWidth = (6 * thickness) / s;
      ctx.strokeStyle = "#a381ff";
      ctx.stroke();
    }
    ctx.restore();
    overlay.setTransform(dpr, 0, 0, dpr, 0, 0);
    overlay.clearRect(0, 0, w, h);
    if (c.tilt.amount) {
      const haze = overlay.createLinearGradient(0, 0, 0, h * 0.32);
      haze.addColorStop(0, "#eefaff");
      haze.addColorStop(0.4, "#f7fcff88");
      haze.addColorStop(1, "#f7fcff00");
      overlay.globalAlpha = c.tilt.amount;
      overlay.fillStyle = haze;
      overlay.fillRect(0, 0, w, h * 0.32);
      overlay.globalAlpha = 1;
    }
    overlay.textAlign = "center";
    overlay.textBaseline = "middle";
    pins = [];
    const occupied = new Set<number>();
    for (const p of groups) {
      const [, color, , min] = kinds[p.k];
      if (!enabled.has(p.k) || min > c.zoom + 0.01) continue;
      const { x, y } = c.tilt.project(
        p.x * m.a + p.y * m.c + m.e,
        p.x * m.b + p.y * m.d + m.f,
      );
      if (c.tilt.amount > 0 && y < h * 0.24 * c.tilt.amount && p.k !== "area")
        continue;
      if (x < -16 || y < -16 || x > w + 16 || y > h + 16) continue;
      const key = Math.floor(x / 25) * 100000 + Math.floor(y / 25);
      if (
        occupied.has(key) ||
        pins.some((pin) => Math.abs(pin.x - x) < 29 && Math.abs(pin.y - y) < 29)
      )
        continue;
      occupied.add(key);
      pins.push({ x, y, place: p });
      const area = p.k === "area";
      overlay.font = "bold 12px system-ui";
      overlay.beginPath();
      if (area)
        overlay.roundRect(
          x - overlay.measureText(p.name).width / 2 - 5,
          y - 10,
          overlay.measureText(p.name).width + 10,
          20,
          5,
        );
      else overlay.arc(x, y, 14, 0, Math.PI * 2);
      overlay.fillStyle = area ? "#0c2237" : color;
      overlay.fill();
      overlay.strokeStyle = "#ffffff";
      overlay.lineWidth = 2;
      overlay.stroke();
      overlay.fillStyle = area ? color : "#071f2c";
      if (area) overlay.fillText(p.name, x, y);
      else {
        const icon = icons.get(p.k);
        if (icon) overlay.drawImage(icon, x - 8, y - 8, 16, 16);
      }
    }
    if (a?.target) {
      const base = m.transformPoint({ x: a.target[0], y: a.target[1] });
      const p = c.tilt.project(base.x, base.y);
      overlay.beginPath();
      overlay.arc(p.x, p.y, 8, 0, Math.PI * 2);
      overlay.fillStyle = "#ff7652";
      overlay.fill();
      overlay.strokeStyle = "white";
      overlay.lineWidth = 3;
      overlay.stroke();
    }
    if (pose) {
      const base = m.transformPoint(pose);
      const angle = pose.yaw + c.angle;
      const t = c.tilt.amount;
      const along = 1 + 0.48 * t,
        across = 1 + 0.32 * t;
      // Project each corner onto the same plane as the route before adding height.
      const corner = (u: number, v: number) => {
        const x = u * along,
          y = v * across;
        return c.tilt.project(
          base.x + x * Math.cos(angle) - y * Math.sin(angle),
          base.y + x * Math.sin(angle) + y * Math.cos(angle),
        );
      };
      const tip = corner(20, 0),
        left = corner(-14, -14),
        notch = corner(-8, 0),
        right = corner(-14, 14);
      if (
        ![tip, left, notch, right].every(
          (p) => Number.isFinite(p.x) && Number.isFinite(p.y),
        )
      )
        return;
      const arrow = new Path2D();
      arrow.moveTo(tip.x, tip.y);
      for (const pt of [left, notch, right]) arrow.lineTo(pt.x, pt.y);
      arrow.closePath();
      overlay.save();
      overlay.lineJoin = "round";
      overlay.lineWidth = 3;
      overlay.shadowColor = "#12386766";
      overlay.shadowBlur = 6;
      overlay.shadowOffsetY = 3;
      overlay.fillStyle = overlay.strokeStyle = "#086498";
      overlay.fill(arrow);
      overlay.stroke(arrow);
      overlay.shadowColor = "transparent";
      overlay.translate(0, -5 * t);
      overlay.fillStyle = "#00bcea";
      overlay.fill(arrow);
      if (t) {
        overlay.beginPath();
        overlay.moveTo(tip.x, tip.y);
        overlay.lineTo(notch.x, notch.y);
        overlay.lineTo(right.x, right.y);
        overlay.closePath();
        overlay.fillStyle = "rgba(0,97,208," + t * 0.68 + ")";
        overlay.fill();
      }
      overlay.strokeStyle = "white";
      overlay.stroke(arrow);
      overlay.restore();
    }
  }
  return {
    destroy() {
      ground.remove();
    },
    estimate,
    load,
    paint,
    hit(x: number, y: number) {
      return pins.find((p) => Math.hypot(x - p.x, y - p.y) < 17)?.place;
    },
  };
}
