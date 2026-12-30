import boundaries from "./regionBounds.json" with { type: "json" };

// Closed Zone contours from Motor Town 0.7.21 out_area_volume, in game coordinates.
export const regions = Object.entries(boundaries).map(([name, ring]) => ({
  name, ring, points: ring.map(p => p.join(",")).join(" "),
  center: {x: ring.reduce((s,p)=>s+p[0],0)/ring.length, y: ring.reduce((s,p)=>s+p[1],0)/ring.length},
}));
export interface Town {
  name: string;
  population_bonus?: string;
  production_bonus?: string;
  payment_bonus?: string;
}
export function regionAt(x:number,y:number) {
  return regions.find(({ring}) => {
    let inside = false;
    for (let i=0,j=ring.length-1;i<ring.length;j=i++) {
      const [ax,ay]=ring[i], [bx,by]=ring[j];
      if ((ay>y)!==(by>y) && x < (bx-ax)*(y-ay)/(by-ay)+ax) inside=!inside;
    }
    return inside;
  })?.name;
}
