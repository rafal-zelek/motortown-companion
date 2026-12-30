<script setup lang="ts">
import { ArrowDownToLine, Ban, Check, Wrench } from "@lucide/vue";
import type { ModState } from "./api";
import type { ModsStore } from "./store";
defineProps<{ store: ModsStore; state: ModState }>();
const looks = {
  installed: ["ok", Check, "st.installed"],
  updateAvailable: ["new", ArrowDownToLine, "st.update"],
  needsRepair: ["warn", Wrench, "st.broken"],
  blocked: ["bad", Ban, "st.blocked"],
  notInstalled: ["", null, "st.none"],
} as const;
</script>
<template>
  <span class="pill" :class="looks[state][0]">
    <component
      :is="looks[state][1]"
      v-if="looks[state][1]"
      aria-hidden="true"
    />
    {{ store.t(looks[state][2]) }}
  </span>
</template>
