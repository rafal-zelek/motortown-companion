import {companyRoadAccess} from "./companyRoads";
import cargoBeds from "./cargoBeds.json";
import { cargoAllowlist } from "./cargoChain";
import catalog from "./catalog.json";
type Bin = Record<string, number>;
interface RefSite {
  name: string;
  inputs: Bin;
  outputs: Bin;
  recipes: { a: Bin; b: Bin; sec: number }[];
}
const known = catalog.sites as unknown as Record<string, RefSite>;
export const label = (key: string) =>
  (catalog.names as Record<string, string>)[key] ?? key;
export interface EntityConfig {
  slot: number;
  speedMultiplier?: number;
  seconds: number;
  inputs: Bin;
  inputTypes: Bin;
  outputs: Bin;
  outputTypes: Bin;
}
export interface EntityStatus {
  slot: number;
  progress: number;
  speed: number;
  flags: number;
}
export interface EntityProduction {
  tightSpace?: boolean;
  configs: EntityConfig[];
  statuses: EntityStatus[];
}
// EDeliveryCargoType values in game order, using the in-game cargo type names.
const cargoTypes = ["None","Courier Package","Box","Pallet","Final Product","Sand","Stone","Coal","Concrete","Container","Log","Wood","Garbage","Furniture","Food","Military Supply"];
export function recipeItems(items: Bin, types: Bin) {
  return [
    ...Object.entries(items).map(([key, qty]) => ({key, qty, name: label(key)})),
    ...Object.entries(types).map(([key, qty]) => ({key: "Cargo type · " + (cargoTypes[Number(key)] ?? key), qty, name: "Cargo type · " + (cargoTypes[Number(key)] ?? key)})),
  ];
}
export function entitySlots(entity: EntityProduction) {
  const statuses = new Map(entity.statuses.map(status => [status.slot, status]));
  const configs = new Map(entity.configs.map(config => [config.slot, config]));
  return [...new Set([...configs.keys(), ...statuses.keys()])].sort((a,b) => a-b).map(slot => ({
    slot, config: configs.get(slot), status: statuses.get(slot),
  }));
}
export function processReadings(entity?: EntityProduction) {
  if (!entity) return [];
  return entitySlots(entity).map(slot => {
    const {config,status} = slot;
    const items = (out:boolean) => config ? recipeItems(out ? config.outputs : config.inputs,
      out ? config.outputTypes : config.inputTypes).map(i => i.qty + " × " + i.name.replace(/^Cargo type · /,"")).join(" + ") : "";
    const ingredient = items(false), product = items(true);
    const progress = status?.progress;
    const percent = progress !== undefined && Number.isFinite(progress) && progress >= 0 && progress <= 1
      ? Math.round(progress * 100) : undefined;
    const baseCycles = config && config.seconds > 0 ? 3600 / config.seconds : undefined;
    const baseOutput = config && baseCycles ? recipeItems(config.outputs,config.outputTypes)
      .map(item => Number((item.qty * baseCycles).toFixed(1)) + " " + item.name + "/h").join(" + ") : "";
    return {...slot, ingredient, product, baseCycles, baseOutput, recipe: config ? (ingredient || "∅") + " → " + (product || "∅") : "No recipe",
      percent};
  }).sort((a,b) => (b.status?.progress ?? -1) - (a.status?.progress ?? -1) || a.slot - b.slot);
}
export function slotReading(status: EntityStatus) {
  return "Progress " + Number(status.progress.toFixed(3)) + " · " + Number(status.speed.toFixed(3)) + "×";
}
interface Point {
  X: number;
  Y: number;
  Class: string;
  Name?: string;
  Share: string[] | null;
  In: Bin | null;
  Out: Bin | null;
  InputCap: Bin;
  OutputCap: Bin;
  Production: number[] | null;
  Entity?: EntityProduction;
}
export interface DeliveryLedger {
  playerRewards?: { at: number; amounts: number[] }[];
  companyCount: number | null;
  companies: Record<string, string>;
  receipts: { company: string; sequence: string; paid: number }[];
  observedAt: number;
}
export interface Snapshot {
  Ledger?: DeliveryLedger;
  timestamp: number;
  State: string;
  OrderCount: number;
  PointCount: number;
  ProductionObservedAt?: number;
  Points: Record<string, Point>;
  Orders: {
    ID: number;
    Key: string;
    From: string;
    To: string;
    Qty: number;
    Contract?: { available: number; total: number; basePayment?: number };
    CargoKey?: string;
    companyAiLoaded?: true;
    ClimbCm?: number;
    TariffPerKm?: number;
    Weight?: number;
    Distance: number;
    Flags: number;
  }[];
}
export function pickupStock(point: Point | undefined, sku?: string) {
  return sku ? point?.Out?.[sku] : undefined;
}
export interface Node {
  id: string;
  name: string;
  x: number;
  y: number;
  ref?: RefSite;
  raw: Point;
  hub: string;
}
const credits = new Intl.NumberFormat("en-GB");
export function baseQuote(min?:number, max = min) {
  if (min === undefined || max === undefined) return "Base unavailable";
  return (min === max ? credits.format(min) : credits.format(min)+"–"+credits.format(max)) + " cr base";
}
const requiredBeds: Record<string,string[]> = cargoBeds;
export function aiLabel(from:string,to:string,key:string,observed?:boolean) {
  const access = companyRoadAccess(from,to);
  const road = {connected:"AI road ✓",blocked:"AI road blocked",disconnected:"No AI round trip",unmapped:"AI road unmapped"}[access];
  const bed = requiredBeds[key.toLowerCase()]?.join("/");
  return road+(bed ? " · "+bed : "")+(observed ? " · AI pickup observed" : "");
}
export interface Flow {
  companyAiLoaded?: true;
  minBase?: number;
  maxBase?: number;
  missingBase?: boolean;
  id: string;
  from: Node;
  to: Node;
  key: string;
  qty: number;
  n: number;
  km: number;
  weightKg: number;
  weightKnown: boolean;
  pickupStock?: number;
}
export interface Balance {
  site: Node;
  key: string;
  qty: number;
  cap: number;
  output: boolean;
  gap: number;
}
export function orderFlowId(o: Snapshot["Orders"][number]) {
  return [o.From, o.To, o.CargoKey || o.Key].join("/");
}

