import type { Store } from "./store.ts";
type Row = Store["drivers"]["value"][number];
export const driverText = (d: Row) =>
  ({ stuck: "Stopped on the road", waiting: "Waiting", parked: "Parked", foot: "On foot", driving: d.speedKmh === undefined ? "Speed not reported" : "Driving " + Math.round(d.speedKmh) + " km/h" })[d.status];
