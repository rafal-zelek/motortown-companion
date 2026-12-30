<script setup lang="ts">
import { computed } from "vue";
import { Package } from "@lucide/vue";
import { useStore } from "./store.ts";
defineProps<{ gps: string; phone: boolean }>();
const { state, connection } = useStore();
const reason = computed(() => {
  if (connection.value.trouble === "unconfigured") return ["No game server is set up", "Choose a server with a Market address in the Companion launcher on the gaming PC, under Settings. This page connects by itself."];
  if (connection.value.trouble === "incompatible") return ["This server runs another version", "Update Companion or the Market service so that both use the same version."];
  if (connection.value.trouble === "offline") return ["The Market server does not answer", "It may be off or restarting. This page keeps trying and opens as soon as the server is back."];
  return ["The game server does not answer", "Market is running, but it cannot reach the game. This page keeps trying."];
});
</script>
<template>
  <div v-if="state === 'connecting'" class="mk-empty" role="status">
    <div class="mk-skeleton"><i v-for="n in 4" :key="n" /></div>
    <p>Loading jobs and sites…</p>
  </div>
  <div v-else class="mk-empty">
    <Package :size="36" color="#5b3bd3" />
    <h2>{{ reason[0] }}</h2>
    <p role="status">{{ reason[1] }}</p>
    <p>Market shows the jobs on a dedicated Motor Town server: what pays best now, what each factory is waiting for and what your company trucks are doing.</p>
    <a class="mk-button primary" :href="'/?market&demo' + (phone ? '&phone' : '')">Try the demo</a>
    <a class="mk-button" :href="gps">Back to map</a>
  </div>
</template>
