<script setup lang="ts">
import { computed } from "vue";
import { kinds, type Place } from "./poi";
import { title } from "./search";
import { X } from "@lucide/vue";
const props = defineProps<{ places: Place[] }>();
defineEmits<{ pick: [p: Place]; close: [] }>();
const groups = computed(() =>
  Object.keys(kinds)
    .map((key) => ({ key, items: props.places.filter((p) => p.k === key) }))
    .filter((g) => g.items.length),
);
</script>
<template>
  <aside class="cluster" aria-label="Grouped places">
    <div class="row">
      <b>Places nearby</b
      ><button aria-label="Close group" @click="$emit('close')">
        <X :size="18" />
      </button>
    </div>
    <details
      v-for="group in groups"
      :key="group.key"
      :open="groups.length === 1"
    >
      <summary>
        <component :is="kinds[group.key][2]" :size="18" />
        {{ kinds[group.key][0] }} <small>{{ group.items.length }}</small>
      </summary>
      <button
        class="result"
        v-for="(p, i) in group.items"
        :key="i"
        @click="$emit('pick', p)"
      >
        {{ title(p) }}
      </button>
    </details>
  </aside>
</template>
<style scoped>
.row {
  justify-content: space-between;
  position: sticky;
  top: 0;
  background: white;
}
.cluster {
  padding-top: 0;
  overscroll-behavior: contain;
}
summary {
  padding: 12px 0;
  cursor: pointer;
  font-weight: 650;
}
summary svg {
  vertical-align: middle;
  margin: 0 6px;
}
summary small {
  float: right;
}
.result {
  overflow-wrap: anywhere;
}
</style>
