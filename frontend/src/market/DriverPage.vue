<script setup lang="ts">
import { computed, ref } from "vue";
import { Package } from "@lucide/vue";
import HistoryChart from "./HistoryChart.vue";
import { driverText } from "./driverText.ts";
import { label } from "./economy.ts";
import { credits, duration, kilometres, units } from "./format.ts";
import { useNavigate } from "./navigate.ts";
import type { Store } from "./store.ts";
const props = defineProps<{ driver: Store["drivers"]["value"][number] }>();
const { open, jobsNear } = useNavigate();
const days = computed(() => [...(props.driver.days ?? [])].sort((a, b) => b.ago - a.ago));
const picked = ref(0);
const day = computed(() => days.value.find((d) => d.ago === picked.value) ?? days.value.at(-1));
const top = computed(() => Math.max(1, ...days.value.map((d) => Math.abs(d.income - d.cost))));
const when = (ago: number) => ago === 0 ? "Today" : ago === 1 ? "Yesterday" : ago + " days ago";
</script>
<template>
  <div class="mk-title"><h2 tabindex="-1">{{ driver.title }}</h2></div>
  <p class="mk-lead">{{ driver.kind === "ai" ? "AI truck of " + driver.name : driver.vehicle ? "Player, driving a " + driver.vehicle : "Player" }}</p>
  <div class="mk-verdict" :class="driver.status === 'stuck' ? 'stopped' : driver.status === 'waiting' ? 'slowed' : 'working'">
    <b>{{ driverText(driver) }}</b><span v-if="driver.still">For at least {{ duration(driver.still) }}.</span>
    <span v-if="driver.status === 'stuck'">It carries cargo and stands away from any site. Check it in the game.</span>
  </div>
  <button class="mk-button primary block" @click="jobsNear(driver.id, driver.kind === 'ai')"><Package :size="18" />Find jobs near here</button>
  <dl class="mk-facts">
    <div><dt>Cargo</dt><dd>{{ driver.cargo?.length ? driver.cargo.map((c) => units(c.qty) + " of " + label(c.key)).join(", ") : driver.cargo ? "Empty" : "Not reported" }}</dd></div>
    <div v-if="driver.nearest"><dt>Closest site</dt><dd><button class="mk-link" @click="open('site', driver.nearest.id)">{{ driver.nearest.name }}</button> · {{ kilometres(driver.nearest.km) }}</dd></div>
  </dl>
  <section v-if="day" class="mk-section">
    <h3>Profit by game day</h3>
    <div class="mk-days"><button v-for="d in days" :key="d.ago" :aria-pressed="day.ago === d.ago" :aria-label="when(d.ago) + ', ' + credits(d.income - d.cost)" @click="picked = d.ago"><i :class="{ loss: d.income < d.cost }" :style="{ height: Math.max(3, Math.abs(d.income - d.cost) / top * 48) + 'px' }" /><span>{{ d.ago === 0 ? "Today" : "−" + d.ago }}</span></button></div>
    <dl class="mk-facts">
      <div><dt>{{ when(day.ago) }}</dt><dd><b>{{ credits(day.income - day.cost) }}</b></dd></div>
      <div><dt>Income</dt><dd>{{ credits(day.income) }}</dd></div>
      <div><dt>Costs</dt><dd>{{ credits(day.cost) }}</dd></div>
      <div><dt>Delivered</dt><dd>{{ units(day.delivered) }}{{ day.passengers ? ", " + day.passengers + " passengers" : "" }}</dd></div>
    </dl>
  </section>
  <HistoryChart kind="driver" :id="driver.id" title="Speed and earnings over time" />
</template>
