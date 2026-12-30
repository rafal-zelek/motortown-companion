<script setup lang="ts">
import { computed, ref } from "vue";
import { Search, SlidersHorizontal, X } from "@lucide/vue";
import { trailerTypes, label } from "./economy.ts";
import { cargoKeyOf, jobSorts, type JobSort } from "./jobs.ts";
import JobRow from "./JobRow.vue";
import { useStore } from "./store.ts";
const { jobs, shownJobs, filter, sort, capacity, startId, startSpot, drivers, activeFilters, clearFilters } = useStore();
const limit = defineModel<number>("limit", { required: true });
const filters = ref(false);
const cargos = computed(() => {
  const count = new Map<string, number>();
  for (const j of jobs.value) if (j.load) count.set(cargoKeyOf(j), (count.get(cargoKeyOf(j)) ?? 0) + 1);
  if (filter.cargo && !count.has(filter.cargo)) count.set(filter.cargo, 0);
  return [...count].map(([key, n]) => ({ key, name: label(key), n })).sort((a, b) => a.name.localeCompare(b.name));
});
const sorts = computed(() => Object.entries(jobSorts).filter(([key]) => key !== "near" || startSpot.value) as [JobSort, string][]);
function setStart(id: string) {
  startId.value = id;
  sort.value = id ? "near" : sort.value === "near" ? "hour" : sort.value;
}
</script>
<template>
  <div class="mk-sticky">
    <h2 class="mk-sr">Jobs</h2>
    <div class="mk-search"><Search :size="18" /><input v-model="filter.search" type="search" placeholder="Cargo or site" aria-label="Search jobs"></div>
    <div class="mk-controls">
      <label class="mk-field"><span class="mk-sr">Sort jobs by</span>
        <select v-model="sort"><option v-for="[key, title] in sorts" :key="key" :value="key">{{ title }}</option></select></label>
      <button class="mk-button" :aria-expanded="filters" aria-controls="job-filters" @click="filters = !filters"><SlidersHorizontal :size="18" />Filters<b v-if="activeFilters" class="mk-count">{{ activeFilters }}</b></button>
    </div>
  </div>
  <div v-show="filters" id="job-filters" class="mk-filters">
    <label class="mk-field"><span>Cargo</span><select v-model="filter.cargo"><option value="">Any cargo</option><option v-for="c in cargos" :key="c.key" :value="c.key">{{ c.name }} ({{ c.n }})</option></select></label>
    <label class="mk-field"><span>My trailer</span><select v-model="filter.trailer"><option value="">Any trailer</option><option v-for="t in trailerTypes" :key="t">{{ t }}</option></select></label>
    <label class="mk-field"><span>My truck holds (units)</span><input :value="capacity" type="number" min="1" max="999" inputmode="numeric" placeholder="Any" @input="capacity = Math.max(0, Math.floor(Number(($event.target as HTMLInputElement).value))) || undefined"></label>
    <label class="mk-field"><span>Trip length</span><select v-model.number="filter.maxKm"><option :value="0">Any length</option><option v-for="km in [5, 10, 20, 40]" :key="km" :value="km">Up to {{ km }} km</option></select></label>
    <label class="mk-field wide"><span>Start from</span><select :value="startId" @change="setStart(($event.target as HTMLSelectElement).value)"><option value="">Anywhere</option><option v-if="startSpot && !drivers.some((d) => d.id === startId)" :value="startId">{{ startSpot.name }}</option><option v-for="d in drivers" :key="d.id" :value="d.id">{{ d.title }}{{ d.kind === "player" ? " (player)" : "" }}</option></select></label>
    <label class="mk-check"><input v-model="filter.readyOnly" type="checkbox">Only cargo that is ready</label>
    <label class="mk-check"><input v-model="filter.aiOnly" type="checkbox">Only where AI trucks can drive</label>
    <label class="mk-check"><input v-model="filter.easyOnly" type="checkbox">Skip tight stops</label>
  </div>
  <p v-if="startId && startSpot" class="mk-note"><span>Distances start at <b>{{ startSpot.name }}</b>.</span><button class="mk-icon" aria-label="Start anywhere" @click="setStart('')"><X :size="18" /></button></p>
  <p class="mk-summary" role="status"><b>{{ shownJobs.length.toLocaleString("en-GB") }} {{ shownJobs.length === 1 ? "job" : "jobs" }}</b><button v-if="activeFilters || filter.search" class="mk-link" @click="clearFilters">Clear filters</button></p>
  <p v-if="shownJobs.length && !capacity && !filters" class="mk-fine">Pay is for all units in one trip. <button class="mk-link" @click="filters = true">Set what my truck holds</button></p>
  <div v-if="!shownJobs.length" class="mk-empty small"><p>{{ jobs.length ? "No job matches your search and filters." : "The server offers no jobs right now. New ones appear here by themselves." }}</p></div>
  <div class="mk-list">
    <JobRow v-for="j in shownJobs.slice(0, limit)" :key="j.id" :job="j" />
  </div>
  <button v-if="shownJobs.length > limit" class="mk-button block" @click="limit += 25">Show 25 more</button>
  <p v-if="shownJobs.length" class="mk-fine">Pay is the server's base pay, before bonuses and costs. Pay per hour is an estimate: 5 minutes to load and unload, then 40 km/h.</p>
</template>
