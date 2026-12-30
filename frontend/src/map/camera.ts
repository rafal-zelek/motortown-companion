import { Perspective } from "./perspective";
import { world } from "../game-profile";
export type Pair = [number, number];
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
// Camera changes snap instead of gliding when the user asks for less motion.
export const reducedMotion = () => reduced.matches;
export class Camera {
  x = world.minX + world.size / 2;
  y = world.minY + world.size / 2;
  zoom = Math.max(1, Math.log2(Math.min(innerHeight, innerWidth) / 214));
  angle = 0;
  tilt = new Perspective();
  get anchor() {
    return this.tilt.anchor;
  }
  focus: Pair | undefined;
  zoomOffset = 0;
  setDriveZoom(delta: number) {
    this.zoomOffset = Math.max(-2, Math.min(1.7, this.zoomOffset + delta));
  }

  get scale() {
    return (256 * 2 ** this.zoom) / world.size;
  }
  matrix() {
    const c = Math.cos(this.angle) * this.scale,
      s = Math.sin(this.angle) * this.scale;
    return new DOMMatrix([
      c,
      s,
      -s,
      c,
      innerWidth / 2 - this.x * c + this.y * s,
      innerHeight * this.anchor - this.x * s - this.y * c,
    ]);
  }
  at(x: number, y: number): Pair {
    const p = this.matrix().inverse().transformPoint(this.tilt.inverse(x, y));
    return [p.x, p.y];
  }
  lock([x, y]: Pair, px: number, py: number) {
    const [u, v] = this.at(px, py);
    this.x += x - u;
    this.y += y - v;
  }
}
export function gestures(
  el: HTMLElement,
  c: Camera,
  draw: () => void,
  free: () => void,
  dismiss: () => boolean,
  selection: (x: number, y: number) => () => void,
  hover: (x: number, y: number) => void,
  minZoom = 1,
  allowRotation = false,
) {
  const pts = new Map<number, Pair>();
  let span = 0,
    anchor: Pair = [0, 0],
    tap = false,
    start: Pair = [0, 0],
    zoom = c.zoom,
    raf = 0;
  let initialAngle=0, initialBearing=0;
  function bearing() {
    const [a,b]=pts.values();
    return b ? Math.atan2(b[1]-a[1],b[0]-a[0]) : 0;
  }
  let pending:
    { x: number; y: number; timer: number; type: string } | undefined;
  let double = false;
  let hold = 0,
    held = false;
  let suppressMenuUntil = 0;
  function cancelHold() {
    clearTimeout(hold);
    hold = 0;
  }
  function cancelTap() {
    clearTimeout(pending?.timer);
    pending = undefined;
  }
  function center(): Pair {
    const [a, b] = [...pts.values()];
    return b ? [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] : a;
  }
  function distance() {
    const [a, b] = [...pts.values()];
    return b ? Math.max(1, Math.hypot(a[0] - b[0], a[1] - b[1])) : 0;
  }
  function reset() {
    cancelAnimationFrame(raf);
    raf = 0;
    zoom = c.zoom;
    start = center();
    anchor = c.at(...start);
    span = distance();
    initialAngle=c.angle;
    initialBearing=bearing();
  }
  el.onpointerdown = (e) => {
    cancelHold();
    if (e.button !== 0) return;
    held = false;
    double =
      !!pending &&
      pending.type === e.pointerType &&
      Math.hypot(pending.x - e.clientX, pending.y - e.clientY) <
        (e.pointerType === "touch" ? 32 : 10);
    cancelTap();
    el.setPointerCapture(e.pointerId);
    pts.set(e.pointerId, [e.clientX, e.clientY]);
    tap = pts.size === 1;
    reset();
    if (e.pointerType === "touch") {
      suppressMenuUntil = performance.now() + 1500;
      if (tap) {
        const apply = selection(e.clientX, e.clientY);
        hold = window.setTimeout(() => {
          tap = false;
          held = true;
          if (!dismiss()) apply();
        }, 440);
      }
    }
  };
  el.onpointermove = (e) => {
    if (!pts.has(e.pointerId)) {
      if (!pts.size && e.pointerType === "mouse") hover(e.clientX, e.clientY);
      return;
    }
    pts.set(e.pointerId, [e.clientX, e.clientY]);
    const [x, y] = center();
    if (held) return;
    if (
      tap &&
      Math.hypot(start[0] - x, start[1] - y) <
        (e.pointerType === "touch" ? 10 : 5)
    )
      return;
    cancelHold();
    tap = false;
    free();
    c.focus = [x, y];
    if (span)
      c.zoom = Math.min(9, Math.max(minZoom, zoom + Math.log2(distance() / span)));
    if (span && allowRotation) c.angle=initialAngle+bearing()-initialBearing;
    c.lock(anchor, x, y);
    draw();
  };
  el.onpointerup = el.onpointercancel = (e) => {
    if (!pts.delete(e.pointerId)) return;
    cancelHold();
    if (held) suppressMenuUntil = performance.now() + 650;
    held = false;
    if (tap && e.type === "pointerup" && !dismiss()) {
      const x = e.clientX,
        y = e.clientY;
      if (double) {
        free();
        c.focus = [x, y];
        scale(1, x, y);
      } else {
        // Resolve the hit now, before the vehicle advances during the tap window.
        const apply = selection(x, y);
        pending = {
          x,
          y,
          type: e.pointerType,
          timer: window.setTimeout(() => {
            pending = undefined;
            apply();
          }, 300),
        };
      }
    }
    tap = false;
    if (pts.size) reset();
  };
  el.oncontextmenu = (e) => {
    e.preventDefault();
    if (
      e.pointerType === "touch" ||
      (performance.now() < suppressMenuUntil && e.button !== 2)
    )
      return;
    tap = false;
    cancelTap();
    cancelHold();
    if (!dismiss()) selection(e.clientX, e.clientY)();
  };
  el.onpointerleave = () => hover(-100, -100);
  function scale(delta: number, x = innerWidth / 2, y = innerHeight / 2) {
    cancelTap();
    const point = c.at(x, y);
    if (!raf) zoom = c.zoom;
    zoom = Math.max(minZoom, Math.min(9, zoom + delta));
    cancelAnimationFrame(raf);
    function step() {
      c.zoom += (reducedMotion() ? 1 : 0.32) * (zoom - c.zoom);
      if (Math.abs(zoom - c.zoom) < 0.003) {
        c.zoom = zoom;
        raf = 0;
      } else raf = requestAnimationFrame(step);
      c.lock(point, x, y);
      draw();
    }
    raf = requestAnimationFrame(step);
  }
  el.onwheel = (e) => {
    e.preventDefault();
    if (pts.size) return;
    free();
    c.focus = [e.clientX, e.clientY];
    if (allowRotation && e.shiftKey) {
      const point=c.at(e.clientX,e.clientY);
      cancelTap();
      cancelAnimationFrame(raf);
      raf=0;
      c.angle-=Math.sign(e.deltaY || e.deltaX)*Math.PI/18;
      c.lock(point,e.clientX,e.clientY);
      draw();
      return;
    }
    scale(
      -Math.max(
        -1,
        Math.min(
          1,
          e.deltaY * (e.ctrlKey ? 0.015 : e.deltaMode ? 0.08 : 0.005),
        ),
      ),
      e.clientX,
      e.clientY,
    );
  };
  return {
    scale,
    cancelTap,
    stop() {
      cancelHold();
      cancelTap();
      cancelAnimationFrame(raf);
      raf = 0;
    },
  };
}
