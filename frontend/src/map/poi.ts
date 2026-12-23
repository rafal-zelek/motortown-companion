export interface Place {
  k: string;
  x: number;
  y: number;
  name: string;
  src: string;
  produces?: string[];
  accepts?: string[];
}
export const kinds: Record<string, [string, string, string, number]> = {
  fuel: ["Fuel", "#ffb04e", "⛽", 2],
  ev: ["Charging", "#8ce885", "ϟ", 3],
  special: ["Services", "#ff839d", "✚", 3],
  bus: ["Bus stops", "#76c5ff", "B", 4],
  cargo: ["Deliveries", "#eab5ff", "◆", 4],
  house: ["Houses", "#ffd69b", "⌂", 4],
  farm: ["Farms", "#c1dc73", "✳", 5],
  industry: ["Industry", "#ffa689", "⚙", 5],
  business: ["Businesses", "#e5a1ff", "▦", 5],
  housing: ["Housing", "#bac9de", "⌂", 6],
  resident: ["Home deliveries", "#e4c693", "▣", 6],
  area: ["Area names", "#ecf5ff", "Aa", 2],
};
