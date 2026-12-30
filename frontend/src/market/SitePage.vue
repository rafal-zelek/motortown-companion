<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from "vue";
import { Navigation, Route } from "@lucide/vue";
import HistoryChart from "./HistoryChart.vue";
import JobRow from "./JobRow.vue";
import { label, recipeItems, stockOf } from "./economy.ts";
import { credits, duration, kilometres, list, units } from "./format.ts";
import { cargoTypeOf, typeIds } from "./cargoChain.ts";
import { healthSentence, makersOf, stateNames, type RecipeHealth } from "./opportunities.ts";
import { sortJobs, type Job } from "./jobs.ts";
import { roadAt } from "./places.ts";
import { supplyPlanner } from "./supplyPlan.ts";
import { useNavigate } from "./navigate.ts";
import { useStore, type Store } from "./store.ts";
const props = defineProps<{ site: Store["sites"]["value"][number] }>();
const { frame, jobs, name, regionPay } = useStore();
const { open, plan: drawPlan, gps } = useNavigate();
const point = computed(() => props.site.point), health = computed(() => props.site.health);
const all = computed(() => jobs.value.filter((j) => j.from === props.site.id || j.to === props.site.id));
const incoming = computed(() => sortJobs(all.value.filter((j) => j.to === props.site.id && j.load), "hour"));
const outgoing = computed(() => sortJobs(all.value.filter((j) => j.from === props.site.id && j.load), "hour"));
const shownIn = ref(5), shownOut = ref(5);

const brings = (j: Job, m: { key: string; type?: string }) => j.order.CargoKey
  ? j.order.CargoKey === m.key || (m.type !== undefined && cargoTypeOf(j.order.CargoKey) === typeIds[Number(m.type)])
  : j.order.Key === m.key;
/** Every distinct problem once, with the jobs that solve it. */
const fixes = computed(() => {
  const seen = new Map<string, { title: string; detail: string; jobs: Job[]; makers: { id: string; km: number }[] }>();
  for (const r of health.value.recipes) {
    for (const m of r.missing) if (!seen.has("in" + m.key)) {
      const found = incoming.value.filter((j) => brings(j, m)).slice(0, 3);
      seen.set("in" + m.key, { title: `Bring ${m.need - m.have} ${m.name}`, detail: `Has ${m.have}, one batch needs ${m.need}.`, jobs: found, makers: found.length ? [] : makersOf(frame.value!, props.site.id, m).slice(0, 3) });
    }
    for (const f of r.full) if (!seen.has("out" + f.key))
      seen.set("out" + f.key, { title: `Take away ${f.clear} ${f.name}`, detail: `The store is full: ${f.have} of ${f.cap}.`, jobs: outgoing.value.filter((j) => j.order.CargoKey === f.key).slice(0, 3), makers: [] });
  }
  return [...seen.values()];
});

const planning = ref(false);
const plan = computed(() => {
  if (!planning.value || !frame.value) return;
  const recipe = health.value.recipes.find((r) => r.state !== "working") ?? health.value.recipes[0];
  return recipe && supplyPlanner(frame.value).expand({ site: props.site.id, slot: recipe.slot });
});
const legKey = computed(() => plan.value?.legs.map((l) => [l.from, l.to, l.key, !!l.order].join("/")).join("|"));
watch(legKey, () => drawPlan(plan.value?.legs ?? []));
onUnmounted(() => { if (planning.value) drawPlan([]); });

