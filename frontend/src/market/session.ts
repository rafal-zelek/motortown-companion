import { computed, onMounted, onUnmounted, shallowRef, type ComputedRef, type ShallowRef } from "vue";
import { marketRequest, readMarketProfile, readMarketStatus, type MarketStatus } from "./client.ts";

export type Trouble = "" | "connecting" | "offline" | "unconfigured" | "incompatible";
export interface Connection {
  base: string;
  serverId: string;
  status?: MarketStatus;
  trouble: Trouble;
}
export interface Session {
  demo: boolean;
  connection: ShallowRef<Connection>;
  request: ComputedRef<(path: string, init?: RequestInit) => Promise<Response>>;
}

/** Finds the Market server and keeps checking which data it offers. */
export function useSession(demo: boolean): Session {
  const connection = shallowRef<Connection>({ base: "", serverId: "", trouble: "connecting" });
  const lifetime = new AbortController();
  let timer = 0, profileKey = "";

  async function refreshDemo() {
    const { demoStatus } = await import("./demo.ts");
    const status = demoStatus();
    connection.value = { base: "demo:", serverId: status.serverId, status, trouble: "" };
  }
  async function refresh() {
    let profile: { serverId: string; base: string } | undefined;
    const last = connection.value;
    try {
      const signal = AbortSignal.any([lifetime.signal, AbortSignal.timeout(6000)]);
      profile = await readMarketProfile(signal);
      const status = profile.base ? await readMarketStatus(profile.base, signal) : undefined;
      if (lifetime.signal.aborted) return;
      connection.value = { base: profile.base, serverId: status?.serverId ?? "", status, trouble: profile.base ? "" : "unconfigured" };
    } catch (error) {
      if (lifetime.signal.aborted) return;
      const incompatible = error instanceof Error && error.message === "Unsupported Market protocol";
      const same = !!profile && JSON.stringify(profile) === profileKey;
      // Keep the identity of the last server, so that its last data stays on screen.
      connection.value = same && !incompatible
        ? { ...last, trouble: "offline" }
        : { base: "", serverId: "", trouble: incompatible ? "incompatible" : "offline" };
    } finally {
      if (profile) profileKey = JSON.stringify(profile);
      if (!lifetime.signal.aborted) timer = window.setTimeout(refresh, 5000);
    }
  }
  const target = computed(() => connection.value.base + "\n" + connection.value.serverId);
  const request = computed(() => {
    const [base, serverId] = target.value.split("\n");
    if (!demo) return marketRequest(base, serverId, lifetime.signal);
    return async (path: string) => {
      const { demoReply } = await import("./demo.ts");
      const reply = await demoReply(path, async () => (await (await fetch("/jeju.json")).json()).nodes);
      return new Response(reply ? JSON.stringify(reply) : null, { status: reply ? 200 : 404 });
    };
  });
  onMounted(demo ? refreshDemo : refresh);
  if (demo) timer = window.setInterval(refreshDemo, 5000);
  onUnmounted(() => {
    lifetime.abort();
    clearTimeout(timer);
    clearInterval(timer);
  });
  return { demo, connection, request };
}
