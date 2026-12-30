import { inject, type InjectionKey } from "vue";
import type { OpenKind } from "./route.ts";
import type { PlanLeg } from "./supplyPlan.ts";

export interface Navigate {
  open(kind: OpenKind, id: string): void;
  back(): void;
  /** Draws a supply plan on the map. An empty list removes it. */
  plan(legs: PlanLeg[]): void;
  jobsNear(id: string, ai: boolean): void;
  /** No Companion can be behind this page, so the map only shows places. */
  hosted: boolean;
  /** Address of the GPS map with this site picked. */
  gps(id: string): string | undefined;
}
export const navigateKey: InjectionKey<Navigate> = Symbol("Market navigation");
export function useNavigate() {
  const navigate = inject(navigateKey);
  if (!navigate) throw Error("Market navigation missing");
  return navigate;
}
