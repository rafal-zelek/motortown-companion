<script setup lang="ts">
import { ExternalLink } from "@lucide/vue";
import type { ModsStore } from "./store";
defineProps<{ store: ModsStore; url: string; k?: string }>();
</script>
<template>
  <button
    type="button"
    role="link"
    class="link"
    :data-k="k ?? url"
    @click="store.openLink(url)"
  >
    <span><slot /></span><ExternalLink aria-hidden="true" />
  </button>
</template>
