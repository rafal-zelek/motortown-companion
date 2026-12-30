import { createHmac, randomBytes, scryptSync } from "node:crypto";
import { shared } from "./shared.ts";
import type { Driver, DriverFrame } from "./types.ts";

interface Player {
  name: string;
  character_guid?: string;
  unique_id?: string;
  location: string;
  vehicle?: {name?: string};
}

/** Public ids for players without a character id. A Steam ID can be guessed, so a plain hash would reveal it. */
export function anonymousIds(apiKey: string | undefined) {
  // The ids are public: scrypt keeps them from being a cheap test for guesses of the API key.
  const secret = apiKey ? scryptSync(apiKey, "motortown-companion player id", 32) : randomBytes(32);
  return (player: string) => createHmac("sha256", secret).update(player).digest("hex").slice(0, 24);
}
const anonymousId = anonymousIds(process.env.MOTORTOWN_API_KEY);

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
      anonymousId(String(p.unique_id || p.name));
    drivers.push({id:"player:" + id, kind:"player", name:p.name, x:Number(coords[1]), y:Number(coords[2]), vehicle:p.vehicle?.name});
  }
  return {observedAt: Date.now()/1000, coverage:"players", drivers};
}

interface Company {
  guid: string;
  name?: string;
  owner?: string;
  players?: unknown[];
  vehicles?: {vehicle_id: string; vehicle_name?: string}[];
}

async function companyDrivers(frame: DriverFrame): Promise<DriverFrame> {
  const people = frame.drivers.filter(d => d.kind === "player");
  // The exporter uses actor names for traffic and positive vehicle IDs for registered vehicles.
  const candidates = frame.drivers.filter(d => d.kind === "ai" && /^ai:(?:[A-F0-9]{32}:)?[1-9]\d*$/.test(d.id));
  if (!candidates.length) return {...frame, drivers:people, coverage:"all"};
  try {
    const response = await fetch(new URL("/company/list", process.env.MOTORTOWN_API_URL), {
      headers: {"X-API-Key": process.env.MOTORTOWN_API_KEY ?? ""},
      redirect: "error", signal: AbortSignal.timeout(4500),
    });
    if (!response.ok) throw Error("Company roster unavailable");
    // Match int64 vehicle identifiers without converting them through a JS float.
    const reply = JSON.parse(await response.text(), (key, value, context?: {source?:string}) =>
      key === "vehicle_id" && typeof value === "number" ? context?.source : value
    ) as {succeeded:boolean; data:{companies:Company[]}};
    if (!reply.succeeded || !Array.isArray(reply.data?.companies)) throw Error("Invalid company roster");
    type FleetEntry = { id: string; company: string; vehicle?: string };
    const fleet = new Map<string, FleetEntry>();
    const legacy = new Map<string, FleetEntry | null>();
    for (const company of reply.data.companies) {
      if (!company.owner?.trim() && !company.players?.length) continue;
      const guid = company.guid.replaceAll("-", "").toUpperCase();
      if (!/^[A-F0-9]{32}$/.test(guid)) continue;
      for (const vehicle of company.vehicles ?? []) {
        const id = `ai:${guid}:${vehicle.vehicle_id}`;
        const entry = {id, company: company.name || "Company", vehicle: vehicle.vehicle_name};
        fleet.set(id, entry);
        const oldId = "ai:" + vehicle.vehicle_id;
        legacy.set(oldId, legacy.has(oldId) ? null : entry);
      }
    }
    const ai = candidates.flatMap(d => {
      const entry = fleet.get(d.id) ?? legacy.get(d.id);
      return entry ? [{...d, id: entry.id, name: entry.company, vehicle: entry.vehicle || d.vehicle}] : [];
    });
    return {...frame, drivers:[...people, ...ai], coverage:"all"};
  } catch {
    return {...frame, drivers:people, coverage:"players"};
  }
}

function freshCargoFrame(frame: DriverFrame) {
  const age = Date.now()/1000 - frame.observedAt;
  return age >= -2 && age < 20;
}

async function sampleDrivers(): Promise<DriverFrame> {
  const origin = process.env.MOTORTOWN_PRODUCTION_URL;
  if (!origin) return officialPlayers();
  try {
    const response = await fetch(new URL("/cargo/drivers", origin), {redirect:"error", signal:AbortSignal.timeout(3000)});
    if (response.ok) {
      const frame = await response.json() as DriverFrame;
      if (freshCargoFrame(frame) && Array.isArray(frame.drivers)) {
        const roster = await companyDrivers(frame);
        if (freshCargoFrame(roster)) return roster;
      }
    }
  } catch {
    // When the exporter is offline, the game's player list still supplies live positions.
  }
  return officialPlayers();
}

export function driverFeed() {
  let last: DriverFrame | undefined;
  async function sample() {
    const frame = await sampleDrivers();
    if (frame.coverage === "players" && last) {
      const elapsed = frame.observedAt - last.observedAt;
      const previous = new Map(last.drivers.map(d=>[d.id,d]));
      for (const d of frame.drivers) {
        const before = previous.get(d.id);
        if (d.heading !== undefined || d.speedKmh !== undefined || !before || elapsed < 1 || elapsed > 10 || before.vehicle !== d.vehicle) continue;
        const dx = d.x-before.x, dy = d.y-before.y;
        const distance = Math.hypot(dx,dy);
        const kmh = distance * 0.036 / elapsed;
        if (kmh > 350) continue; // Teleports do not establish a driving direction.
        d.speedKmh = kmh;
        if (distance > 50) d.heading = Math.atan2(dy,dx)*180/Math.PI;
      }
    }
    return last = frame;
  }
  return shared(sample, (frame, age) => age < 2000 && freshCargoFrame(frame));
}
