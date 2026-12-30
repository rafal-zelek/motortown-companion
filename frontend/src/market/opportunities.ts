import { cargoAllowlist } from "./cargoChain.ts";
import { entitySlots, recipeItems, stockOf, type EntityConfig, type EntityStatus, type Point, type Snapshot } from "./economy.ts";
import { list, units } from "./format.ts";

export interface Shortage {
  key: string;
  type?: string;
  name: string;
  have: number;
  need: number;
}
export interface FullStore {
  key: string;
  name: string;
  have: number;
  cap: number;
  /** Units that must leave before the next batch fits. */
  clear: number;
}
export interface RecipeHealth {
  slot: number;
  config: EntityConfig;
  status?: EntityStatus;
  /** Progress of the current batch, 0 to 100. */
  percent?: number;
  missing: Shortage[];
  full: FullStore[];
  /** low: a batch is running, but the next one cannot start. */
  state: "working" | "low" | "blocked";
}
export type SiteState = "stopped" | "slowed" | "working" | "store";
export interface SiteHealth {
  state: SiteState;
  recipes: RecipeHealth[];
}

/** What keeps a site from working. Stock the server does not report never counts as a shortage. */
export function siteHealth(point: Point): SiteHealth {
  const recipes = !point.Entity ? [] : entitySlots(point.Entity).flatMap(({ slot, config, status }): RecipeHealth[] => {
    if (!config) return [];
    const missing = recipeItems(config.inputs, config.inputTypes).flatMap((item) => {
      const have = stockOf(point.In, item);
      return have !== undefined && have < item.qty ? [{ key: item.key, type: item.type, name: item.name, have, need: item.qty }] : [];
    });
    const full = recipeItems(config.outputs, {}).flatMap((item) => {
      const have = point.Out?.[item.key], cap = point.OutputCap[item.key];
      return have !== undefined && cap !== undefined && cap > 0 && cap - have < item.qty ? [{ key: item.key, name: item.name, have, cap, clear: item.qty - (cap - have) }] : [];
    });
    const progress = status?.progress;
    const known = progress !== undefined && progress >= 0 && progress <= 1;
    const running = known && progress > 0;
    return [{ slot, config, status, missing, full, percent: known ? Math.round(progress * 100) : undefined, state: missing.length || full.length ? (running ? "low" : "blocked") : "working" }];
  });
  const state = !recipes.length ? "store"
    : recipes.every((r) => r.state === "blocked") ? "stopped"
      : recipes.some((r) => r.state !== "working") ? "slowed" : "working";
  return { state, recipes };
}

export const stateNames: Record<SiteState, string> = { stopped: "Stopped", slowed: "Slowed", working: "Working", store: "Storage" };

/** One plain sentence about the recipes that cannot run. */
export function healthSentence({ state, recipes }: SiteHealth) {
  if (state === "store") return "This site only stores or receives cargo.";
  if (state === "working") return "Nothing is missing.";
  // The recipe that needs the least is the quickest way back to work.
  const blocked = recipes.filter((r) => r.state !== "working").sort((a, b) => a.missing.length + a.full.length - b.missing.length - b.full.length);
  const { missing, full } = blocked[0];
  const parts = [
    missing.length ? "needs " + list(missing.map((m) => m.need - m.have + " more " + m.name)) : "",
    full.length ? "has no room for " + list(full.map((f) => f.name)) : "",
  ].filter(Boolean);
  const others = blocked.length - 1;
  return (state === "stopped" ? "It " : "One recipe ") + parts.join(" and ") + (others ? `. ${others} more ${others === 1 ? "recipe is" : "recipes are"} held up too.` : ".");
}

/** Sites that make a missing cargo and may deliver it here, closest first. */
export function makersOf(frame: Snapshot, to: string, need: { key: string; type?: string }) {
  const allowed = cargoAllowlist(frame.Points), here = frame.Points[to];
  return Object.entries(frame.Points)
    .filter(([id, point]) => id !== to && (need.type === undefined
      ? point.Entity?.configs.some((c) => c.outputs[need.key] > 0) && allowed.allows(id, to, need.key)
      : allowed.category(id, to, need.type).some((key) => Object.keys(point.OutputCap).some((own) => own.toLowerCase() === key))))
    .map(([id, point]) => ({ id, km: Math.hypot(point.X - here.X, point.Y - here.Y) / 100000 }))
    .sort((a, b) => a.km - b.km);
}
export const roomLeft = (have?: number, cap?: number) =>
  have === undefined ? "Not reported" : cap ? `${have} of ${units(cap)}` : units(have);
