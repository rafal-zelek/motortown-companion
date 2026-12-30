import cargoBeds from "./cargoBeds.json" with { type: "json" };
import catalog from "./catalog.json" with { type: "json" };
import { cargoTypeOf, typeIds } from "./cargoChain.ts";

export type Bin = Record<string, number>;
interface RefSite {
  recipes: { a: Bin; b: Bin; sec: number }[];
}
const known = catalog.sites as unknown as Record<string, RefSite>;
const typePrefix = "Cargo type · ";
export function label(key: string) {
  if (key.startsWith(typePrefix)) {
    const type = key.slice(typePrefix.length);
    return !type || type === "None" ? "Unspecified cargo" : /cargo$/i.test(type) ? type : type + " cargo";
  }
  return (catalog.names as Record<string, string>)[key] ??
    key.replace(/_/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2");
}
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
export function entitySlots(entity: EntityProduction) {
  const statuses = new Map(entity.statuses.map((status) => [status.slot, status]));
  const configs = new Map(entity.configs.map((config) => [config.slot, config]));
  return [...new Set([...configs.keys(), ...statuses.keys()])].sort((a, b) => a - b).map((slot) => ({ slot, config: configs.get(slot), status: statuses.get(slot) }));
}
// EDeliveryCargoType values in game order, using the in-game cargo type names.
const cargoTypes = ["None", "Courier Package", "Box", "Pallet", "Final Product", "Sand", "Stone", "Coal", "Concrete", "Container", "Log", "Wood", "Garbage", "Furniture", "Food", "Military Supply"];
export interface RecipeItem {
  key: string;
  qty: number;
  name: string;
  /** Set when any cargo of this type will do. */
  type?: string;
}
export function recipeItems(items: Bin, types: Bin): RecipeItem[] {
  return [
    ...Object.entries(items).map(([key, qty]) => ({ key, qty, name: label(key) })),
    ...Object.entries(types).map(([type, qty]) => {
      const key = typePrefix + (cargoTypes[Number(type)] ?? type);
      return { key, qty, type, name: label(key) };
    }),
  ];
}

// The catalogue writes "any pallet" as _TLargePackage; the game sends type numbers.
export const namedCargo = (bin: Bin): Bin =>
  Object.fromEntries(Object.entries(bin).filter(([key]) => !key.startsWith("_T")));
export const typedCargo = (bin: Bin): Bin =>
  Object.fromEntries(
    Object.entries(bin)
      .filter(([key]) => key.startsWith("_T"))
      .map(([key, qty]) => [String(typeIds.indexOf(key.slice(2))), qty]),
  );

/** Without the server mod there are no live recipes. Use the ones the game ships with. */
export function withRecipes(frame: Snapshot): Snapshot {
  if (Object.values(frame.Points).some((point) => point.Entity)) return frame;
  const Points = Object.fromEntries(
    Object.entries(frame.Points).map(([id, point]) => {
      const recipes = known[id]?.recipes;
      if (!recipes?.length) return [id, point];
      const configs = recipes.map((r, i) => ({ slot: i + 1, seconds: r.sec, inputs: namedCargo(r.a), inputTypes: typedCargo(r.a), outputs: namedCargo(r.b), outputTypes: typedCargo(r.b) }));
      return [id, { ...point, Entity: { configs, statuses: [] } }];
    }),
  );
  return { ...frame, Points, catalogRecipes: true };
}
export interface Point {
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
  /** Recipes were filled in from the game catalogue because the server reports none. */
  catalogRecipes?: boolean;
  Points: Record<string, Point>;
  Orders: Order[];
}
export interface Order {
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
}

/** How many units of an item are at a site. Undefined means the server does not say. */
export function stockOf(bin: Bin | null | undefined, item: RecipeItem) {
  if (item.type === undefined) return bin?.[item.key];
  const matching = Object.entries(bin ?? {}).filter(([key]) => cargoTypeOf(key) === typeIds[Number(item.type)]);
  return matching.length ? matching.reduce((sum, [, qty]) => sum + qty, 0) : undefined;
}

const bedNames: Record<string, string> = { DryBulk: "Dry bulk", ConcreteMixer: "Concrete mixer", LiveFishTanker: "Live fish tanker" };
/** Trailer and body types that take this cargo. */
export function trailersFor(key: string | undefined) {
  const beds = key && (cargoBeds as Record<string, string[]>)[key.toLowerCase()];
  return (beds || []).map((bed) => bedNames[bed] ?? bed);
}
export const trailerTypes = [...new Set(Object.keys(cargoBeds).flatMap(trailersFor))].sort();
