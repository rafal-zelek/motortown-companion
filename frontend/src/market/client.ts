export const features = [
  "official",
  "production",
  "shipping",
  "players",
  "companyFleet",
  "history",
] as const;
export type Feature = (typeof features)[number];
export type Reading = { available: boolean; observedAt: number | null };
export interface MarketStatus {
  protocolVersion: 1;
  serverId: string;
  observedAt: number | null;
  capabilities: Record<Feature, Reading>;
}

export function marketBase(value: string) {
  const url = new URL(value, location.origin);
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw Error("Invalid Market URL");
  return url.href.replace(/\/?$/, "/");
}

export async function readMarketStatus(
  base: string,
  signal?: AbortSignal,
): Promise<MarketStatus | undefined> {
  const response = await fetch(new URL("status", base), {
    cache: "no-store",
    credentials: "omit",
    signal,
  });
  if (
    response.status === 404 ||
    (response.ok && response.headers.get("content-type")?.includes("text/html"))
  )
    return;
  if (!response.ok) throw Error("Market status unavailable");
  const status = await response.json();
  if (status?.protocolVersion !== 1) throw Error("Unsupported Market protocol");
  const timestamp = (at: unknown) =>
    at === null || (typeof at === "number" && Number.isFinite(at) && at >= 0);
  if (
    !timestamp(status.observedAt) ||
    typeof status.serverId !== "string" ||
    !status.serverId ||
    !features.every(
      (key) =>
        typeof status.capabilities?.[key]?.available === "boolean" &&
        timestamp(status.capabilities[key].observedAt),
    )
  )
    throw Error("Invalid Market status");
  return status;
}

export async function readMarketProfile(signal: AbortSignal) {
  const hosted = () => ({
    serverId: "",
    base: marketBase(import.meta.env.VITE_MARKET_URL || "/api/market/"),
  });
  if (import.meta.env.DEV || import.meta.env.MODE === "static") return hosted();
  const response = await fetch("/api/market-profile", {
    cache: "no-store",
    signal,
  });
  if (
    response.status === 404 ||
    (response.ok && response.headers.get("content-type")?.includes("text/html"))
  ) {
    return hosted();
  }
  if (!response.ok) throw Error("Companion Market profile unavailable");
  const profile = await response.json();
  if (
    typeof profile.serverId !== "string" ||
    typeof profile.marketUrl !== "string"
  )
    throw Error("Invalid Market profile");
  return {
    serverId: profile.serverId,
    base: profile.marketUrl ? marketBase(profile.marketUrl) : "",
  };
}

export function marketRequest(
  base: string,
  serverId: string,
  lifetime: AbortSignal,
) {
  return async (path: string, init: RequestInit = {}) => {
    if (!base) throw Error("Market is offline");
    const response = await fetch(new URL(path, base), {
      ...init,
      credentials: "omit",
      cache: "no-store",
      signal: init.signal ? AbortSignal.any([lifetime, init.signal]) : lifetime,
    });
    const identity = response.headers.get("X-Market-Server-Id");
    if (serverId && identity && serverId !== identity)
      throw Error("Market server changed");
    return response;
  };
}
