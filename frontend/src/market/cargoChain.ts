import graph from "./cargoChain.json" with { type: "json" };
import type { Snapshot } from "./economy.ts";

/** Cargo type names as the game stores them, in game order. */
export const typeIds = ["None","CourierPackage","SmallPackage","LargePackage","FinalProduct","Sand","Stone","Coal","Concrete","Container","Log","Wood","Garbage","Furniture","Food","MilitarySupply"];
const cargoTypes = new Map(Object.entries(graph.cargo).map(([key,type]) => [key.toLowerCase(), type]));
export const cargoTypeOf = (key: string) => cargoTypes.get(key.toLowerCase());
const pairs = new Map<string, Set<string>>();
for (const [from,to,key] of graph.edges) {
  const pair = from + "/" + to;
  if (!pairs.has(pair)) pairs.set(pair, new Set());
  pairs.get(pair)!.add(key.toLowerCase());
}

// The graph describes archetypes. The dedicated API supplies positions in cm, rounded
// to three decimals. Only join an unambiguous instance at the same position.
const positions = new Map<string, {x:number; y:number; archetype:string}[]>();
const cell = (x:number,y:number) => Math.floor(x) + "/" + Math.floor(y);
for (const [archetype, locations] of Object.entries(graph.locations)) {
  for (const [x,y] of locations) {
    const key = cell(x,y);
    if (!positions.has(key)) positions.set(key,[]);
    positions.get(key)!.push({x,y,archetype});
  }
}

export function cargoAllowlist(points:Snapshot["Points"]) {
  const classes = new Map<string,string>();
  const occupied = new Map<string,string[]>();
  for (const [id,p] of Object.entries(points)) {
    const matches = new Set<string>();
    for (const dx of [-1,0,1]) for (const dy of [-1,0,1]) {
      for (const pos of positions.get(cell(p.X+dx,p.Y+dy)) ?? []) {
        if (Math.hypot(pos.x-p.X,pos.y-p.Y) <= 0.01) matches.add(pos.archetype);
      }
    }
    if (matches.size !== 1) continue;
    const loc = p.X + "/" + p.Y;
    if (!occupied.has(loc)) occupied.set(loc,[]);
    occupied.get(loc)!.push(id);
    classes.set(id,[...matches][0]);
  }
  for (const ids of occupied.values()) if (ids.length > 1) for (const id of ids) classes.delete(id);
  const keys = (from:string,to:string) => pairs.get(classes.get(from) + "/" + classes.get(to));
  return {
    allows:(from:string,to:string,key:string) => !!keys(from,to)?.has(key.toLowerCase()),
    category:(from:string,to:string,type:string) =>
      [...keys(from,to) ?? []].filter(key => cargoTypes.get(key) === typeIds[Number(type)]),
  };
}
