<script setup lang="ts">
import { TriangleAlert } from "@lucide/vue";
import type { ModsStore } from "./store";
defineProps<{ store: ModsStore }>();
</script>
<template>
  <p class="hint">
    <TriangleAlert aria-hidden="true" />
    <span>{{ store.t("mod.gameChanged") }}</span>
  </p>
</template>
