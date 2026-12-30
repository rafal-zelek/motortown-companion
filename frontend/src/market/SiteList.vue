<script setup lang="ts">
import { computed, ref } from "vue";
import { Search } from "@lucide/vue";
import { label } from "./economy.ts";
import { healthSentence, stateNames, type SiteState } from "./opportunities.ts";
import { useNavigate } from "./navigate.ts";
import { useStore } from "./store.ts";
const { sites, jobs, frame } = useStore();
const { open } = useNavigate();
const search = ref(""), state = ref<SiteState | "">(""), limit = ref(30);
const order: SiteState[] = ["stopped", "slowed", "working", "store"];
const counts = computed(() => Object.fromEntries(order.map((s) => [s, sites.value.filter((x) => !x.home && x.health.state === s).length])) as Record<SiteState, number>);
const helpful = computed(() => {
  const n = new Map<string, number>();
  for (const j of jobs.value) if (j.need > 1 && j.load) n.set(j.to, (n.get(j.to) ?? 0) + 1);
  return n;
});
const rows = computed(() => {
  const words = search.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return sites.value.filter((s) => {
    if (state.value && s.health.state !== state.value || s.home && !words.length) return false;
    const text = [s.name, ...Object.keys({ ...s.point.In, ...s.point.Out, ...s.point.InputCap, ...s.point.OutputCap }).map(label)].join(" ").toLowerCase();
    return words.every((w) => text.includes(w));
  }).sort((a, b) => order.indexOf(a.health.state) - order.indexOf(b.health.state) || (helpful.value.get(b.id) ?? 0) - (helpful.value.get(a.id) ?? 0) || a.name.localeCompare(b.name, "en", { numeric: true }));
});
const makes = (s: (typeof rows.value)[number]) => [...new Set(s.health.recipes.flatMap((r) => Object.keys(r.config.outputs).map(label)))].slice(0, 3).join(", ");
</script>
<template>
  <div class="mk-sticky">
    <h2 class="mk-sr">Sites</h2>
    <div class="mk-search"><Search :size="18" /><input v-model="search" type="search" placeholder="Site or cargo" aria-label="Search sites" @input="limit = 30"></div>
    <div class="mk-segments" role="group" aria-label="Show sites that are">
      <button v-for="s in order" :key="s" :aria-pressed="state === s" @click="state = state === s ? '' : s; limit = 30"><i :class="'mk-dot ' + s" />{{ stateNames[s] }}<span>{{ counts[s] }}</span></button>
    </div>
  </div>
  <p class="mk-summary"><b>{{ rows.length }} {{ rows.length === 1 ? "site" : "sites" }}</b><span>Stopped first</span></p>
  <p v-if="frame?.catalogRecipes" class="mk-note"><span>This server does not report production. The state is worked out from stock and the game's standard recipes.</span></p>
  <div v-if="!rows.length" class="mk-empty small"><p>No site matches. Homes appear when you search for “Resident”.</p></div>
  <div class="mk-list">
    <button v-for="s in rows.slice(0, limit)" :key="s.id" class="mk-row" :data-open="'site/' + s.id" @click="open('site', s.id)">
      <span class="mk-line"><b>{{ s.name }}</b><span class="mk-state"><i :class="'mk-dot ' + s.health.state" />{{ stateNames[s.health.state] }}</span></span>
      <span class="mk-route">{{ s.health.state === "stopped" || s.health.state === "slowed" ? healthSentence(s.health) : makes(s) ? "Makes " + makes(s) : "Stores or receives cargo" }}</span>
      <span v-if="helpful.get(s.id)" class="mk-meta mk-good">{{ helpful.get(s.id) }} {{ helpful.get(s.id) === 1 ? "job" : "jobs" }} would help</span>
    </button>
  </div>
  <button v-if="rows.length > limit" class="mk-button block" @click="limit += 30">Show 30 more</button>
</template>
