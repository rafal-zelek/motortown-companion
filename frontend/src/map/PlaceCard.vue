<script setup lang="ts">
import { kinds, type Place } from "./poi";
defineProps<{ p: Place; selected: boolean }>();
defineEmits<{ choose: []; cancel: [] }>();
</script>
<template>
  <div class="popup" :style="{ pointerEvents: selected ? 'auto' : 'none' }">
    <small>{{ kinds[p.k]?.[0] || "Jeju" }}</small>
    <h3>{{ p.name }}</h3>
    <p v-if="p.produces?.length">Produces · {{ p.produces.join(", ") }}</p>
    <p v-if="p.accepts?.length">Accepts · {{ p.accepts.join(", ") }}</p>
    <div v-if="selected" class="row">
      <button class="primary" @click="$emit('choose')">Set destination</button
      ><button @click="$emit('cancel')">Cancel</button>
    </div>
  </div>
</template>
