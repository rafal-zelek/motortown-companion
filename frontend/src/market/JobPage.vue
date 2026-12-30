<script setup lang="ts">
import { computed } from "vue";
import { ChevronRight } from "@lucide/vue";
import GpsLink from "./GpsLink.vue";
import HistoryChart from "./HistoryChart.vue";
import JobRow from "./JobRow.vue";
import { credits, duration, kilometres, list, units } from "./format.ts";
import { filterJobs, sortJobs, type Job } from "./jobs.ts";
import { healthSentence, roomLeft } from "./opportunities.ts";
import { roadAt } from "./places.ts";
import { useNavigate } from "./navigate.ts";
import { useStore } from "./store.ts";
const props = defineProps<{ job: Job }>();
const { frame, health, jobs, filter, regionPay } = useStore();
const { open } = useNavigate();
const ai = { connected: "Yes, there and back", blocked: "No, a stop is off their roads", disconnected: "No road there and back", unmapped: "Not known for these stops" };
const stops = computed(() => (["pickup", "drop-off"] as const).map((side) => {
  const pickup = side === "pickup", id = pickup ? props.job.from : props.job.to, p = frame.value!.Points[id], key = props.job.order.CargoKey;
  const h = health.value.get(id)!;
  return {
    side, id, letter: pickup ? "A" : "B", name: pickup ? props.job.fromName : props.job.toName, road: roadAt(id), tight: props.job.tightStops.includes(side), pay: regionPay(id),
    stock: key ? roomLeft((pickup ? p.Out : p.In)?.[key], (pickup ? p.OutputCap : p.InputCap)[key]) : undefined,
    trouble: h.state === "stopped" || h.state === "slowed" ? (h.state === "stopped" ? "Stopped. " : "Slowed. ") + healthSentence(h) : "",
  };
}));
const back = computed(() => sortJobs(filterJobs(jobs.value, { ...filter, search: "", cargo: "" }).filter((j) => j.from === props.job.to && j.load), "hour").slice(0, 3));
</script>
<template>
  <div class="mk-title"><h2 tabindex="-1">{{ job.cargo }}</h2><strong class="mk-pay">{{ job.pay === undefined ? "Pay not reported" : credits(job.pay) }}</strong></div>
  <p class="mk-lead">{{ job.load ? units(job.load) + " ready" : "Nothing to load now" }} · {{ job.routed ? "" : "about " }}{{ kilometres(job.km) }}<template v-if="job.perHour !== undefined"> · ≈ {{ credits(job.perHour) }}/h</template></p>
  <span v-if="job.need > 1" class="mk-tag" :class="job.need === 3 ? 'red' : 'amber'">{{ job.need === 3 ? "Drop-off is stopped without it" : "Drop-off is running short" }}</span>
  <GpsLink class="primary" :site="job.from" drive="Navigate to pickup" show="Show pickup on map" />
  <ol class="mk-stops">
    <li v-for="s in stops" :key="s.side">
      <i aria-hidden="true">{{ s.letter }}</i>
      <button @click="open('site', s.id)"><small>{{ s.side === "pickup" ? "Pickup" : "Drop-off" }}</small><b>{{ s.name }}</b><ChevronRight :size="18" /></button>
      <p><template v-if="s.stock">In stock: {{ s.stock }}. </template>{{ s.road ? s.road + ". " : "" }}<template v-if="s.tight">Tight to manoeuvre. </template><template v-if="s.pay">{{ s.pay.region }} pays {{ s.pay.bonus }} more. </template></p>
      <p v-if="s.trouble" class="mk-warn">{{ s.trouble }}</p>
    </li>
  </ol>
  <dl class="mk-facts">
    <div><dt>Units left in the job</dt><dd>{{ job.offered }}{{ job.order.Contract ? " of " + job.order.Contract.total : "" }}</dd></div>
    <div v-if="job.fullPay !== undefined"><dt>Base pay, whole job</dt><dd>{{ credits(job.fullPay) }}</dd></div>
    <div><dt>Trip time, estimate</dt><dd>{{ duration(job.minutes * 60) }}</dd></div>
    <div v-if="job.climb !== undefined"><dt>Climb on the way</dt><dd>{{ Math.round(job.climb) }} m</dd></div>
    <div><dt>Trailer or body</dt><dd>{{ job.trailers.length ? list(job.trailers).replace(" and ", " or ") : "Not known" }}</dd></div>
    <div><dt>AI trucks can drive it</dt><dd>{{ ai[job.aiRoad] }}</dd></div>
    <div v-if="job.order.companyAiLoaded"><dt>AI trucks</dt><dd>One has loaded this job before</dd></div>
    <div><dt>Job number</dt><dd>#{{ job.id }}</dd></div>
  </dl>
  <p v-if="!job.routed" class="mk-fine">The distance is a straight line. The road is longer. The server mod adds real distances.</p>
  <template v-if="back.length"><h3>Return load from {{ job.toName }}</h3><div class="mk-list"><JobRow v-for="j in back" :key="j.id" :job="j" /></div></template>
  <HistoryChart kind="order" :id="String(job.id)" title="Units left over time" />
</template>
