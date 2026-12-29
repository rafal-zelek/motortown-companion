import { createHash } from "node:crypto";
import type { Snapshot, DriverFrame } from "./types.ts";

type Feature = "official" | "production" | "shipping" | "players" | "companyFleet";
type Reading = {available: boolean; observedAt: number | null};

export function serverKey() {
  const identity = process.env.MOTORTOWN_SERVER_ID || process.env.MOTORTOWN_API_URL || "local";
  return createHash("sha256").update(identity).digest("hex").slice(0, 16);
}

const configuredId = process.env.MOTORTOWN_SERVER_ID;
export const publicServerId = configuredId && /^[!-~][ -~]*$/.test(configuredId) && configuredId.trim() === configuredId
  ? configuredId : serverKey();

export class FeedStatus {
  private readings = new Map<Feature, Reading>();
  private mark(name: Feature, at?: number) {
    this.readings.set(name, {available: at !== undefined, observedAt: at ?? this.readings.get(name)?.observedAt ?? null});
  }
  market(frame?: Snapshot) {
    this.mark("official", frame && frame.timestamp / 1000);
    this.mark("production", frame?.ProductionObservedAt);
    this.mark("shipping", frame?.Ledger?.observedAt);
  }
  drivers(frame?: DriverFrame) {
    this.mark("players", frame?.observedAt);
    this.mark("companyFleet", frame?.coverage === "all" ? frame.observedAt : undefined);
  }
  read(historyAt: number | null) {
    const limits = {official: 65, production: 40, shipping: 40, players: 65, companyFleet: 20};
    const capabilities: Record<string, Reading> = {};
    let observedAt = historyAt;
    for (const [name, seconds] of Object.entries(limits)) {
      const reading = this.readings.get(name as Feature);
      const at = reading?.observedAt ?? null;
      const age = at === null ? Infinity : Date.now() / 1000 - at;
      capabilities[name] = {observedAt: at, available: Boolean(reading?.available && age >= -2 && (name === "companyFleet" ? age < seconds : age <= seconds))};
      if (at !== null) observedAt = Math.max(observedAt ?? at, at);
    }
    capabilities.history = {available: true, observedAt: historyAt};
    return {protocolVersion: 1, serverId: publicServerId, observedAt, capabilities};
  }
}