function namedRecipeCargo(point: Point, key: string, side: "inputs" | "outputs") {
  return point.Entity?.configs.some(config => config[side][key] > 0) ?? false;
}

export function network(s: Snapshot, useReference = true) {
  const allowed = useReference ? undefined : cargoAllowlist(s.Points);
  const nodes = new Map<string, Node>(),
    flows = new Map<string, Flow>(),
    balances: Balance[] = [];
  for (const [id, p] of Object.entries(s.Points)) {
    const ref = useReference ? known[id] : undefined;
    const site = {
      id,
      ref,
      name:
        p.Name ?? ref?.name ??
        p.Class.replace(/_C$/, "")
          .replace(/_DeliveryPoint/, " Depot")
          .replace(/^Store_/, "")
          .replace(/([a-z])([A-Z])/g, "$1 $2") +
          " · " +
          id.slice(0, 4),
      x: p.X,
      y: p.Y,
      raw: p,
      hub: p.Share?.length === 1 && s.Points[p.Share[0]] ? p.Share[0] : id,
    };
    nodes.set(id, site);
    for (const output of [false, true])
      for (const [key, qty] of Object.entries((output ? p.Out : p.In) ?? {})) {
        const cap = output
          ? p.OutputCap[key] || ref?.outputs[key]
          : p.InputCap[key] || ref?.inputs[key];
        if (cap && cap > 0)
          balances.push({
            site,
            key,
            qty,
            cap,
            output,
            gap: output ? qty - Math.floor(cap / 2) : Math.ceil(cap / 2) - qty,
          });
      }
  }
  let ignored = 0;
  for (const o of s.Orders) {
    const from = nodes.get(o.From),
      to = nodes.get(o.To);
    if (!from || !to || !o.Key || o.Qty <= 0) {
      ignored++;
      continue;
    }
    const key = o.CargoKey || o.Key;
    if (!useReference && (!s.ProductionObservedAt || !o.CargoKey || !allowed?.allows(o.From,o.To,o.CargoKey) ||
        !((pickupStock(from.raw, o.CargoKey) ?? 0) > 0) ||
        !namedRecipeCargo(from.raw, o.CargoKey, "outputs") ||
        !namedRecipeCargo(to.raw, o.CargoKey, "inputs"))) {
      ignored++;
      continue;
    }
    const id = orderFlowId(o);
    const flow: Flow = flows.get(id) ?? {
      id,
      key,
      from,
      to,
      n: 0,
      qty: 0,
      km: o.Distance / 100000,
      weightKg: 0,
      weightKnown: false,
      pickupStock: pickupStock(from.raw, o.CargoKey),
    };
    const quote = o.Contract?.basePayment;
    if (quote !== undefined && Number.isFinite(quote)) {
      flow.minBase = Math.min(flow.minBase ?? quote, quote);
      flow.maxBase = Math.max(flow.maxBase ?? quote, quote);
    } else flow.missingBase = true;
    if (o.companyAiLoaded) flow.companyAiLoaded = true;
    flow.qty += o.Qty;
    flow.n++;
    if ((o.Weight ?? 0) > 0) {
      flow.weightKg += o.Weight ?? 0;
      flow.weightKnown = true;
    }
    flows.set(id, flow);
  }
  const links = [...flows.values()].sort((a, b) => b.n - a.n || a.km - b.km);
  const hubs = new Map<string, number>();
  for (const l of links)
    for (const d of [l.from.hub, l.to.hub]) hubs.set(d, (hubs.get(d) || 0) + 1);
  return {
    nodes,
    links,
    balances: balances.sort(
      (a, b) => b.gap / b.cap - a.gap / a.cap || b.gap - a.gap,
    ),
    allowed,
    ignored,
    hubs,
  };
}
