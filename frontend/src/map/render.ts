import { h, render } from "vue";
import { Camera } from "./camera";
import { drawTerrain } from "./terrain";

import { kinds, type Place } from "./poi";
import { edges, prepareLanes } from "../navigation";
import type { Frame } from "../connection/live";
import type { RoadNode } from "../navigation/lanes";
import { layoutPlaces, type Bubble } from "./clusters";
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
  let pins: Bubble[] = [];
  // Markers are laid out once per zoom level and then only moved.
  let layout: Bubble[] = [],
    layoutKey: unknown[] = [],
    level = NaN;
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
    prepareLanes(
      nodes,
      (await import("../navigation/jeju-junctions.json")).default,
    );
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
    groups: Place[],
    night: boolean,
    maneuver?: number[],
    // Markers step back while the whole route is on screen.
    faded = false,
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
    const ctx = c.tilt.plane(ground, night);
    ctx.save();
    ctx.transform(m.a, m.b, m.c, m.d, m.e, m.f);
    drawTerrain(ctx, night);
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
      ctx.strokeStyle = (
        night
          ? ["#536582", "#788eac", "#e2ad62"]
          : ["#fffefa", "#ffffff", "#ffd677"]
      )[i];
      for (const cell of visible) ctx.stroke(cell.paths[i]);
    }
    if (a?.points_cm?.length) {
      ctx.beginPath();
      if (pose && !a.gameRoute) ctx.moveTo(pose.x, pose.y);
      for (const [x, y] of a.points_cm) ctx.lineTo(x, y);
      ctx.lineWidth = (11 * thickness) / s;
      ctx.strokeStyle = night ? "#522ba9" : "#5429ca";
      ctx.stroke();
      ctx.lineWidth = (6 * thickness) / s;
      ctx.strokeStyle = night ? "#caabff" : "#a381ff";
      ctx.stroke();
    }
    ctx.restore();
    overlay.setTransform(dpr, 0, 0, dpr, 0, 0);
    overlay.clearRect(0, 0, w, h);
    if (c.tilt.amount) {
      const haze = overlay.createLinearGradient(0, 0, 0, h * 0.32);
      haze.addColorStop(0, night ? "#0c182e" : "#eefaff");
      haze.addColorStop(0.4, night ? "#0c182e88" : "#f7fcff88");
      haze.addColorStop(1, night ? "#0c182e00" : "#f7fcff00");
      overlay.globalAlpha = c.tilt.amount;
      overlay.fillStyle = haze;
      overlay.fillRect(0, 0, w, h * 0.32);
      overlay.globalAlpha = 1;
    }
    overlay.textAlign = "center";
    overlay.textBaseline = "middle";
    overlay.font = "bold 12px system-ui";
    const radius = Math.min(16, 10 + c.zoom);
    const project = (p: Place) =>
      c.tilt.project(
        p.x * m.a + p.y * m.c + m.e,
        p.x * m.b + p.y * m.d + m.f,
      );
    // Tilting foreshortens the map, so group as if zoomed out a little.
    const zoom = c.zoom + c.tilt.amount * Math.log2(0.8);
    // Hysteresis: speed-dependent zoom must not flip between two layouts.
    if (!(Math.abs(zoom - level) < 0.3)) level = Math.round(zoom * 4) / 4;
    const scale = (s * 2 ** level) / 2 ** c.zoom;
    const key = [groups, enabled, level, c.zoom >= 4];
    if (key.some((v, i) => v !== layoutKey[i])) {
      layoutKey = key;
      layout = layoutPlaces(
        groups,
        enabled,
        scale,
        Math.min(16, 10 + level),
        (name) => overlay.measureText(name).width,
        c.zoom,
      );
    }
    pins = [];
    for (const b of layout) {
      const anchor = project(b.places[0]);
      const x = anchor.x + (b.x - b.anchor.x),
        y = anchor.y + (b.y - b.anchor.y);
      if (
        x > -b.halfWidth &&
        x < w + b.halfWidth &&
        y > -b.radius &&
        y < h + b.radius
      )
        pins.push({ ...b, x, y, anchor });
    }
    // Lets tests/poi_stability.py check where markers land, frame by frame.
    (window as Window & { mtPins?: Function }).mtPins?.(pins, project, c.zoom);
    for (const { x, y, places, halfWidth, label, anchor } of pins) {
      // Stroke the tail and body together, then fill over the internal seam.
      const pointer = (cx: number, cy: number, r: number) => {
        if (anchor.x === x && anchor.y === y) return;
        const dx = anchor.x - cx,
          dy = anchor.y - cy;
        const angle = Math.atan2(dy, dx);
        const edge = label
          ? Math.min(
              halfWidth / Math.abs(Math.cos(angle)),
              10 / Math.abs(Math.sin(angle)),
            )
          : r;
        overlay.save();
        overlay.translate(cx, cy);
        overlay.rotate(angle);
        overlay.moveTo(edge - 5, -6);
        overlay.lineTo(edge + 8, 0);
        overlay.lineTo(edge - 5, 6);
        overlay.closePath();
        overlay.restore();
      };
      const p = places[0],
        color = kinds[p.k][1],
        count = places.length;
      overlay.globalAlpha = faded && !label ? 0.3 : 1;
      if (label) {
        overlay.beginPath();
        overlay.roundRect(x - halfWidth, y - 10, halfWidth * 2, 20, 8);
        pointer(x, y, 10);
        overlay.fillStyle = "#0c2237";
        overlay.fill();
        overlay.fillStyle = color;
        overlay.fillText(label, x, y);
        continue;
      }
      const types = [...new Set(places.map((p) => p.k))];
      const stacked = count > 1;
      const r = stacked ? radius * 0.83 : radius;
      function dot(k: string, dx: number, dy: number, front = false) {
        overlay.beginPath();
        overlay.arc(x + dx, y + dy, r, 0, Math.PI * 2);
        if (front) pointer(x + dx, y + dy, r);
        overlay.fillStyle = kinds[k][1];
        overlay.strokeStyle = night ? "#172337" : "white";
        overlay.lineWidth = 3;
        overlay.lineJoin = "round";
        overlay.stroke();
        overlay.fill();
        const icon = icons.get(k),
          size = r * 1.35;
        if (icon)
          overlay.drawImage(
            icon,
            x + dx - size / 2,
            y + dy - size / 2,
            size,
            size,
          );
      }
      if (stacked) dot(types[1] ?? p.k, r * 0.4, -r * 0.4);
      dot(p.k, stacked ? -r * 0.4 : 0, stacked ? r * 0.4 : 0, true);
    }
    overlay.globalAlpha = 1;
    if (maneuver) {
      const base = m.transformPoint({ x: maneuver[0], y: maneuver[1] });
      const { x, y } = c.tilt.project(base.x, base.y);
      if (x > 0 && x < w && y > 0 && y < h) {
        overlay.beginPath();
        overlay.arc(x, y, 10, 0, Math.PI * 2);
        overlay.fillStyle = "#633ae5";
        overlay.fill();
        overlay.strokeStyle = night ? "#172337" : "white";
        overlay.lineWidth = 3;
        overlay.stroke();
        overlay.beginPath();
        overlay.arc(x, y, 19, 0, Math.PI * 2);
        overlay.strokeStyle = "#6a38df88";
        overlay.stroke();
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
    hit(x: number, y: number, padding = 0) {
      return pins.find((p) =>
        p.halfWidth > p.radius
          ? Math.abs(x - p.x) <= p.halfWidth && Math.abs(y - p.y) <= 12
          : Math.hypot(x - p.x, y - p.y) <= p.radius + 2 + padding,
      )?.places;
    },
  };
}
