<script setup lang="ts">
import { cargoTypes, storageLabel } from "./cargo";
import { kinds, type Place } from "./poi";
defineProps<{ p: Place; selected: boolean }>();
defineEmits<{ choose: []; cancel: [] }>();
</script>
<template>
  <div class="popup" :style="{ pointerEvents: selected ? 'auto' : 'none' }">
    <small>{{
      p.k === "pin"
        ? "Dropped pin · Near " + (p.area || "Jeju")
        : kinds[p.k]?.[0]
    }}</small>
    <h3>{{ p.name }}</h3>
    <p v-if="p.k === 'pin'">
      <small
        >X {{ Math.round(p.x / 100) }} m · Y
        {{ Math.round(p.y / 100) }} m</small
      >
    </p>
    <p v-if="p.produces?.length">Produces · {{ p.produces.join(", ") }}</p>
    <p v-if="cargoTypes(p).length">
      <small
        >Required storage (est.) ·
        {{ cargoTypes(p).map(storageLabel).join(", ") }}</small
      >
    </p>
    <p v-if="p.accepts?.length">Accepts · {{ p.accepts.join(", ") }}</p>
    <div v-if="selected" class="row">
      <button class="primary" @click="$emit('choose')">Set destination</button
      ><button @click="$emit('cancel')">Cancel</button>
    </div>
  </div>
</template>
