import { direction, indexLanes, type RoadNode } from "./navigation/lanes";
let lanes: ReturnType<typeof indexLanes>;
export function prepareLanes(nodes: RoadNode[], junctions: number[][]) {
  lanes = indexLanes(nodes, junctions);
}
export const edges: Record<string, number> = {};
export interface Packet {
  position_cm: number[];
  rotation_xyzw?: number[];
  points_cm: number[][] | null;
  node_ids?: number[];
  speed_kmh: number;
  time_of_day_h?: number;
  road_speed_limit_kmh?: number;
}
// Use the first directed road segment, never the bearing to the destination.
// A snapped first node can be behind a car that is travelling correctly.
function facingBackwards(packet: Packet, active: boolean) {
  const {
    rotation_xyzw,
    points_cm: points,
    node_ids: ids,
    position_cm: pos,
  } = packet;
  if (!rotation_xyzw || !points?.length || !ids) return false;
  const [x, y] = points[0];
  for (let i = 1; i < points.length; i++) {
    const flags = edges[ids[i - 1] + ":" + ids[i]] ?? 0;
    if (direction(flags) !== "straight") return false;
    const dx = points[i][0] - x,
      dy = points[i][1] - y;
    const length = Math.hypot(dx, dy);
    if (length < 1200) continue;
    const t = Math.min(
      1,
      Math.max(0, ((pos[0] - x) * dx + (pos[1] - y) * dy) / (length * length)),
    );
    if (Math.hypot(pos[0] - x - t * dx, pos[1] - y - t * dy) > 2500)
      return false;
    const angle = Math.abs(
      angleDelta(heading(rotation_xyzw), Math.atan2(dy, dx)),
    );
    return angle > ((active ? 120 : 150) * Math.PI) / 180;
  }
  return false;
}

export function nextTurn(packet: Packet, reversing = false) {
  const { node_ids: ids, points_cm: points } = packet;
  if (!ids || !points || ids.length !== points.length) return;
  if (!points.length) return;
  if (facingBackwards(packet, reversing))
    return {
      side: "uturn" as const,
      label: "Turn around",
      distance: 0,
      offCourse: true,
    };
  let distance =
    Math.hypot(
      packet.position_cm[0] - points[0][0],
      packet.position_cm[1] - points[0][1],
    ) / 100;
  for (let i = 0; i < ids.length - 1; i++) {
    const flags = edges[ids[i] + ":" + ids[i + 1]] ?? 0;
    const side = direction(flags);
    if (side !== "straight")
      return {
        side,
        lanes: lanes?.get(ids[i]),
        distance,
        point: points[i],
        label:
          side === "uturn"
            ? "Turn around"
            : side === "left"
              ? "Turn left"
              : "Turn right",
      };
    const [x, y, z] = points[i],
      b = points[i + 1];
    distance += Math.hypot(x - b[0], y - b[1], z - b[2]) / 100;
  }
}
export function heading([x, y, z, w]: number[] = [0, 0, 0, 1]) {
  return Math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z));
}
export function angleDelta(a: number, b: number) {
  return Math.atan2(Math.sin(b - a), Math.cos(b - a));
}
interface Pose {
  x: number;
  y: number;
  yaw: number;
  at: number;
}
export function interpolate(a: Pose, b: Pose, t: number) {
  const f =
    b.at === a.at ? 1 : Math.max(0, Math.min(1, (t - a.at) / (b.at - a.at)));
  return {
    x: a.x + (b.x - a.x) * f,
    y: a.y + (b.y - a.y) * f,
    yaw: a.yaw + angleDelta(a.yaw, b.yaw) * f,
    at: t,
  };
}
// Retarget from the current rendered pose, never extrapolate past a received fix.
export function motion() {
  let from: Pose | undefined,
    to: Pose | undefined,
    received = 0,
    period = 260;
  function sample(now: number) {
    return from && to ? interpolate(from, to, now) : undefined;
  }
  function push(packet: Packet, now: number) {
    const [x, y] = packet.position_cm;
    const yaw = heading(packet.rotation_xyzw);
    const gap = now - received;
    const current = sample(now);
    received = now;
    if (
      !current ||
      gap > 1500 ||
      Math.hypot(x - current.x, y - current.y) > 12000
    ) {
      from = to = { x, y, yaw, at: now };
      return;
    }
    period = period * 0.65 + gap * 0.35;
    from = current;
    to = { x, y, yaw, at: now + Math.max(125, Math.min(620, period * 1.12)) };
  }
  return { push, sample };
}
