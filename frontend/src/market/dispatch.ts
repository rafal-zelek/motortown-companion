import { label, network, type Snapshot } from "./economy";

export const vehicles = { Pickup: 800, Van: 1500, Truck: 4000 };
export const goals = {
  hourly: "Profit / hr",
  mass: "Full load",
  gain: "Grow region",
} as const;

// Fallback examples are used only when the dump has no positive Weight field.
const freight: Record<string, [number, number]> = {
  CheeseBox: [32, 195],
  MeatBox: [42, 84],
  CornPallet: [380, 115],
  CheesePallet: [450, 160],
  BreadPallet: [185, 140],
  RicePallet: [320, 80],
  BottlePallete: [250, 120],
  PumpkinPallet: [290, 120],
  LiveFish_01: [23, 16],
  Concrete: [200, 58],
  Fuel: [245, 135],
  lHBeam_6m: [1200, 480],
  WoodPlank_14ft_5t: [3500, 730],
  PlasticPipes_6m: [380, 140],
};
export function candidates(snapshot: Snapshot) {
  return network(snapshot).links.flatMap((link) => {
    const { to, key, km } = link;
    const stock = to.raw.In?.[key];
    const capacity = to.raw.InputCap[key] || to.ref?.inputs[key];
    const region = ["Gangjung", "Seoguipo"].find((r) => to.name.includes(r));
    if (
      !region ||
      stock === undefined ||
      !capacity ||
      stock >= capacity ||
      !freight[key] ||
      !(km > 0)
    )
      return [];
    return [
      {
        link,
        region,
        stock,
        capacity,
        bin: to.id + "/" + key,
        cargo: label(key),
      },
    ];
  });
}
type Candidate = ReturnType<typeof candidates>[number];
export type Action = {
  id: string;
  bin: string;
  qty: number;
  net: number;
  minutes: number;
};
export function rank(
  rows: Candidate[],
  vehicle: keyof typeof vehicles,
  goal: keyof typeof goals,
  history: Action[],
) {
  const max = vehicles[vehicle];
  return rows
    .flatMap((row) => {
      const { link, capacity, bin } = row;
      const [fallbackKg, rate] = freight[link.key];
      const kg = link.weightKnown && link.qty > 0
        ? link.weightKg / link.qty
        : fallbackKg;
      let stock = row.stock,
        available = link.qty;
      for (const action of history) {
        if (action.bin === bin) stock += action.qty;
        if (action.id === link.id) available -= action.qty;
      }
      const qty = Math.min(available, capacity - stock, Math.floor(max / kg));
      if (qty < 1) return [];
      const mass = kg * qty;
      const minutes = Math.ceil(5 + link.km * 1.5 + qty * 0.25);
      const payout = Math.round(qty * rate + link.km * 29);
      const cost = Math.round(25 + link.km * 7);
      const net = payout - cost;
      const gain = Math.max(
        0,
        (Math.min(qty, capacity / 2 - stock) * 100) / capacity,
      );
      return [
        {
          ...row,
          id: link.id,
          stock,
          qty,
          mass,
          payout,
          cost,
          net,
          minutes,
          hourly: Math.round((net * 60) / minutes),
          gain,
          weightSource: link.weightKnown ? "dump" : "fallback",
        },
      ];
    })
    .sort((a, b) => b[goal] - a[goal] || b.hourly - a.hourly);
}

export function bundle(rows: ReturnType<typeof rank>, max: number) {
  const groups = new Map<string, ReturnType<typeof rank>>();
  for (const row of rows) {
    const key = row.link.from.id + "/" + row.link.to.id;
    (groups.get(key) ?? (groups.set(key, []), groups.get(key)!)).push(row);
  }
  return [...groups.values()].map((items) => {
    const selected: typeof items = [];
    let mass = 0;
    for (const item of [...items].sort((a, b) => b.hourly - a.hourly)) {
      const room = max - mass;
      if (room <= 0) break;
      const qty = Math.min(item.qty, Math.floor(room / (item.mass / item.qty)));
      if (qty < 1) continue;
      selected.push({ ...item, qty, mass: (item.mass / item.qty) * qty });
      mass += (item.mass / item.qty) * qty;
    }
    if (!selected.length) return null;
    const first = selected[0];
    const payout = selected.reduce((s, x) => s + (x.payout / x.qty) * x.qty, 0);
    const cost = first.cost;
    return {
      id: first.link.from.id + "/" + first.link.to.id,
      from: first.link.from,
      to: first.link.to,
      km: first.link.km,
      items: selected,
      mass,
      capacity: max,
      payout,
      cost,
      net: payout - cost,
      hourly: Math.round(((payout - cost) * 60) / first.minutes),
    };
  }).filter((b): b is NonNullable<typeof b> => b !== null);
}
