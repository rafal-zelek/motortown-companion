import type { DeliveryLedger, EntityProduction, Snapshot } from "./types.ts";

interface Item {
  cargo: { cargo_key: string; payment_per1km?: number };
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
  const url = process.env.MOTORTOWN_PRODUCTION_URL;
  if (!url) return;
  try {
    const response = await fetch(url, {redirect: "error", signal: AbortSignal.timeout(6500)});
    if (!response.ok) return;
    const frame = await response.json() as {source: string; observedAt: number; sites: Record<string, EntityProduction>};
    const age = Date.now() / 1000 - frame.observedAt;
    if (frame.source === "dedicated-entity" && Number.isFinite(age) && age >= -2 && age <= 40 && frame.sites) return frame;
  } catch {
    // Official inventory remains available between production samples.
  }
}

interface Shipping extends DeliveryLedger {
  orders: Record<string, { from: string; to: string; cargo: string; distanceCm: number; climbCm?: number; companyAiLoaded?: true }>;
}

async function sampleShipping(): Promise<Shipping | undefined> {
  const origin = process.env.MOTORTOWN_PRODUCTION_URL;
  if (!origin) return;
  try {
    const response = await fetch(new URL("/cargo/shipping", origin), {
      redirect: "error", signal: AbortSignal.timeout(6500),
    });
    if (!response.ok) return;
    const frame = await response.json() as Shipping;
    const age = Date.now() / 1000 - frame.observedAt;
    if (age >= -2 && age <= 40 && frame.orders && Array.isArray(frame.receipts)) return frame;
  } catch {
    // Official orders remain available if the game exporter is offline.
  }
}

function fresh<T extends { observedAt: number }>(frame?: T) {
  if (!frame) return undefined;
  const age = Date.now() / 1000 - frame.observedAt;
  return age >= -2 && age <= 40 ? frame : undefined;
}

// Retain a supplemental frame only inside the same freshness window as the exporter.
function recent<T extends { observedAt: number }>(load: () => Promise<T | undefined>) {
  let previous: T | undefined;
  return async () => {
    previous = fresh(await load() ?? previous);
    return previous;
  };
}
const currentProduction = recent(sampleProduction);
const currentShipping = recent(sampleShipping);

async function sample(): Promise<Snapshot> {
  const key = process.env.MOTORTOWN_API_KEY;
  if (!key || !process.env.MOTORTOWN_API_URL)
    throw Error("Game API unconfigured");
  const [productionSample, shippingSample, res] = await Promise.all([currentProduction(), currentShipping(), fetch(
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
  const production = fresh(productionSample);
  const shipping = fresh(shippingSample);
  const Points: Snapshot["Points"] = {};
  const Orders: Snapshot["Orders"] = [];
  const seen = new Set<number>();
  const sitesByGuid = new Map(Object.values(reply.data).map(site => [site.guid.toLowerCase(), site]));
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
      const from = job.sender_point.toLowerCase(), to = job.receiver_point.toLowerCase();
      const entry = shipping?.orders[job.id];
      const detail = entry?.from === from && entry.to === to ? entry : undefined;
      const sku = detail?.cargo && detail.cargo !== "None" ? detail.cargo : undefined;
      const tariff = sku ? Object.values(sitesByGuid.get(from)?.OutputInventory ?? {})
        .find(item => item.cargo.cargo_key === sku)?.cargo.payment_per1km : undefined;
      Orders.push({
        ID: job.id,
        From: from,
        To: to,
        Key: job.cargo_type
          ? "Cargo type · " + job.cargo_type
          : "Unspecified cargo",
        Qty: available,
        Contract: contract,
        CargoKey: sku,
        companyAiLoaded: detail?.companyAiLoaded === true && sku ? true : undefined,
        TariffPerKm: Number.isFinite(tariff) ? tariff : undefined,
        ClimbCm: detail?.climbCm !== undefined && Number.isFinite(detail.climbCm) && detail.climbCm >= 0 ? detail.climbCm : undefined,
        Distance: detail && detail.distanceCm > 0 ? detail.distanceCm : 0,
        Flags: 0,
      });
    }
  }
  return {
    timestamp: Date.now(),
    PointCount: Object.keys(Points).length,
    ProductionObservedAt: production?.observedAt,
    Ledger: shipping && {companyCount: shipping.companyCount, companies: shipping.companies,
      receipts: shipping.receipts, playerRewards: shipping.playerRewards, observedAt: shipping.observedAt},
    OrderCount: Orders.length,
    State: "ok",
    Points,
    Orders,
  };
}

export function dedicatedFeed() {
  let cached: Snapshot | undefined;
  let pending: Promise<Snapshot> | undefined;
  async function currentSnapshot() {
    if (cached && Date.now() - cached.timestamp < 5000 &&
        (!cached.ProductionObservedAt || Date.now()/1000 - cached.ProductionObservedAt <= 40) &&
        (!cached.Ledger || Date.now()/1000 - cached.Ledger.observedAt <= 40)) return cached;
    pending ??= sample().then(frame => cached = frame).finally(() => { pending = undefined; });
    return pending;
  }
  return currentSnapshot;
}
