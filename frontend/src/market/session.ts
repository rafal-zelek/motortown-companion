import { inject, type InjectionKey } from "vue";
import type { marketRequest } from "./client";
export const requestKey: InjectionKey<ReturnType<typeof marketRequest>> =
  Symbol("Market HTTP");
export function useMarketRequest() {
  const request = inject(requestKey);
  if (!request) throw Error("Market session missing");
  return request;
}