const stock = computed(() => ([["Uses or receives", point.value.In, point.value.InputCap, "in/"], ["Makes or sends", point.value.Out, point.value.OutputCap, "out/"]] as const).map(([title, bin, caps]) => ({
  title,
  rows: [...new Set([...Object.keys(bin ?? {}), ...Object.keys(caps)])].map((key) => ({ key, name: label(key), have: bin?.[key], cap: caps[key] || undefined }))
    .sort((a, b) => a.name.localeCompare(b.name)),
})).filter((side) => side.rows.length));
const items = (r: RecipeHealth, out: boolean) => recipeItems(out ? r.config.outputs : r.config.inputs, out ? r.config.outputTypes : r.config.inputTypes);
const pays = computed(() => regionPay(props.site.id));
</script>
<template>
  <div class="mk-title"><h2 tabindex="-1">{{ site.name }}</h2></div>
  <div class="mk-verdict" :class="health.state">
    <b><i :class="'mk-dot ' + health.state" />{{ stateNames[health.state] }}</b>
    <span>{{ healthSentence(health) }}</span>
  </div>
  <section v-if="fixes.length" class="mk-section">
    <h3>What gets it going</h3>
    <div v-for="f in fixes" :key="f.title" class="mk-fix">
      <p><b>{{ f.title }}</b> <span>{{ f.detail }}</span></p>
      <div v-if="f.jobs.length" class="mk-list"><JobRow v-for="j in f.jobs" :key="j.id" :job="j" /></div>
      <p v-else>No job does this right now.<template v-if="f.makers.length"> Made nearby at:</template></p>
      <div v-if="f.makers.length" class="mk-chips"><button v-for="m in f.makers" :key="m.id" @click="open('site', m.id)">{{ name(m.id) }} · {{ kilometres(m.km) }}</button></div>
    </div>
  </section>
  <section v-if="health.recipes.length" class="mk-section">
    <button class="mk-button block" :aria-expanded="planning" @click="planning = !planning"><Route :size="18" />{{ planning ? "Hide the supply plan" : "Plan the whole supply chain" }}</button>
    <template v-if="plan">
      <ol v-if="plan.legs.length" class="mk-plan">
        <li v-for="(l, i) in plan.legs" :key="i" :class="{ ready: l.order }">
          <component :is="l.order ? 'button' : 'div'" @click="l.order && open('job', String(l.order.ID))">
            <b>{{ l.qty }} {{ label(l.order?.CargoKey || l.key) }}</b><span>{{ name(l.from) }} → {{ name(l.to) }}</span>
            <small>{{ l.reason }}{{ l.order?.Contract?.basePayment !== undefined ? " · " + credits(l.order.Contract.basePayment) + " for the whole job" : "" }}</small>
          </component>
        </li>
      </ol>
      <p v-else>Everything one batch needs is here or on its way.</p>
      <p v-for="n in plan.notes" :key="n" class="mk-fine">{{ n }}</p>
    </template>
  </section>
  <section v-if="health.recipes.length" class="mk-section">
    <h3>Recipes</h3>
    <p v-if="frame?.catalogRecipes" class="mk-fine">Standard recipes from the game. This server does not report live production.</p>
    <div v-for="r in health.recipes" :key="r.slot" class="mk-recipe">
      <div class="mk-line"><b>{{ items(r, true).map((i) => i.qty + " " + i.name).join(" + ") || "Uses up cargo" }}</b><span>{{ duration(r.config.seconds / (r.status?.speed || 1)) }} a batch</span></div>
      <ul v-if="items(r, false).length"><li v-for="i in items(r, false)" :key="i.key" :class="{ short: (stockOf(point.In, i) ?? Infinity) < i.qty }"><span>{{ i.type ? "Any " + i.name : i.name }}</span><span>has {{ stockOf(point.In, i) ?? "?" }}, needs {{ i.qty }}</span></li></ul>
      <p v-else class="mk-fine">Needs nothing.</p>
      <div v-if="r.percent !== undefined && r.state !== 'blocked'" class="mk-progress"><progress :value="r.percent" max="100" :aria-label="'Batch progress'" /><span>{{ r.percent }}%</span></div>
      <p v-if="r.state !== 'working'" class="mk-warn">{{ r.state === "blocked" ? "Waiting" : "The next batch cannot start" }}: {{ list([...r.missing.map((m) => "short of " + m.name), ...r.full.map((f) => f.name + " store is full")]) }}.</p>
    </div>
  </section>
  <section v-for="[title, rows, isIn] in [['Jobs to here', incoming, true], ['Jobs from here', outgoing, false]] as const" :key="title" class="mk-section">
    <template v-if="rows.length">
      <h3>{{ title }} <span>{{ rows.length }}</span></h3>
      <div class="mk-list"><JobRow v-for="j in rows.slice(0, isIn ? shownIn : shownOut)" :key="j.id" :job="j" /></div>
      <button v-if="rows.length > (isIn ? shownIn : shownOut)" class="mk-button block" @click="isIn ? shownIn += 10 : shownOut += 10">Show more</button>
    </template>
  </section>
  <section v-for="s in stock" :key="s.title" class="mk-section">
    <h3>{{ s.title }}</h3>
    <ul class="mk-stock"><li v-for="r in s.rows" :key="r.key"><span>{{ r.name }}</span><span>{{ r.have ?? "?" }}{{ r.cap ? " of " + units(r.cap) : "" }}</span><meter v-if="r.have !== undefined && r.cap" min="0" :max="r.cap" :value="Math.min(r.have, r.cap)" :aria-label="r.name + ' stock'" /></li></ul>
  </section>
  <p class="mk-fine">{{ [roadAt(site.id) && roadAt(site.id) + " at the entrance.", point.Entity?.tightSpace && "Tight to manoeuvre.", pays && pays.region + " pays " + pays.bonus + " more."].filter(Boolean).join(" ") }}</p>
  <HistoryChart kind="poi" :id="site.id" title="Stock over time" />
  <a class="mk-button block" :href="gps(site.id)"><Navigation :size="18" />Navigate here</a>
</template>
