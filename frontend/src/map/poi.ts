import {
  Fuel,
  Zap,
  Wrench,
  BusFront,
  Truck,
  House,
  Wheat,
  Factory,
  Store,
  Building2,
  PackageOpen,
  MapPinned,
} from "@lucide/vue";
export interface Place {
  k: string;
  x: number;
  y: number;
  name: string;
  src: string;
  area?: string;
  produces?: string[];
  accepts?: string[];
}
export const kinds: Record<string, [string, string, typeof Fuel]> = {
  fuel: ["Fuel", "#ffb04e", Fuel],
  ev: ["Charging", "#8ce885", Zap],
  special: ["Services", "#ff839d", Wrench],
  bus: ["Bus stops", "#76c5ff", BusFront],
  cargo: ["Deliveries", "#eab5ff", Truck],
  house: ["Houses", "#ffd69b", House],
  farm: ["Farms", "#c1dc73", Wheat],
  industry: ["Industry", "#ffa689", Factory],
  business: ["Businesses", "#e5a1ff", Store],
  housing: ["Housing", "#bac9de", Building2],
  resident: ["Home deliveries", "#e4c693", PackageOpen],
  area: ["Area names", "#ecf5ff", MapPinned],
};

export function droppedPin(x: number, y: number, places: Place[]): Place {
  let nearest: Place | undefined, area: Place | undefined;
  const distance = (p: Place) => Math.hypot(p.x - x, p.y - y) / 100;
  for (const p of places) {
    if (p.k === "area") {
      if (!area || distance(p) < distance(area)) area = p;
    } else if (
      !["house", "resident", "housing"].includes(p.k) &&
      (!nearest || distance(p) < distance(nearest))
    )
      nearest = p;
  }
  let name = "Selected location";
  if (nearest) {
    const d = distance(nearest);
    const direction = [
      "east",
      "southeast",
      "south",
      "southwest",
      "west",
      "northwest",
      "north",
      "northeast",
    ][
      (Math.round((Math.atan2(y - nearest.y, x - nearest.x) * 4) / Math.PI) +
        8) %
        8
    ];
    const landmark = nearest.name
      .split(" · ")
      .at(-1)!
      .replace(/_/g, " ")
      .replace(/([a-z])([A-Z])/g, "$1 $2");
    const label =
      nearest.k === "bus"
        ? landmark + " bus stop"
        : nearest.k === "fuel"
          ? landmark + " fuel station"
          : landmark;
    name =
      d < 5
        ? "Near " + label
        : (d < 1000 ? Math.round(d) + " m" : (d / 1000).toFixed(1) + " km") +
          " " +
          direction +
          " of " +
          label;
  }
  return { k: "pin", name, x, y, src: "", area: area?.name };
}
