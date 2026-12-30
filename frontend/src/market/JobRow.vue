<script setup lang="ts">
import { credits, kilometres, units } from "./format.ts";
import type { Job } from "./jobs.ts";
import { useNavigate } from "./navigate.ts";
defineProps<{ job: Job }>();
const { open } = useNavigate();
</script>
<template>
  <button class="mk-row" :data-open="'job/' + job.id" @click="open('job', String(job.id))">
    <span class="mk-line"><b>{{ job.cargo }}</b><b class="mk-pay">{{ job.pay === undefined ? "Pay not reported" : credits(job.pay) }}</b></span>
    <span class="mk-route">{{ job.fromName }} <span aria-label="to">→</span> {{ job.toName }}</span>
    <span class="mk-meta">
      <span v-if="job.approachKm !== undefined">{{ kilometres(job.approachKm) }} away</span>
      <span>{{ job.routed ? "" : "about " }}{{ kilometres(job.km) }} trip</span>
      <span v-if="job.perHour !== undefined">≈ {{ credits(job.perHour) }}/h</span>
      <span>{{ job.load ? units(job.load) : "none ready" }}</span>
    </span>
    <span v-if="job.need > 1" class="mk-tag" :class="job.need === 3 ? 'red' : 'amber'">{{ job.need === 3 ? "Drop-off is stopped without it" : "Drop-off is running short" }}</span>
  </button>
</template>
