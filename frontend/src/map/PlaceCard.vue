<script setup lang="ts">
import { cargoTypes, storageLabel } from "./cargo";
import { kinds, type Place } from "./poi";
import { title } from "./search";
defineProps<{
  p: Place;
  selected: boolean;
  gameTarget?: boolean;
  readOnly?: boolean;
  placing?: boolean;
  offline?: boolean;
}>();
defineEmits<{ choose: []; cancel: [] }>();
</script>
<template>
  <div class="popup" :style="{ pointerEvents: selected ? 'auto' : 'none' }">
    <small>{{
      p.k === "pin"
        ? "Dropped pin · Near " + (p.area || "Jeju")
        : kinds[p.k]?.[0]
    }}</small>
    <h3>{{ title(p) }}</h3>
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
    <p v-if="selected && offline && !readOnly">
      <small>Companion unreachable, reconnecting…</small>
    </p>
    <div v-if="selected" class="row">
      <small v-if="readOnly"
        >Open the map on the game PC to set a waypoint.</small
      >
      <button
        v-else
        class="primary"
        :disabled="placing || offline"
        @click="$emit('choose')"
      >
        {{
          placing ? "Setting…" : gameTarget ? "Set in game" : "Set destination"
        }}</button><button @click="$emit('cancel')">Cancel</button>
    </div>
  </div>
</template>
