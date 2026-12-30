<script setup lang="ts">
import { Puzzle } from "@lucide/vue";
import ModImage from "./ModImage.vue";
import type { ModsStore } from "./store";
defineProps<{ store: ModsStore; path: string | null }>();
</script>
<template>
  <span class="ico" aria-hidden="true">
    <ModImage v-if="path" :store="store" :path="path" />
    <Puzzle v-else />
  </span>
</template>
