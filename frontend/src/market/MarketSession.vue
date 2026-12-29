<script setup lang="ts">
import { onMounted, onUnmounted, shallowRef } from "vue";
import {
  readMarketProfile,
  readMarketStatus,
  type MarketStatus,
} from "./client";
import Network from "./Network.vue";

const session = shallowRef({
  key: "",
  base: "",
  serverId: "",
  status: undefined as MarketStatus | undefined,
  note: "Connecting to Market…",
});
const lifetime = new AbortController();
let timer = 0;
let profileKey = "";
async function refresh() {
  let profileConfirmed = false;
  try {
    const signal = AbortSignal.any([
      lifetime.signal,
      AbortSignal.timeout(6000),
    ]);
    const profile = await readMarketProfile(signal);
    profileConfirmed = true;
    const prefix = JSON.stringify([profile.serverId, profile.base]);
    if (prefix !== profileKey) {
      profileKey = prefix;
      session.value = {
        key: prefix,
        base: "",
        serverId: "",
        status: undefined,
        note: "Connecting to Market…",
      };
    }
    const status = profile.base
      ? await readMarketStatus(profile.base, signal)
      : undefined;
    if (lifetime.signal.aborted) return;
    session.value = {
      key: prefix + JSON.stringify(status?.serverId ?? ""),
      base: profile.base,
      serverId: status?.serverId ?? "",
      status,
      note: profile.base ? "" : "No Market configured",
    };
  } catch (error) {
    if (lifetime.signal.aborted) return;
    const incompatible =
      error instanceof Error && error.message === "Unsupported Market protocol";
    if (profileConfirmed && session.value.serverId && !incompatible) {
      // Preserve the last observation and its world while all live capabilities are paused.
      session.value = { ...session.value, note: "Market unavailable" };
    } else {
      session.value = {
        key: profileKey,
        base: "",
        serverId: "",
        status: undefined,
        note: incompatible ? error.message : "Market unavailable",
      };
    }
  } finally {
    if (!lifetime.signal.aborted) timer = window.setTimeout(refresh, 5000);
  }
}
onMounted(refresh);
onUnmounted(() => {
  lifetime.abort();
  clearTimeout(timer);
});
</script>
<template>
  <Network
    :key="session.key"
    :base="session.base"
    :server-id="session.serverId"
    :status="session.status"
    :note="session.note"
  />
</template>
