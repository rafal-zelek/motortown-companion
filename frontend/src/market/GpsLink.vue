<script setup lang="ts">
/** Opens a site on the GPS map. Without a Companion that only shows the place. */
import { MapPin, Navigation } from "@lucide/vue";
import { useNavigate } from "./navigate.ts";
defineProps<{ site: string; drive: string; show: string }>();
const { gps, hosted } = useNavigate();
</script>
<template>
  <a class="mk-button block" :href="gps(site)">
    <component :is="hosted ? MapPin : Navigation" :size="18" />{{ hosted ? show : drive }}
  </a>
</template>
