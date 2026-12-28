import { readFile } from "node:fs/promises";
import type { Plugin } from "vite";
import type { EntityProduction, Snapshot } from "./src/market/economy";

interface Item {
  cargo: { cargo_key: string };
  amount: number;
  max_amount: number;
}
interface Site {
  guid: string;
  name: string;
  location: string;
  InputInventory?: Record<string, Item>;
  OutputInventory?: Record<string, Item>;
  Deliveries?: Record<
    string,
    {
      id: number;
      sender_point: string;
      receiver_point: string;
      num_cargos: string;
      cargo_type: string;
      base_payment?: number;
    }
  >;
}

async function sampleProduction() {
  const url = process.env.MOTORTOWN_PRODUCTION_URL || "http://127.0.0.1:12784/cargo/production";
  try {
    const response = await fetch(url, {redirect: "error", signal: AbortSignal.timeout(2500)});
    if (!response.ok) return;
    const frame = await response.json() as {source: string; observedAt: number; sites: Record<string, EntityProduction>};
    const age = Date.now() / 1000 - frame.observedAt;
    if (frame.source === "dedicated-entity" && Number.isFinite(age) && age >= -2 && age <= 40 && frame.sites) return frame;
  } catch {
    // Official inventory remains available between production samples.
  }
}

async function sample(): Promise<Snapshot> {
  const key = process.env.MOTORTOWN_API_KEY;
  if (!key || !process.env.MOTORTOWN_API_URL)
    throw Error("Game API unconfigured");
  const [production, res] = await Promise.all([sampleProduction(), fetch(
    new URL("/delivery/sites", process.env.MOTORTOWN_API_URL),
    {
      headers: { "X-API-Key": key },
      redirect: "error",
      signal: AbortSignal.timeout(20000),
    },
  )]);
  if (!res.ok) throw Error("Game API unavailable");
  const reply = (await res.json()) as {
    succeeded: boolean;
    data: Record<string, Site>;
  };
  if (!reply.succeeded || !reply.data) throw Error("Invalid game response");
  const Points: Snapshot["Points"] = {};
  const Orders: Snapshot["Orders"] = [];
  const seen = new Set<number>();
  for (const site of Object.values(reply.data)) {
    const m = /X=([-+\d.eE]+)\s+Y=([-+\d.eE]+)/.exec(site.location);
    if (!m || !site.guid) continue;
    const id = site.guid.toLowerCase();
    const point: Snapshot["Points"][string] = {
      X: Number(m[1]),
      Y: Number(m[2]),
      Class: "",
      Name: site.name,
      Share: null,
      In: {},
      Out: {},
      InputCap: {},
      OutputCap: {},
      Production: null,
    };
    const entity = production?.sites[id.toUpperCase()];
    if (entity && Array.isArray(entity.configs) && Array.isArray(entity.statuses)) point.Entity = entity;
    Points[id] = point;
    for (const output of [false, true]) {
      const inventory = output ? site.OutputInventory : site.InputInventory;
      for (const item of Object.values(inventory ?? {})) {
        const key = item.cargo.cargo_key;
        if (!key || !Number.isFinite(item.amount)) continue;
        (output ? point.Out! : point.In!)[key] = item.amount;
        if (Number.isFinite(item.max_amount))
          (output ? point.OutputCap : point.InputCap)[key] = item.max_amount;
      }
    }
    for (const job of Object.values(site.Deliveries ?? {})) {
      if (seen.has(job.id)) continue;
      seen.add(job.id);
      const [available, total] = job.num_cargos.split("/").map(Number);
      const contract = Number.isSafeInteger(available) && Number.isSafeInteger(total) &&
        available >= 0 && total >= available
        ? { available, total, basePayment: Number.isFinite(job.base_payment) ? job.base_payment : undefined }
        : undefined;
      Orders.push({
        ID: job.id,
        From: job.sender_point.toLowerCase(),
        To: job.receiver_point.toLowerCase(),
        Key: job.cargo_type
          ? "Cargo type · " + job.cargo_type
          : "Unspecified cargo",
        Qty: available,
        Contract: contract,
        Distance: 0,
        Flags: 0,
      });
    }
  }
  return {
    timestamp: Date.now(),
    PointCount: Object.keys(Points).length,
    ProductionObservedAt: production?.observedAt,
    OrderCount: Orders.length,
    State: "ok",
    Points,
    Orders,
  };
}

export function dedicatedFeed(): Plugin {
  let cached: Snapshot | undefined;
  let pending: Promise<Snapshot> | undefined;
  return {
    name: "market-dedicated",
    apply: "serve",
    configureServer(server) {
      if (process.env.MOTORTOWN_API_URL) {
        server.middlewares.use(async (req, res, next) => {
          if (req.method === "GET" && req.url === "/") {
            res.writeHead(302, { Location: "/?market&dedicated" }).end();
            return;
          }
          if (req.method !== "GET" || req.url !== "/jeju.json") {
            next();
            return;
          }
          try {
            const map = await readFile(
              new URL("../internal/routing/maps/jeju.json", import.meta.url),
            );
            res.setHeader("Content-Type", "application/json");
            res.end(map);
          } catch {
            res.writeHead(500).end();
          }
        });
      }
      server.middlewares.use("/api/market/dedicated", async (req, res) => {
        res.setHeader("Cache-Control", "no-store");
        if (req.method !== "GET") {
          res.writeHead(405).end();
          return;
        }
        try {
          if (!cached || Date.now() - cached.timestamp >= 5000 ||
              (cached.ProductionObservedAt && Date.now() / 1000 - cached.ProductionObservedAt > 40)) {
            pending ??= sample().finally(() => {
              pending = undefined;
            });
            cached = await pending;
          }
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify(cached));
        } catch {
          res.writeHead(502).end("Game API unavailable");
        }
      });
    },
  };
}
