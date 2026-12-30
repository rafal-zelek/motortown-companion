<script setup lang="ts">
import { kinds, type Place } from "./poi";
import { distanceText, type Result } from "./search";
defineProps<{
  results: Result[];
  // False until the driver types or picks a category.
  listing: boolean;
  limit: number;
  category: string;
  chips: boolean;
}>();
defineEmits<{ pick: [p: Place]; category: [kind: string]; more: [] }>();
// Only categories the map data really has; it lists no repair shops.
const categories = [
  ["fuel", "Nearest fuel"],
  ["ev", "Charging"],
  ["special", "Services"],
] as const;
</script>
<template>
  <aside class="search" aria-label="Search results">
    <div v-if="chips" class="chips">
      <button
        v-for="[kind, label] in categories"
        :key="kind"
        :class="{ active: category === kind }"
        :aria-pressed="category === kind"
        @click="$emit('category', category === kind ? '' : kind)"
      >
        <component :is="kinds[kind][2]" :size="17" aria-hidden="true" />{{
          label
        }}
      </button>
    </div>
    <template v-if="listing">
      <button
        class="result"
        v-for="r in results.slice(0, limit)"
        :key="r.p.k + r.p.x + ',' + r.p.y + r.p.name"
        @click="$emit('pick', r.p)"
      >
        <span class="name"
          >{{ r.title
          }}<small>{{
            [kinds[r.p.k][0], r.near && "near " + r.near, r.side]
              .filter(Boolean)
              .join(" · ")
          }}</small></span
        ><span v-if="r.meters !== undefined" class="far">{{
          distanceText(r.meters)
        }}</span>
      </button>
      <button v-if="results.length > limit" class="more" @click="$emit('more')">
        {{ results.length - limit }} more — show more or keep typing
      </button>
      <p v-if="!results.length">No places found</p>
    </template>
    <p v-else><small>Or type a place name.</small></p>
  </aside>
</template>
<style scoped>
.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 8px;
}
.chips button {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 14px;
  font-size: 14px;
}
.result {
  display: flex;
  align-items: center;
  gap: 8px;
}
.name {
  flex: 1;
  overflow-wrap: anywhere;
}
small {
  display: block;
  font-weight: 500;
}
.far {
  flex: none;
  font-variant-numeric: tabular-nums;
}
.more {
  width: 100%;
  font-size: 13px;
}
</style>
