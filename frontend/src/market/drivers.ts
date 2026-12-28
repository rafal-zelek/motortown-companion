export interface Driver {
  id: string;
  kind: "player" | "ai";
  name: string;
  x: number;
  y: number;
  heading?: number;
  speedKmh?: number;
  vehicle?: string;
  cargo?: {key: string; qty: number}[];
}

export interface DriverFrame {
  observedAt: number; // Unix seconds
  drivers: Driver[];
  coverage: "all" | "players";
}
