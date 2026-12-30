<script setup lang="ts">
import { ref, watch } from "vue";
import type { ModsStore } from "./store";
const props = defineProps<{ store: ModsStore; path: string; alt?: string }>();
const url = ref("");
watch(
  () => props.path,
  async (path) => {
    url.value = "";
    try {
      const loaded = await props.store.api.image(path);
      if (path === props.path) url.value = loaded;
    } catch {
      /* the frame stays empty */
    }
  },
  { immediate: true },
);
</script>
<template>
  <img v-if="url" :src="url" :alt="alt ?? ''" />
</template>
