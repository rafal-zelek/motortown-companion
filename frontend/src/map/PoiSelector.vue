<script setup lang="ts">
import { computed } from "vue";
import {
  emptyFilter,
  optionsFor,
  storageLabel,
  storageTypes,
  type CargoFilter,
} from "./cargo";
import { kinds, type Place } from "./poi";
import { X } from "@lucide/vue";
const props = defineProps<{ places?: Place[] }>();
const cargo = defineModel<CargoFilter>("cargo", { default: emptyFilter });
const imports = computed(() => optionsFor(props.places ?? [], "accepts"));
const exportsList = computed(() =>
  optionsFor(props.places ?? [], "produces").filter(
    (x) =>
      !cargo.value.storage || storageTypes[cargo.value.storage].includes(x),
  ),
);
function changeStorage(event: Event) {
  cargo.value = {
    ...cargo.value,
    storage: (event.target as HTMLSelectElement).value,
    exports: "",
  };
}
const enabled = defineModel<string[]>({ required: true });
defineEmits<{ close: [] }>();
const keys = Object.keys(kinds);
</script>
<template>
  <aside aria-label="Points of interest" class="pois">
    <div class="heading">
      <b>Points of interest</b
      ><button aria-label="Close places" @click="$emit('close')">
        <X :size="18" />
      </button>
    </div>
    <div class="tools">
      <button
        @click="enabled = [...keys]"
        :disabled="enabled.length === keys.length"
      >
        Select all</button
      ><button @click="enabled = []" :disabled="!enabled.length">
        Clear all
      </button>
    </div>
    <div class="list">
      <details
        v-if="places"
        :open="!!(cargo.storage || cargo.accepts || cargo.exports)"
      >
        <summary>Cargo filters</summary>
        <label
          >Required storage<select
            :value="cargo.storage"
            @change="changeStorage"
          >
            <option value="">All cargo</option>
            <option v-for="(_, name) in storageTypes" :key="name" :value="name">
              {{ storageLabel(name) }}
            </option>
          </select></label
        >
        <small
          >Estimated from outgoing goods. Vehicle fit and live jobs may
          vary.</small
        >
        <label
          >Exports<select
            :value="cargo.exports"
            @change="
              cargo = {
                ...cargo,
                exports: ($event.target as HTMLSelectElement).value,
              }
            "
          >
            <option value="">Any</option>
            <option v-for="item in exportsList" :key="item">{{ item }}</option>
          </select></label
        >
        <label
          >Accepts<select
            :value="cargo.accepts"
            @change="
              cargo = {
                ...cargo,
                accepts: ($event.target as HTMLSelectElement).value,
              }
            "
          >
            <option value="">Any</option>
            <option v-for="item in imports" :key="item">{{ item }}</option>
          </select></label
        >
        <button @click="cargo = emptyFilter()">Reset cargo filters</button>
      </details>
      <label v-for="([name, color, icon], key) in kinds" :key="key">
        <span :style="{ background: color }"
          ><component :is="icon" :size="17" :stroke-width="2.4" /></span
        >{{ name }}
        <input type="checkbox" v-model="enabled" :value="key" />
      </label>
    </div>
  </aside>
</template>
<style scoped>
summary {
  cursor: pointer;
  padding: 12px 2px;
  font-weight: 650;
}
details {
  border-bottom: 1px solid #d5e5ea;
}
details label {
  display: block;
  font-size: 13px;
}
select {
  margin-top: 4px;
  font-size: 15px;
}
details button {
  color: #116487;
  font-size: 13px;
}
.pois {
  max-height: calc(100dvh - 190px);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  padding: 14px;
  min-width: 222px;
}
.heading,
.tools,
label,
span,
button {
  display: flex;
  align-items: center;
}
.heading {
  justify-content: space-between;
}
.heading button {
  padding: 6px;
}
.tools {
  gap: 6px;
  margin: 9px 0;
}
.tools button {
  flex: 1;
  background: #e6f7fc;
  justify-content: center;
  color: #0c4d64;
  padding: 9px 2px;
  font-size: 13px;
}
.list {
  overflow: auto;
  overscroll-behavior: contain;
}
label {
  cursor: pointer;
  gap: 10px;
  margin: 0;
  padding: 6px 2px;
  min-height: 44px;
  font-weight: 550;
}
label span {
  justify-content: center;
  border-radius: 50%;
  width: 29px;
  height: 29px;
  color: #102435;
}
label input[type="checkbox"] {
  margin-left: auto;
  width: 19px;
  height: 19px;
  accent-color: #5530b9;
}
@media (max-height: 500px) {
  .pois {
    max-height: calc(100dvh - 85px);
  }
}
</style>
