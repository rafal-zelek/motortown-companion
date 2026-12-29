type Bin = Record<string, number>;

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
interface Point {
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
  Points: Record<string, Point>;
  Orders: {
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
  }[];
}

export interface VehicleDay {
  ago: number; income: number; cost: number; delivered: number; passengers: number;
}

export interface Driver {
  days?: VehicleDay[];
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
