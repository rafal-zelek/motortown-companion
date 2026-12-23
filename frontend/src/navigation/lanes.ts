import { turnFlags } from "../game-profile";

export type Direction = "left" | "right" | "uturn" | "straight";
export interface Lane {
  directions: Direction[];
  selected: boolean;
}
export interface RoadNode {
  id: number;
  xyz: number[];
  speed: number;
  edges: number[][];
}
export function direction(flags: number): Direction {
  if (flags & turnFlags.uTurn) return "uturn";
  if (flags & turnFlags.left) return "left";
  if (flags & turnFlags.right) return "right";
  return "straight";
}

// Rows are [node ID, junction ID, signed lane] from the same Jeju graph.
// Adjacent approaches can share a junction ID. Require parallel incoming
// headings and a plausible lateral offset before pairing two lanes.
export function indexLanes(nodes: RoadNode[], junctions: number[][]) {
  const incoming = new Map<number, number[]>();
  for (const n of nodes)
    for (const [to, , , flags] of n.edges) {
      if (flags & (4 | turnFlags.uTurn)) continue;
      const list = incoming.get(to) ?? [];
      list.push(n.id);
      incoming.set(to, list);
    }
  function heading(id: number) {
    let current = id;
    const [x, y] = nodes[id].xyz;
    for (let i = 0; i < 8; i++) {
      const prev = incoming.get(current);
      if (prev?.length !== 1) return;
      current = prev[0];
      const [a, b] = nodes[current].xyz;
      const d = Math.hypot(x - a, y - b);
      if (d >= 250) return [(x - a) / d, (y - b) / d];
    }
  }
  const groups = new Map<number, number[][]>();
  for (const row of junctions) {
    const list = groups.get(row[1]) ?? [];
    list.push(row);
    groups.set(row[1], list);
  }
  const lanes = new Map<number, Lane[]>();
  for (const [id, cross, lane] of junctions) {
    const n = nodes[id];
    if (!n?.edges.some((e) => direction(e[3]) !== "straight")) continue;
    const axis = heading(id);
    if (!axis) continue;
    const [u, v] = axis;
    const candidates = [];
    for (const [j, , other] of groups.get(cross)!) {
      if (lane * other <= 0 || other === lane || !nodes[j]) continue;
      const [x, y, z] = nodes[j].xyz;
      const dx = x - n.xyz[0],
        dy = y - n.xyz[1];
      const side = u * dy - v * dx,
        along = u * dx + v * dy;
      if (
        Math.abs(z - n.xyz[2]) > 200 ||
        Math.abs(side) < 200 ||
        Math.abs(side) > 650 ||
        Math.abs(along) > 350
      )
        continue;
      const b = heading(j);
      if (!b || u * b[0] + v * b[1] < 0.94) continue;
      candidates.push({ j, side, gap: Math.abs(along) });
    }
    candidates.sort((a, b) => a.gap - b.gap);
    const peer = candidates[0];
    if (!peer || (candidates[1] && candidates[1].gap - peer.gap < 10)) continue;
    const ids = peer.side > 0 ? [id, peer.j] : [peer.j, id];
    lanes.set(
      id,
      ids.map((j) => ({
        selected: j === id,
        directions: [...new Set(nodes[j].edges.map((e) => direction(e[3])))],
      })),
    );
  }
  return lanes;
}
