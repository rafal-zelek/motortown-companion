import { createHash } from "node:crypto";
import type { Driver, DriverFrame } from "./src/market/drivers";

interface Player {
  name: string;
  character_guid?: string;
  unique_id?: string;
  location: string;
  vehicle?: {name?: string};
}

async function officialPlayers(): Promise<DriverFrame> {
  const response = await fetch(new URL("/player/list", process.env.MOTORTOWN_API_URL), {
    headers: {"X-API-Key": process.env.MOTORTOWN_API_KEY ?? ""},
    redirect: "error", signal: AbortSignal.timeout(4500),
  });
  if (!response.ok) throw Error("Player feed unavailable");
  const reply = await response.json() as {succeeded: boolean; data: Record<string, Player>};
  if (!reply.succeeded || !reply.data) throw Error("Invalid player feed");
  const drivers: Driver[] = [];
  for (const p of Object.values(reply.data)) {
    const coords = /X=([-+\d.eE]+)\s+Y=([-+\d.eE]+)/.exec(p.location);
    if (!coords || ![Number(coords[1]), Number(coords[2])].every(Number.isFinite)) continue;
    const id = p.character_guid?.replaceAll("-", "").toUpperCase() ||
      createHash("sha256").update(String(p.unique_id || p.name)).digest("hex").slice(0,24);
    drivers.push({id:"player:" + id, kind:"player", name:p.name, x:Number(coords[1]), y:Number(coords[2]), vehicle:p.vehicle?.name});
  }
  return {observedAt: Date.now()/1000, coverage:"players", drivers};
}

async function sampleDrivers(): Promise<DriverFrame> {
  const origin = process.env.MOTORTOWN_PRODUCTION_URL || "http://127.0.0.1:12784";
  try {
    const response = await fetch(new URL("/cargo/drivers", origin), {redirect:"error", signal:AbortSignal.timeout(3000)});
    if (response.ok) {
      const frame = await response.json() as DriverFrame;
      const age = Date.now()/1000 - frame.observedAt;
      if (age >= -2 && age < 20 && Array.isArray(frame.drivers)) return {...frame, coverage:"all"};
    }
  } catch {
    // When the exporter is offline, the game's player list still supplies live positions.
  }
  return officialPlayers();
}

export function driverFeed() {
  let cached: DriverFrame | undefined;
  let sampledAt = 0;
  let pending: Promise<DriverFrame> | undefined;
  return async () => {
    if (cached && Date.now() - sampledAt < 2000) return cached;
    pending ??= sampleDrivers().then(frame => {
      if (frame.coverage === "players" && cached) {
        const elapsed = frame.observedAt - cached.observedAt;
        const previous = new Map(cached.drivers.map(d=>[d.id,d]));
        for (const d of frame.drivers) {
          const last = previous.get(d.id);
          if (!last || elapsed < 1 || elapsed > 10 || last.vehicle !== d.vehicle) continue;
          const dx = d.x-last.x, dy = d.y-last.y;
          const distance = Math.hypot(dx,dy);
          const kmh = distance * 0.036 / elapsed;
          if (kmh > 350) continue; // Teleports do not establish a driving direction.
          d.speedKmh = kmh;
          if (distance > 50) d.heading = Math.atan2(dy,dx)*180/Math.PI;
        }
      }
      cached = frame;
      sampledAt = Date.now();
      return frame;
    }).finally(() => { pending = undefined; });
    return pending;
  };
}
