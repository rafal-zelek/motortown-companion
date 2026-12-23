import groups from "./cargo-groups.json";
import type { Place } from "./poi";

export interface CargoFilter {
  storage: string;
  accepts: string;
  exports: string;
}
export const emptyFilter = (): CargoFilter => ({
  storage: "",
  accepts: "",
  exports: "",
});
export const storageTypes: Record<string, string[]> = groups;
export const storageLabel = (name: string) =>
  name === "Box" ? "Pickup · small packages" : name;

export function optionsFor(places: Place[], field: "produces" | "accepts") {
  return [...new Set(places.flatMap((p) => p[field] ?? []))].sort();
}
export function fits(p: Place, f: CargoFilter) {
  if (f.accepts && !p.accepts?.includes(f.accepts)) return false;
  const allowed = storageTypes[f.storage];
  if (!f.exports && !allowed) return true;
  return !!p.produces?.some(
    (item) =>
      (!f.exports || f.exports === item) &&
      (!allowed || allowed.includes(item)),
  );
}
export function cargoTypes(place: Place) {
  return Object.keys(storageTypes).filter((key) =>
    place.produces?.some((item) => storageTypes[key].includes(item)),
  );
}
